import { search } from './fetcher.js';

// NJAV 的女优名是机器翻译的中文，不可用
const SOURCES = ['javbus', 'javdb', 'javlibrary'];

// 去掉别名括号和敬称，例如 河合あすなさん → 河合あすな
export function cleanName(name) {
    return name.replace(/\s*[（(].*$/, '').trim().replace(/(?<=.{2})さん$/, '');
}

// 各数据源都不标注主演：标题中出现的女优视为主演（可多人），都未出现时取第一位
export function leadActresses({ title = '', actresses = [] }) {
    const names = [...new Set(actresses.map(cleanName).filter(Boolean))];
    const compact = (text) => text.replace(/\s+/g, '');
    const leads = names.filter(name => compact(title).includes(compact(name)));
    return leads.length ? leads : names.slice(0, 1);
}

// 依次查询，直到某个数据源给出日文女优名；未收录返回 []，全部无法访问时抛出异常
export async function searchLeadActresses(id, lang = 'zh') {
    const errors = [];
    for (const source of SOURCES) {
        try {
            const result = await search(id, lang, source);
            const leads = result ? leadActresses(result) : [];
            if (leads.length) return leads;
        } catch (err) {
            errors.push(err.message);
        }
    }
    if (errors.length === SOURCES.length) throw new Error(errors.join('; '));
    return [];
}
