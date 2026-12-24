// A bad card in the hosted feed used to crash the app when opened, and stayed
// cached. The list is now checked card by card.
jest.mock('@react-navigation/native', () => ({ useFocusEffect: jest.fn() }));
jest.mock('../data/feed/images', () => ({ FEED_IMAGES: {} }));

import { cleanStoryList } from '../lib/feed';

const HOSTED = require('../../docs/feed/v1/stories.json');

describe('cleanStoryList', () => {
  it('keeps every real card exactly as published', () => {
    const out = cleanStoryList(HOSTED)!;
    expect(out).toHaveLength(HOSTED.stories.length);
    expect(out[0]).toEqual(HOSTED.stories[0]);
  });

  it('repairs or drops malformed cards instead of failing', () => {
    const out = cleanStoryList({
      stories: [
        { id: 'ok', title: 'T', micro: 'M' }, // body, sources, lesson missing
        { id: 'no-text', title: 'T' }, // no micro: dropped
        null,
        { id: 'bad-i18n', title: 'T', micro: 'M', body: ['p', 3], i18n: { bn: { title: 'x' }, ar: { title: 'a', micro: 'b' } } },
      ],
    })!;
    expect(out.map((s) => s.id)).toEqual(['ok', 'bad-i18n']);
    expect(out[0]).toMatchObject({ body: [], sources: [], lesson: '', i18n: {} });
    expect(out[1].body).toEqual(['p']);
    expect(Object.keys(out[1].i18n)).toEqual(['ar']);
  });

  it('rejects things that are not a story list', () => {
    expect(cleanStoryList(null)).toBeNull();
    expect(cleanStoryList({ stories: 'x' })).toBeNull();
    expect(cleanStoryList({ stories: [{ id: 1 }] })).toBeNull();
  });
});
