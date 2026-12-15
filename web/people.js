import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { parseCsv, toCsv, toRows } from './history.js';
import { replaceFile } from './save.js';
import { extractCode } from './scan.js';
import { agreedSize, pickSize, readSizes } from './sizes.js';
import { isRefusal } from './titles.js';

// main: 같은 배우의 다른 이름이면 대표 일본어명, 대표이면 빈칸
const FIELDS = ['ja', 'ko', 'sizes', 'used', 'source', 'original', 'updated', 'main'];
const now = () => new Date().toLocaleString('sv-SE').slice(0, 16);   // 2026-12-13 14:05
const trim = (value) => (value ?? '').trim();

// 배우 자료(actress_sizes.csv), 사이트별 쓰리사이즈 기록(size_lookups.json), 번역(translation_cache.json).
// 쓰는 프로그램은 이 서버뿐이다. 읽기부터 쓰기까지는 다른 저장이 끼어들지 않도록 동기로 처리한다.
// csv: 배우 자료 위치. 맥은 folder-renamer의 actress_sizes.csv를 함께 쓴다. backup은 그 옆에 남긴다.
export function createPeople(dir, { csv = join(dir, 'actress_sizes.csv') } = {}) {
    const CSV = csv;
    const LOOKUPS = join(dir, 'size_lookups.json');
    const TRANSLATIONS = join(dir, 'translation_cache.json');

    const read = (file) => (existsSync(file) ? readFileSync(file, 'utf-8').replace(/^﻿/, '') : '');
    const readJson = (file) => JSON.parse(read(file) || '{}');
    const writeJson = (file, data) => replaceFile(file, JSON.stringify(data, null, 2));

    // original은 배우를 등록할 때 쓴 폴더명이다. 비어 있으면 source로 채운다.
    const readRows = () => toRows(read(CSV)).map(row => ({ ...row, original: row.original || row.source || '' }));

    // 그날 처음 저장할 때 이전 파일을 backup에 남긴다.
    function backup() {
        const copy = join(dirname(CSV), 'backup', `actress_sizes-${now().slice(0, 10)}.csv`);
        if (!existsSync(CSV) || existsSync(copy)) return;
        mkdirSync(dirname(copy), { recursive: true });
        copyFileSync(CSV, copy);
    }

    // 줄을 지우지 않는다. 이름만 있는 줄에도 구글 시트에서 받은 값(생년월일 등)이 있을 수 있다.
    function writeRows(rows) {
        // 같은 이름의 행이 새로 생겨도 대표 이름 연결을 유지한다.
        const mains = new Map(rows.filter(row => row.main).map(row => [row.ja, row.main]));
        const kept = [...rows]
            .sort((a, b) => (a.ja < b.ja ? -1 : a.ja > b.ja ? 1 : 0))
            .map(row => ({ ...row, main: mains.get(row.ja) || '' }));
        backup();
        // 구글 시트에서 가져온 열(생년월일 등)도 버리지 않고 뒤에 이어 쓴다.
        const extra = [...new Set(kept.flatMap(Object.keys))].filter(name => name && !FIELDS.includes(name));
        replaceFile(CSV, toCsv([...FIELDS, ...extra], kept.map(row => ({ ...Object.fromEntries(extra.map(name => [name, ''])), ...row }))));
    }

    // { 일본어명: { ko, sizes } }. 사이즈가 여러 개인 배우는 used=true인 값을 쓴다.
    // 같은 배우의 다른 이름은 대표(main)의 ko와 sizes를 주고, 원래 한국어명은 from에 남긴다.
    function people() {
        const result = {};
        const [header = [], ...rows] = parseCsv(read(CSV));
        const [ja, ko, sizes, used, main] = ['ja', 'ko', 'sizes', 'used', 'main'].map(name => header.indexOf(name));
        rows.sort((a, b) => (b[used] === 'true') - (a[used] === 'true'));
        for (const row of rows) {
            if (!result[row[ja]] || (!result[row[ja]].sizes && row[sizes])) result[row[ja]] = { ko: row[ko], sizes: row[sizes] };
        }
        for (const row of rows) {
            const person = row[main] && result[row[main]];
            if (person) result[row[ja]] = { ...person, main: row[main], from: row[ko] };
        }
        return result;
    }

    // { 품번: [일본어명] }. 배우를 등록할 때 쓴 폴더명이 source와 original에 남아 있다.
    function codes() {
        const result = {};
        const [header = [], ...rows] = parseCsv(read(CSV));
        const [ja, ...sources] = ['ja', 'source', 'original'].map(name => header.indexOf(name));
        for (const row of rows) {
            for (const code of new Set(sources.map(i => extractCode(row[i] || '')))) {
                if (code) (result[code] ??= []).push(row[ja]);
            }
        }
        return result;
    }

    const newRow = (ja, ko) => ({ ja, ko, sizes: '', used: 'true', source: '(AvDict)', original: '(AvDict)', updated: now(), main: '' });

    // 없는 배우만 추가한다. 이미 있는 배우의 정보는 바꾸지 않는다.
    function add(ja, ko) {
        const rows = readRows();
        if (!rows.some(row => row.ja === ja)) writeRows([...rows, newRow(ja, ko)]);
    }

    // ja를 대표 이름 main에 묶는다. main이 비어 있으면 푼다. 다른 이름이던 배우를 대표로 주면 대표를 서로 바꾼다.
    function link(ja, main) {
        const rows = readRows();
        const mains = new Map(rows.map(row => [row.ja, row.main || '']));
        if (!main) {
            mains.set(ja, '');   // 묶을 때 이름만 새로 만든 행도 지우지 않는다.
        } else {
            if (main === ja) throw new Error('같은 이름끼리는 묶을 수 없습니다.');
            if (!mains.has(main)) throw new Error(`대표 이름 ${main}이(가) 배우 정보에 없습니다.`);
            const top = mains.get(main) && mains.get(main) !== ja ? mains.get(main) : main;   // 대표는 항상 한 단계로 유지한다.
            if (!mains.has(ja)) rows.push(newRow(ja, ''));
            mains.set(ja, '');
            for (const [name, old] of mains) if (name === ja || old === ja) mains.set(name, top);
            mains.set(top, '');
        }
        writeRows(rows.map(row => ({ ...row, main: mains.get(row.ja) })));
    }

    // ja의 대표 행. used=true이고 사이즈가 있는 것을 먼저 쓴다.
    function recordOf(ja, rows) {
        const same = rows.filter(row => trim(row.ja) === ja);
        const row = same.find(r => trim(r.used).toLowerCase() === 'true' && trim(r.sizes)) || same.find(r => trim(r.sizes)) || same[0];
        return row && { ja, ko: row.ko || '', sizes: row.sizes || '' };
    }

    // 배우 정보를 고친다. oldJa와 ja가 다르면 일본어명을 바꾸고, 이 이름을 대표로 쓰던 배우도 새 이름을 따라간다.
    // 바꿀 이름이 이미 있으면 { conflict }로 두 정보를 준다. resolve: 'existing'은 있던 값을, 'proposed'는 고친 값을 쓴다.
    // site: 값을 가져온 사이트. 없으면 직접 입력한 값이다.
    function update(oldJa, ja, ko, sizes, { resolve, site = '(수동 편집)' } = {}) {
        [ja, ko, sizes] = [ja, ko, sizes].map(trim);
        oldJa = trim(oldJa) || ja;
        if (!ja) throw new Error('일본어명이 필요합니다.');
        let rows = readRows();
        const renaming = oldJa !== ja;
        const existing = renaming ? recordOf(ja, rows) : null;
        if (existing && !resolve) return { conflict: { existing, proposed: { ja, ko, sizes } } };
        if (existing && resolve === 'existing') ({ ko, sizes } = existing);

        let main = '';
        if (renaming) {
            main = rows.find(row => row.ja === oldJa && row.main)?.main || '';
            rows = rows.filter(row => trim(row.ja) !== oldJa);
            for (const row of rows) if (row.main === oldJa) row.main = row.ja === ja ? '' : ja;
        }
        const same = rows.filter(row => trim(row.ja) === ja);
        for (const row of same) row.used = 'false';   // 다른 값도 지우지 않고 남긴다.
        const changed = { ko, sizes, used: 'true', source: '(수동 편집)', updated: now() };
        // 사이즈를 넣을 때는 이름만 있는 줄에 채운다. 없으면 첫 줄을 고친다.
        const target = (sizes && same.find(row => !trim(row.sizes))) || same[0];
        if (target) Object.assign(target, changed);
        else rows.push({ ja, original: '', main: main === ja ? '' : main, ...changed });
        writeRows(rows);
        recordLookup(ja, { chosen: { site, sizes } });
        return { ja, ko, sizes, site };
    }

    // 사이트별 조회 결과와 마지막에 고른 값을 남긴다. 읽지 못한 사이트는 found에 없으므로 이전 값이 남는다.
    function recordLookup(ja, { found = [], chosen }) {
        if (!found.length && !chosen) return;
        const lookups = readJson(LOOKUPS);
        const entry = (lookups[ja] ??= { sites: {}, updated: '', chosen: null });
        if (found.length) Object.assign(entry, { sites: { ...entry.sites, ...Object.fromEntries(found) }, updated: now() });
        if (chosen) entry.chosen = { ...chosen, at: now() };
        writeJson(LOOKUPS, lookups);
    }

    // 사이트별 조회 기록에서 값을 찾은 것만: [{ site, sizes }]
    const sizeResults = () => {
        const lookups = readJson(LOOKUPS);
        return (ja) => Object.entries(lookups[ja]?.sites || {}).filter(([, sizes]) => sizes).map(([site, sizes]) => ({ site, sizes }));
    };

    // 사이트를 모두 읽어 기록하고, 등록한다. { differs: 사이트마다 값이 다른지, failed: 읽지 못한 사이트 }
    async function findSizes(ja, ko, fetchPage, fetchText) {
        const { found, failed } = await readSizes(ja, fetchPage, fetchText);
        recordLookup(ja, { found });
        const agreed = agreedSize(found);
        const picked = agreed || pickSize(found);
        // 읽는 동안 사이즈가 등록된 배우는 덮어쓰지 않는다.
        if (picked && !readRows().some(row => trim(row.ja) === ja && trim(row.sizes))) update(ja, ja, ko, picked.sizes, { site: picked.site });
        return { differs: Boolean(picked) && !agreed, failed };
    }

    // 조회 기록에 있는 다른 사이트의 값으로 바꾼다.
    function chooseSize(ja, ko, site) {
        const sizes = readJson(LOOKUPS)[ja]?.sites?.[site];
        if (!sizes) throw new Error('조회 기록에 없는 값입니다.');
        update(ja, ja, ko, sizes, { site });
    }

    // 저장된 번역. 없거나 예전에 잘못 저장된 거절 문구이면 undefined
    function translated(title) {
        const ko = readJson(TRANSLATIONS)[title];
        return ko && !isRefusal(ko) ? ko : undefined;
    }

    // 실패하거나 거절한 답은 저장하지 않는다.
    function saveTranslation(title, ko) {
        if (!/[가-힣]/.test(ko) || isRefusal(ko)) throw new Error('번역 결과를 받지 못했습니다.');
        writeJson(TRANSLATIONS, { ...readJson(TRANSLATIONS), [title]: ko });
    }

    // 구글 시트 '배우 정보'의 줄(rows: [[제목...], [값...]])을 합친다. 값이 다르면 CSV를 따른다.
    // CSV에 없는 배우의 줄은 모두 추가하고, 있는 배우는 같은 이름 안에서 순서대로 짝지어 CSV의 빈 칸만 채운다
    // (시트에만 있는 열 포함). CSV보다 많은 시트의 줄은 추가하지 않는다. { added, filled }
    function mergeSheet([header = [], ...values]) {
        const rows = readRows();
        const groups = new Map();
        for (const row of rows) groups.set(row.ja, [...(groups.get(row.ja) ?? []), row]);
        const seen = new Map();
        let added = 0;
        let filled = 0;
        for (const value of values) {
            const sheet = Object.fromEntries(header.map((name, i) => [name, value[i] ?? '']));
            if (!sheet.ja) continue;
            const n = (seen.get(sheet.ja) ?? -1) + 1;
            seen.set(sheet.ja, n);
            if (!groups.has(sheet.ja)) {
                rows.push(sheet);
                added++;
            } else if (n < groups.get(sheet.ja).length) {
                const row = groups.get(sheet.ja)[n];
                for (const [name, text] of Object.entries(sheet)) {
                    if (!name || !text || trim(row[name])) continue;
                    row[name] = text;
                    filled++;
                }
            }
        }
        if (added || filled) writeRows(rows);
        return { added, filled };
    }

    // 구글 시트와 합친 배우 정보(rows: [[제목...], [값...]])로 CSV 전체를 바꾼다. 일본어명이 없는 줄만 뺀다.
    // 모르는 열도 그대로 쓰고, 그날 처음 고칠 때 이전 파일을 backup에 남긴다.
    function writeSheet([header = [], ...values]) {
        writeRows(values.map(value => Object.fromEntries(header.map((name, i) => [name, value[i] ?? ''])))
            .filter(row => trim(row.ja)));
    }

    return { people, codes, add, link, update, mergeSheet, writeSheet, translated, saveTranslation, canFindSizes: true, sizeResults, findSizes, chooseSize };
}
