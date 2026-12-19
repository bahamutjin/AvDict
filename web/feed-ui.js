// 피드 화면들(feed-tab.js, feed-people.js, feed-explore.js, feed-oppai.js)이 함께 쓰는 화면 함수: 요소 만들기, 링크, 사진 크게 보기.
// 불러오기만 해서는 document를 건드리지 않는다(서버의 portal-sheet.js도 feed-tab.js를 거쳐 이 파일을 불러온다).

export const imageUrl = (path) => `/${path.split('/').map(encodeURIComponent).join('/')}`;
export const isWebUrl = (url) => /^https?:\/\//i.test(url);
// 움짤(본문 동영상의 앞 6초 mp4, web/media.js). 사진 대신 소리 없이 반복 재생한다.
export const isClip = (path) => /\.mp4$/i.test(path);

// 요소 하나. 빈 자식(false, null, '')은 뺀다. 글과 이름은 외부 사이트 자료라서 textContent로만 넣는다.
export const make = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(child => child || child === 0));
    return node;
};
export const button = (textContent, onclick, props, ...children) => make('button', { type: 'button', textContent, onclick, ...props }, ...children);
// 웹 주소면 새 창 링크, 아니면 글자만
export const link = (textContent, url, props) => (isWebUrl(url ?? '')
    ? make('a', { textContent, href: url, target: '_blank', rel: 'noreferrer', ...props }) : make('span', { textContent, ...props }));

// 사진 크게 보기: index.html의 #feedViewer 하나를 모든 화면이 쓴다. 움짤은 video, 사진은 img에 보인다.
let viewer = null;
function setupViewer() {
    const $ = (id) => document.getElementById(id);
    const state = { photos: [], at: 0 };
    const turn = (step) => {
        const { photos } = state;
        state.at = (state.at + step + photos.length) % photos.length;
        const { src, name } = photos[state.at];
        const clip = isClip(src);
        $('feedPhoto').hidden = clip;
        $('feedClip').hidden = !clip;
        if (clip) $('feedClip').src = imageUrl(src);
        else {
            $('feedClip').removeAttribute('src');
            $('feedPhoto').src = imageUrl(src);
        }
        $('feedPhoto').alt = `${name} 사진`;
        $('feedPhotoCount').textContent = `${name} ${state.at + 1}/${photos.length}`;
        $('feedPrev').hidden = $('feedNext').hidden = photos.length < 2;
    };
    $('feedPrev').onclick = () => turn(-1);
    $('feedNext').onclick = () => turn(1);
    $('feedViewerClose').onclick = () => $('feedViewer').close();
    $('feedViewer').addEventListener('close', () => $('feedClip').removeAttribute('src'));
    $('feedViewer').onkeydown = ({ key }) => { if (key === 'ArrowLeft') turn(-1); else if (key === 'ArrowRight') turn(1); };
    return { state, turn };
}
// paths: data 아래 경로 목록(사진·움짤), index: 처음 보일 차례, name: 사진 이름(배우명이나 글 제목)
export function enlarge(paths, index, name) {
    if (!paths.length) return;
    viewer ??= setupViewer();
    viewer.state.photos = paths.map(src => ({ src, name }));
    viewer.state.at = Math.max(0, index);
    viewer.turn(0);
    document.getElementById('feedViewer').showModal();
}
