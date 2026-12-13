import { existsSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { basename } from 'path';
import { parseCsv, renamedFrom, toCsv, toRows } from './history.js';
import { peopleIn } from './naming.js';
import { isKorean, titleBody } from './titles.js';

const REQUIRED = ['품번', '한국어 제목', '일본어 제목'];
const COLUMNS = [...REQUIRED, '배우', '발매일', '쓰리사이즈'];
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

// 정리한 폴더명에 적힌 배우를 이력의 배우 칸과 같은 형식으로 적는다. 다른 이름이면 대표 이름을 쓴다.
const castInFolder = (folder, people) => [...new Set(peopleIn(folder.normalize('NFC')).map(({ ja }) => {
    const { ko, main = ja } = people[ja] ?? {};
    return ko ? `${ko}(${main})` : main;
}))].join(', ');

// 이력의 작품을 품번별로 모은다: [{ 품번, 한국어 제목, 일본어 제목, 배우, 발매일, oldCasts: 이력과 폴더명에 있던 이전 배우 }]. 처음 나온 순서.
// 점검 탭의 기록처럼 이력에 배우가 없으면 폴더명에 적힌 배우를 쓴다.
// people: { 일본어명: { ko, from, main } }, translated(일본어 제목): 저장된 번역
export function worksIn(rows, people, translated) {
    const names = Object.entries(people).flatMap(([ja, { ko, from }]) => [ja, ko, from]);
    const works = new Map();
    for (const row of rows) {
        if (!row.품번) continue;
        if (!works.has(row.품번)) works.set(row.품번, { title: '', date: '', casts: [], inFolders: [], folders: new Set() });
        const work = works.get(row.품번);
        work.title = row.제목 || work.title;
        work.date = row.발매일 || work.date;
        if (row.배우) work.casts.push(row.배우);
        const inFolder = castInFolder(basename(row.폴더), people);
        if (inFolder) work.inFolders.push(inFolder);
        for (const path of [row.폴더, renamedFrom(row)]) if (path) work.folders.add(basename(path));
    }
    return [...works].map(([code, { title, date, casts, inFolders, folders }]) => {
        const body = title && titleBody({ id: code, title, actresses: Object.keys(people) });
        // 이름을 바꾸며 제목이 잘렸을 수 있어 가장 긴 것을 쓴다.
        const inFolder = () => [...folders].map(folder => titleInFolder(folder, code, names)).sort((a, b) => b.length - a.length)[0];
        return {
            품번: code,
            '한국어 제목': (isKorean(body) ? body : translated(body)) || inFolder() || '',
            '일본어 제목': isKorean(body) ? '' : body,
            배우: (casts.length ? casts : inFolders).at(-1) ?? '',
            발매일: date,
            oldCasts: casts.length ? [...inFolders, ...casts.slice(0, -1)] : inFolders.slice(0, -1),
        };
    }).filter(work => work['한국어 제목'] || work['일본어 제목']);
}

// 배우 칸(`한국어명(일본어명), …`)에 적힌 배우들의 쓰리사이즈. 배우가 여럿이면 이름을 함께 적는다.
function sizesOf(cast, people) {
    const parts = cast.split(', ');
    return parts.map(part => {
        const { ko, sizes } = people[part] ?? people[part.match(/\(([^()]*)\)$/)?.[1]] ?? {};
        return sizes && (parts.length > 1 ? `${ko || part} ${sizes}` : sizes);
    }).filter(Boolean).join(', ');
}

// 작품 파일에 새 품번과 빈칸만 채운다. 이미 적힌 값, 직접 추가한 줄과 열은 그대로 둔다.
// 배우는 조회한 뒤에 한국어명이 붙거나 바로잡히므로, 이력이나 폴더명에 있던 이전 값이면 새 값으로 바꾼다.
// 쓰리사이즈는 배우 자료(people)가 원본이므로 항상 그 값에 맞춘다.
// 읽고 쓰는 사이에 다른 저장이 끼어들지 않도록 동기 함수로 처리한다.
export function updateWorks(file, works, people) {
    // 엑셀이 다른 인코딩으로 저장했으면 덮어쓰지 않고 오류를 낸다.
    const text = existsSync(file) ? new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file)) : '';
    const header = text ? parseCsv(text)[0] ?? [] : COLUMNS;
    if (REQUIRED.some(name => !header.includes(name))) throw new Error(`${basename(file)}에 ${REQUIRED.join(', ')} 열이 있어야 합니다.`);
    const added = COLUMNS.filter(name => !header.includes(name));
    const rows = toRows(text);
    const byCode = new Map(rows.map(row => [row.품번, row]));
    let changed = !text || added.length > 0;
    for (const work of works) {
        const row = byCode.get(work.품번);
        if (!row) rows.push(work);
        for (const name of COLUMNS) {
            if (!row || !work[name] || row[name] === work[name]) continue;
            if (row[name] && !(name === '배우' && work.oldCasts.includes(row[name]))) continue;
            row[name] = work[name];
            changed = true;
        }
        changed ||= !row;
    }
    for (const row of rows) {
        const sizes = sizesOf(row.배우 ?? '', people);
        changed ||= (row.쓰리사이즈 ?? '') !== sizes;
        row.쓰리사이즈 = sizes;
    }
    if (!changed) return false;
    writeFileSync(`${file}.tmp`, toCsv([...header, ...added], rows), 'utf-8');
    renameSync(`${file}.tmp`, file);
    return true;
}
