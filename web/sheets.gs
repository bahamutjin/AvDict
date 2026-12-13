/**
 * AvDict가 보낸 CSV 내용을 이 스프레드시트에 씁니다.
 * 이 스크립트는 자신이 붙어 있는 스프레드시트만 열 수 있습니다.
 * @OnlyCurrentDoc
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const { name, rows } = JSON.parse(e.postData.contents);
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = book.getSheetByName(name) || book.insertSheet(name);
    const width = rows[0].length;
    if (sheet.getMaxRows() < rows.length) sheet.insertRowsAfter(sheet.getMaxRows(), rows.length - sheet.getMaxRows());
    if (sheet.getMaxColumns() < width) sheet.insertColumnsAfter(sheet.getMaxColumns(), width - sheet.getMaxColumns());
    // 앞에 '를 붙이면 수식이나 날짜로 바뀌지 않고 글자 그대로 들어갑니다('는 보이지 않습니다).
    sheet.getRange(1, 1, rows.length, width).setValues(rows.map(row => row.map(value => (value ? `'${value}` : ''))));
    // 새 내용을 쓴 뒤에 남은 옛 줄을 지웁니다.
    if (sheet.getLastRow() > rows.length) {
      sheet.getRange(rows.length + 1, 1, sheet.getLastRow() - rows.length, sheet.getMaxColumns()).clearContent();
    }
    sheet.setFrozenRows(1);
    SpreadsheetApp.flush();
    return reply({ ok: true, url: book.getUrl() });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function reply(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
