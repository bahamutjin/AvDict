import { readFileSync } from 'fs';

// 로그인 URL만 둔다. 아이디와 비밀번호는 Chrome 비밀번호 관리자가 채우고 보안문자는 사용자가 입력한다.
export const SITES = JSON.parse(readFileSync(new URL('./sites.json', import.meta.url), 'utf-8'));

export class LoginRequired extends Error {
    constructor(site) {
        super(`${SITES[site].name} 로그인이 필요합니다.`);
        this.site = site;
    }
}

// 로그인 탭을 앞으로 띄우고 완료될 때까지 최대 4분 기다린다. openLogin(주소, 로그인하면 나타나는 요소)
export async function waitForLogin(site, openLogin) {
    if (!Object.hasOwn(SITES, site || '')) throw new Error('설정에 없는 사이트입니다.');
    const { name, loginUrl, loggedInSelector } = SITES[site];
    try {
        await openLogin(loginUrl, loggedInSelector);
        return { ok: true };
    } catch (err) {
        if (err.code === 'closed') throw new Error(`${name} 로그인 창이 닫혀서 멈췄습니다.`);
        if (err.code === 'timeout') throw new Error(`${name} 로그인이 4분 안에 완료되지 않아 멈췄습니다. 열린 탭에서 로그인한 뒤 다시 시도하세요.`);
        throw new Error(`${name} 로그인 창을 열지 못했습니다. ${err.message}`);
    }
}
