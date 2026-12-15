// Windows 경로 함수. 서버와 페이지가 함께 쓰므로 Node 모듈을 import하지 않는다.
const SEPARATOR = /[\\/]/;

export const nameOf = (path) => path.split(SEPARATOR).pop();
export const parentOf = (path) => path.slice(0, -nameOf(path).length - 1);

// 드라이브 문자는 대소문자가 달라도 같은 드라이브다. 비교할 수 있게 대문자로 맞춘다.
export const upperDrive = (path) => path.replace(/^[a-z](?=:)/, drive => drive.toUpperCase());

// 드라이브(G:\), 공유 폴더(\\서버\공유\), 맥 볼륨(/Volumes/이름/)의 루트. 맥 시동 디스크처럼 알 수 없으면 빈 문자열.
export function rootOf(path) {
    const root = path.match(/^[A-Za-z]:(?=[\\/])|^\\\\[^\\/]+[\\/][^\\/]+/)?.[0];
    if (root) return `${root}\\`;
    const volume = path.match(/^\/Volumes\/[^/]+/)?.[0];
    return volume ? `${volume}/` : '';
}

// 경로에 쓰인 구분자. 맥 경로(/로 시작)는 /, 그 밖에는 \.
export const separatorOf = (path) => (path.startsWith('/') ? '/' : '\\');

// before나 그 하위 경로이면 after로 옮긴 경로를 준다. G:\A-1을 바꿀 때 G:\A-10은 바뀌지 않는다.
export function movePath(path, before, after) {
    const [from, to] = [upperDrive(path), upperDrive(before)];
    const inside = from === to || (from.startsWith(to) && SEPARATOR.test(from[to.length]));
    return inside ? after + path.slice(before.length) : path;
}
