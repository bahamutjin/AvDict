import { expect, it } from 'vitest';
import { pickPhotos } from '../web/tweets.js';

it('사진이 5장 이하면 모두, 넘으면 게시물마다 2장씩 5장까지 고른다', () => {
    expect(pickPhotos([['a1', 'a2', 'a3'], ['b1', 'b2']])).toEqual(['a1', 'a2', 'a3', 'b1', 'b2']);
    expect(pickPhotos([['a1', 'a2', 'a3', 'a4'], ['b1', 'b2', 'b3'], ['c1']])).toEqual(['a1', 'a2', 'b1', 'b2', 'c1']);
    expect(pickPhotos([['a1', 'a2'], ['b1', 'b2'], ['c1', 'c2'], ['d1']])).toEqual(['a1', 'a2', 'b1', 'b2', 'c1']);
    expect(pickPhotos([])).toEqual([]);
});
