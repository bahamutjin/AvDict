import { readFileSync, writeFileSync } from 'fs';
import { findActressByCode, findKoreanName } from './avdbs.js';
import { findActressesOnWiki } from './avwiki.js';
import { leadActresses } from '../lib/actress.js';
import { titleBody } from './titles.js';

function readJson(file) {
    try {
        return JSON.parse(readFileSync(file, 'utf-8'));
    } catch (err) {
        if (err.code === 'ENOENT') return {};
        throw err;
    }
}

// 품번이 같아도 다른 작품일 수 있으므로 발매일이나 제목까지 같아야 같은 작품으로 본다.
const sameWork = (a, b) => Boolean((a.releaseDate && a.releaseDate === b.releaseDate)
    || (titleBody(a) && titleBody(a) === titleBody(b)));

// shared: folder-renamer와 함께 쓰는 배우 자료(actress_sizes.csv). 새로 찾은 배우를 추가한다.
// ownFile: 품번으로 찾은 배우 { codes: { 품번: [일본어명] }, wiki: [av-wiki에서 찾은 품번], names: folder-renamer가 없을 때의 { 일본어명: 한국어명 } }
export function createActresses(ownFile, shared) {
    const load = () => ({ names: {}, codes: {}, wiki: [], ...readJson(ownFile) });

    // 주연 여배우만 돌려준다. choices는 등록한 사이즈와 다른 사이트 값이다.
    function castOf(code, data) {
        const own = load();
        const known = shared.people();
        const sizeResults = shared.sizeResults();
        let names = own.codes[code] || leadActresses(data || {});
        // 사이트의 배우명이 없거나 모르는 이름뿐이면 folder-renamer에 품번으로 남은 배우를 쓴다.
        if (!own.codes[code] && (data?.source === 'NJAV' || !names.some(ja => known[ja]?.ko || own.names[ja]))) {
            names = shared.codes()[code] || names;
        }
        // 같은 배우의 다른 이름은 대표 이름으로 바꾼다.
        return [...new Set(names.map(ja => known[ja]?.main || ja))].map((ja) => {
            const ko = known[ja]?.ko || own.names[ja] || '';
            const sizes = known[ja]?.sizes || '';
            // 컵 표기만 빠진 값은 같은 값으로 본다.
            const choices = sizeResults(ja).filter(c => ![sizes, sizes.replace(/\(.*?\)/, '')].includes(c.sizes));
            return { ja, ko, sizes, choices, needsSize: Boolean(shared.canFindSizes && ko && !sizes) };
        });
    }

    // NJAV의 배우명은 중국어 기계 번역이라 믿을 수 없다.
    const unreliable = (code, data) => data?.source === 'NJAV' && !load().codes[code] && !shared.codes()[code];

    function needsSearch(code, data) {
        if (data?.source === 'AVJB') return false;   // avdbs에는 FC2 작품이 없다.
        const cast = castOf(code, data);
        return !cast.length || unreliable(code, data) || cast.some(actress => !actress.ko);
    }

    function save(change) {
        const own = load();
        change(own);
        writeFileSync(ownFile, JSON.stringify(own, null, 2), 'utf-8');
    }

    // 배우 정보는 folder-renamer의 CSV 하나로 관리한다. folder-renamer가 없을 때만 ownFile에 이름을 남긴다.
    async function register(ja, ko) {
        await shared.add(ja, ko);
        if (!shared.people()[ja]) save((own) => { own.names[ja] = ko; });
    }

    // again: 품번으로 찾아 저장한 배우가 있어도 다시 찾는다. 못 찾으면 저장한 값을 유지한다.
    // av-wiki에서 찾은 배우는 avdbs 결과로 바꾸지 않는다.
    async function find(code, data, fetchPage, again = false) {
        const searchAgain = again && !load().wiki.includes(code) && (load().codes[code] || shared.codes()[code]);
        if (!castOf(code, data).length || unreliable(code, data) || searchAgain) {
            const found = await findActressByCode(code, fetchPage);
            if (!found && !load().codes[code] && !shared.codes()[code]) return;
            if (found) {
                await register(found.ja, found.ko);
                save((own) => { own.codes[code] = [found.ja]; });
            }
        }
        await fillKorean(code, data, fetchPage);
    }

    // av-wiki에 나온 이름으로 바꾸고 한국어명을 찾는다. av-wiki에 없으면 그대로 두고 false를 돌려준다.
    async function findOnWiki(code, data, fetchPage) {
        const names = leadActresses({ title: data.title, actresses: await findActressesOnWiki(code) });
        if (!names.length) return false;
        save((own) => {
            own.codes[code] = names;
            own.wiki = [...new Set([...own.wiki, code])];
        });
        await fillKorean(code, data, fetchPage);
        return true;
    }

    // avdbs와 av-wiki에서 못 찾은 배우를 다른 작품 사이트에서 찾는다. 그래도 한국어명이 없으면 toKorean으로 발음을 적는다.
    // lookup(code, source)은 { data }를, 반환값은 발음으로 적은 한국어명(없으면 '')을 돌려준다.
    async function findMore(code, data, { lookup, fetchPage, toKorean }) {
        if (!castOf(code, data).length || unreliable(code, data)) {
            for (const source of ['javdb', 'javlibrary']) {
                const { data: other } = await lookup(code, source);
                const names = other && sameWork(data, other) ? leadActresses(other) : [];
                if (!names.length) continue;
                save((own) => { own.codes[code] = names; });
                await fillKorean(code, data, fetchPage);
                break;
            }
        }
        const cast = castOf(code, data);
        if (!cast.length || unreliable(code, data) || cast.some(({ ko }) => ko)) return '';
        const ko = await toKorean(cast[0].ja);
        if (ko) await register(cast[0].ja, ko);
        return ko;
    }

    async function fillKorean(code, data, fetchPage) {
        for (const { ja, ko } of castOf(code, data)) {
            if (ko) continue;
            const name = await findKoreanName(ja, fetchPage);
            if (name) await register(ja, name);
        }
    }

    const mainOf = (ja) => shared.people()[ja]?.main || ja;

    // 이름을 아는 배우만 조회한다.
    function koOf(ja) {
        const ko = shared.people()[ja]?.ko || load().names[ja];
        if (!ko) throw new Error('먼저 배우명을 찾으세요.');
        return ko;
    }
    // 폴더명에서 읽은 배우는 한국어명을 모를 수 있으므로 먼저 찾는다.
    async function findSizes(name, fetchPage) {
        const ja = mainOf(name);
        await fillKorean('', { actresses: [ja] }, fetchPage);
        return shared.findSizes(ja, koOf(ja), fetchPage);
    }
    const chooseSize = async (ja, site) => shared.chooseSize(ja, koOf(ja), site);

    // 사이즈와 선택할 값만 다시 읽는다.
    function sizeOf(ja) {
        const [{ sizes, choices }] = castOf('', { actresses: [ja] });
        return { sizes, choices, needsSize: false };
    }

    // 검색하지 않고 품번이나 폴더명 끝의 한국어명으로 아는 배우.
    // 한국어명이 같은 배우가 여럿이면 쓰리사이즈까지 모두 같을 때만 같은 배우로 보고 첫 표기를 쓴다.
    function knownActress(code, folder) {
        const people = Object.entries(shared.people());
        // 폴더명 끝에 적힌 이름. 대표 이름이나 다른 이름의 한국어명
        const writtenOf = (ja) => people.filter(([name, { main }]) => name === ja || main === ja)
            .map(([, { ko, from = ko }]) => from).find(ko => ko && folder.endsWith(` ${ko}`));
        const [byCode] = castOf(code);
        if (byCode?.ko) return { ja: byCode.ja, ko: byCode.ko, sizes: byCode.sizes, written: writtenOf(byCode.ja) };
        const matches = people.filter(([, { main }]) => !main).map(([ja, { ko, sizes }]) => ({ ja, ko, sizes, written: writtenOf(ja) }))
            .filter(({ written }) => written?.includes(' '));
        const [first] = matches;
        if (!first) return null;
        const same = matches.length === 1 || (first.sizes && matches.every(({ ko, sizes }) => ko === first.ko && sizes === first.sizes));
        return same ? first : null;
    }

    // 이름 관리 창에 보여줄 목록. 다른 이름에는 대표(main)가 있다.
    const list = () => Object.entries(shared.people()).map(([ja, { ko, sizes, main = '', from = ko }]) => ({ ja, ko: from, sizes, main }));

    // ja를 main과 같은 배우로 묶는다(main이 비면 푼다). 바뀐 뒤 ja가 가리키는 배우를 돌려준다.
    async function link(ja, main) {
        await shared.link(ja, main);
        return castOf('', { actresses: [ja] })[0];
    }

    // 폴더명에 쓰인 다른 이름들이 가리키는 대표 배우: { 일본어명: { from, ja, ko, sizes } }
    const aliases = () => Object.fromEntries(Object.entries(shared.people()).filter(([, { main }]) => main)
        .map(([name, { main, from, ko, sizes }]) => [name, { from, ja: main, ko, sizes }]));

    const knownSizes = () => Object.fromEntries(Object.entries(shared.people()).map(([ja, { sizes }]) => [ja, sizes]).filter(([, sizes]) => sizes));

    return { list, link, aliases, knownActress, knownSizes, castOf, needsSearch, find, findOnWiki, findMore, findSizes, chooseSize, sizeOf };
}
