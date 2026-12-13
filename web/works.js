import { existsSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { basename } from 'path';
import { parseCsv, renamedFrom, toCsv, toRows } from './history.js';
import { isKorean, titleBody } from './titles.js';

const COLUMNS = ['품번', '한국어 제목', '일본어 제목'];
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// 정리한 폴더명에서 한국어 제목만 남긴다. 품번, 평가, 배우 정보를 떼고, 한글이 남지 않으면 빈 문자열.
// names: 아는 배우 이름(한국어, 일본어)
export function titleInFolder(folder, code, names) {
    const [letters, digits] = [code.slice(0, code.lastIndexOf('-')), code.slice(code.lastIndexOf('-') + 1)];
    let title = folder.normalize('NFC')
        .replace(/#(?!\d).*$/, '')      // 배우 정보. '#021' 같은 번호는 제목이다.
        .replace(new RegExp(`\\d*${escape(letters)}-?0*${digits}(?!\\d)`, 'i'), ' ')
        .replace(/\[(삭제|자막)\]/g, ' ')
        .replace(/(?<![A-Za-z0-9])(A+\s*\([^)]*\)|A{2,}(?![A-Za-z0-9-]))/g, ' ')
        .replace(/^\s*자막\s/, ' ')
        .replace(/\s+/g, ' ').trim();
    const known = names.filter(Boolean).sort((a, b) => b.length - a.length);
    for (let name; (name = known.find(n => title === n || title.endsWith(` ${n}`)));) title = title.slice(0, -name.length).trim();
    return /[가-힣]/.test(title) ? title : '';
}

// 이력의 작품을 품번별로 모은다: [{ 품번, 한국어 제목, 일본어 제목 }]. 처음 나온 순서.
// people: { 일본어명: { ko, from } }, translated(일본어 제목): 저장된 번역
export function worksIn(rows, people, translated) {
    const names = Object.entries(people).flatMap(([ja, { ko, from }]) => [ja, ko, from]);
    const works = new Map();
    for (const row of rows) {
        if (!row.품번) continue;
        if (!works.has(row.품번)) works.set(row.품번, { title: '', folders: new Set() });
        const work = works.get(row.품번);
        work.title = row.제목 || work.title;
        for (const path of [row.폴더, renamedFrom(row)]) if (path) work.folders.add(basename(path));
    }
    return [...works].map(([code, { title, folders }]) => {
        const body = title && titleBody({ id: code, title, actresses: Object.keys(people) });
        // 이름을 바꾸며 제목이 잘렸을 수 있어 가장 긴 것을 쓴다.
        const inFolder = () => [...folders].map(folder => titleInFolder(folder, code, names)).sort((a, b) => b.length - a.length)[0];
        return {
            품번: code,
            '한국어 제목': (isKorean(body) ? body : translated(body)) || inFolder() || '',
            '일본어 제목': isKorean(body) ? '' : body,
        };
    }).filter(work => work['한국어 제목'] || work['일본어 제목']);
}

// 작품 파일에 새 품번과 빈 제목만 채운다. 이미 적힌 제목, 직접 추가한 줄과 열은 그대로 둔다.
// 읽고 쓰는 사이에 다른 저장이 끼어들지 않도록 동기 함수로 처리한다.
export function updateWorks(file, works) {
    // 엑셀이 다른 인코딩으로 저장했으면 덮어쓰지 않고 오류를 낸다.
    const text = existsSync(file) ? new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file)) : '';
    const header = text ? parseCsv(text)[0] ?? [] : COLUMNS;
    if (COLUMNS.some(name => !header.includes(name))) throw new Error(`${basename(file)}에 ${COLUMNS.join(', ')} 열이 있어야 합니다.`);
    const rows = toRows(text);
    const byCode = new Map(rows.map(row => [row.품번, row]));
    let changed = !text;
    for (const work of works) {
        const row = byCode.get(work.품번);
        if (!row) rows.push(work);
        for (const name of COLUMNS) {
            if (!row || row[name] || !work[name]) continue;
            row[name] = work[name];
            changed = true;
        }
        changed ||= !row;
    }
    if (!changed) return false;
    writeFileSync(`${file}.tmp`, toCsv(header, rows), 'utf-8');
    renameSync(`${file}.tmp`, file);
    return true;
}
