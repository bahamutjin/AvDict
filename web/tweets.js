// X(트위터) 게시물의 공개 임베드 자료에서 사진과 작성자 프로필 사진 주소를 읽는다(블로그에 임베드된 게시물).
// 로그인이 필요 없고, 게시물이 지워졌거나 막히면 빈 값을 돌려준다.
export async function tweetImages(id) {
    if (!/^\d{5,25}$/.test(id)) return { photo: '', profile: '' };
    const response = await fetch(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&token=a`, {
        headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000),
    }).catch(() => null);
    const data = response?.ok ? await response.json().catch(() => null) : null;
    const safe = url => (/^https:\/\/pbs\.twimg\.com\//.test(url) ? url : '');
    const photos = (data?.mediaDetails ?? []).filter(media => media.type === 'photo').map(media => safe(media.media_url_https || '')).filter(Boolean);
    const profile = (data?.user?.profile_image_url_https || '').replace('_normal.', '_400x400.');
    return { photo: photos[0] || '', photos, profile: safe(profile) };
}

// 블로그에 옮겨 적은 게시물의 사진 링크(https://t.co/…)가 가리키는 게시물 번호. 모르면 ''.
export async function tweetIdOf(link) {
    if (!/^https:\/\/t\.co\/\w+$/.test(link)) return '';
    const response = await fetch(link, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(15000) }).catch(() => null);
    return response?.headers.get('location')?.match(/^https:\/\/(?:twitter|x)\.com\/\w+\/status\/(\d{5,25})/)?.[1] || '';
}

// 게시물마다의 사진 목록에서 저장할 사진: 모두 합쳐 5장 이하면 모두, 넘으면 게시물마다 앞의 2장씩 모두 합쳐 5장까지.
export function pickPhotos(lists, total = 5, each = 2) {
    if (lists.flat().length <= total) return lists.flat();
    return lists.flatMap(list => list.slice(0, each)).slice(0, total);
}
