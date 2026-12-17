// 사람 확인 화면을 사용자가 직접 마칠 때까지 기다리는 시간.
// 출근한 날 8~19시에는 볼 수 없으므로 3분만, 쉬는 날과 그 밖의 시간에는 10분을 기다린다.

// 주말이 아닌 공휴일과 대체공휴일(구글 '대한민국의 휴일' 캘린더). 해마다 다음 해를 더한다. 없는 해는 주말만 쉬는 날로 본다.
const HOLIDAYS = new Set([
    '2026-12-25',
    '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-01', '2027-05-03', '2027-05-05', '2027-05-13', '2027-07-19',
    '2027-08-16', '2027-09-14', '2027-09-15', '2027-09-16', '2027-10-04', '2027-10-11', '2027-12-27',
]);

export function challengeLimit(now = new Date()) {
    const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
    const off = [0, 6].includes(now.getDay()) || HOLIDAYS.has(day);
    const away = !off && now.getHours() >= 8 && now.getHours() < 19;
    return (away ? 3 : 10) * 60 * 1000;
}
