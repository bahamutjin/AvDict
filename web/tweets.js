// X(트위터) 게시물의 공개 임베드 자료에서 사진과 작성자 프로필 사진 주소를 읽는다(블로그에 임베드된 게시물).
// 로그인이 필요 없고, 게시물이 지워졌거나 막히면 빈 값을 돌려준다.
export async function tweetImages(id) {
    if (!/^\d{5,25}$/.test(id)) return { photo: '', profile: '' };
    const response = await fetch(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&token=a`, {
        headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000),
    }).catch(() => null);
    const data = response?.ok ? await response.json().catch(() => null) : null;
    const photo = data?.mediaDetails?.find(media => media.type === 'photo')?.media_url_https || '';
    const profile = (data?.user?.profile_image_url_https || '').replace('_normal.', '_400x400.');
    const safe = url => (/^https:\/\/pbs\.twimg\.com\//.test(url) ? url : '');
    return { photo: safe(photo), profile: safe(profile) };
}
