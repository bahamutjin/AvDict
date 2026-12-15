/**
 * AvDict가 보낸 CSV의 바뀐 줄을 이 스프레드시트에 반영하고(doPost), 시트 내용을 AvDict에 줍니다(doGet).
 * 첫 열 값이 같은 줄을 한 묶음으로 보고, 받은 묶음의 줄만 고치거나 추가합니다(남는 줄은 지웁니다).
 * 받지 않은 줄과 CSV에 없는 열은 건드리지 않습니다.
 * 이 스크립트는 자신이 붙어 있는 스프레드시트만 열 수 있습니다.
 * @OnlyCurrentDoc
 */
const VERSION = 3;

// 시트 하나의 내용을 화면에 보이는 글자 그대로 줍니다. 시트가 없으면 빈 목록입니다.
function doGet(e) {
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = book.getSheetByName(e.parameter.name);
    const rows = sheet && sheet.getLastRow() ? sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getDisplayValues() : [];
    return reply({ ok: true, version: VERSION, url: book.getUrl(), rows });
  } catch (err) {
    return reply({ ok: false, version: VERSION, error: String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const { name, header, groups } = JSON.parse(e.postData.contents);
    if (!header || !groups) throw new Error('AvDict를 최신 버전으로 업데이트하세요.');
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = book.getSheetByName(name) || book.insertSheet(name);
    // 앞에 '를 붙이면 수식이나 날짜로 바뀌지 않고 글자 그대로 들어갑니다('는 보이지 않습니다).
    const text = (value) => (value ? `'${value}` : '');

    // 열은 제목으로 맞춥니다. 시트에 없는 열은 뒤에 붙입니다.
    const top = sheet.getLastColumn() ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0] : [];
    const cols = header.map((title) => {
      let i = top.indexOf(title);
      if (i < 0) {
        i = top.length;
        top.push(title);
        if (sheet.getMaxColumns() < top.length) sheet.insertColumnsAfter(sheet.getMaxColumns(), top.length - sheet.getMaxColumns());
        sheet.getRange(1, i + 1).setValue(text(title));
      }
      return i;
    });

    const last = sheet.getLastRow();
    const data = last > 1 ? sheet.getRange(2, 1, last - 1, top.length).getDisplayValues() : [];
    const index = {};
    data.forEach((row, r) => (index[row[cols[0]]] = index[row[cols[0]]] || []).push(r));

    const added = [];
    const removed = [];
    let changed = 0;
    for (const [key, rows] of Object.entries(groups)) {
      const at = index[key] || [];
      rows.forEach((row, n) => {
        if (n >= at.length) return added.push(row);
        cols.forEach((c, i) => {
          if (data[at[n]][c] === row[i]) return;
          sheet.getRange(at[n] + 2, c + 1).setValue(text(row[i]));
          changed++;
        });
      });
      removed.push(...at.slice(rows.length));
    }

    if (added.length) {
      const start = Math.max(last, 1) + 1;
      const need = start + added.length - 1;
      if (sheet.getMaxRows() < need) sheet.insertRowsAfter(sheet.getMaxRows(), need - sheet.getMaxRows());
      const values = added.map((row) => {
        const full = top.map(() => '');
        cols.forEach((c, i) => (full[c] = text(row[i])));
        return full;
      });
      sheet.getRange(start, 1, values.length, top.length).setValues(values);
    }
    // 아래 줄부터 지워야 앞의 줄 번호가 바뀌지 않습니다.
    removed.sort((a, b) => b - a).forEach((r) => sheet.deleteRow(r + 2));

    sheet.setFrozenRows(1);
    SpreadsheetApp.flush();
    return reply({ ok: true, version: VERSION, url: book.getUrl(), changed, added: added.length, removed: removed.length });
  } catch (err) {
    return reply({ ok: false, version: VERSION, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function reply(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
