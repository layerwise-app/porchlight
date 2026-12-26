import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSample } from '~/demo/backend';
import { findable, finder, partsOf, pieces, rank } from '~/shared/find';
import { world, type World } from './world';

const found = (text: string, query: string) => rank(findable(text), partsOf(query));
const marked = (text: string, query: string) => pieces(text, finder(query)!).filter((_, i) => i % 2);

describe('words', () => {
  it('are found whole, then by their start, and never in the middle', () => {
    expect(found('The cat, again', 'cat')).toBe(2);
    expect(found("That is the CAT's bowl", 'cat')).toBe(2);
    expect(found('Nobody minds, Catherine!!', 'cat')).toBe(1);
    expect(found('Educated on vacation, wildcat', 'cat')).toBe(0);
    expect(found('The cat sat with Catherine', 'cat cather')).toBe(1);
    expect(found('Only a cat', 'cat dog')).toBe(0);
    expect(found("I don't", "don't")).toBe(2);
    expect(found('done together', "don't")).toBe(0);
    expect(found('See https://example.com/a', 'example.com')).toBe(2);
    expect(found('Émile a dit', 'mile')).toBe(0);
    expect(found('我住在東京', '東京')).toBe(2);
    expect(found('Yes 🎉🎉', '🎉')).toBe(2);
  });

  it('are marked as they are written', () => {
    expect(marked('Cat, wildcat, and Catherine', 'cat')).toEqual(['Cat', 'Catherine']);
    expect(marked("I DON'T, he does", "don't")).toEqual(["DON'T"]);
    expect(marked('住在東京', '東京')).toEqual(['東京']);
    expect(finder('%_ ')).toBeUndefined();
    expect(pieces('a (b) c', finder('b')!).join('')).toBe('a (b) c');
  });
});

describe('search on the server', () => {
  let w: World;
  beforeAll(async () => { w = await world(); });
  afterAll(() => w.dispose());

  it('puts whole words first, then words that start the same, newest first', async () => {
    const room = await w.room();
    const ann = await w.join('Ann Aster');
    const say = async (body: string) => {
      w.pass(1000);
      return (await w.say(ann, room, body)).id;
    };
    const old = await say('A **cat** on the step');
    const whole = await say("The cat's back");
    const start = await say('Nobody minds, Catherine!!');
    await say('Educated about vacations');
    const long = await say(`${'x'.repeat(80)} is long`);
    const ids = async (words: string, skip = 0) =>
      (await ann.ask('search', { words, skip })).messages.map((m) => m.id);
    expect(await ids('CAT')).toEqual([whole, old, start]);
    expect(await ids('cat', 1)).toEqual([old, start]);
    expect(await ids('x'.repeat(70))).toEqual([long]);
    expect(await ids('%')).toEqual([]);
    expect((await ann.ask('search', { words: '%', from: ann.id })).messages).toEqual([]);
  });
});

it('the sample searches the same way', async () => {
  const s = createSample();
  const { rooms, people } = await s.ask('boot', {});
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? '';
  const room = rooms.find((r) => r.slug === 'front-porch')!.id;
  for (const body of ['A wildcat', 'A cat'])
    await s.ask('send', { id: crypto.randomUUID(), room, body, photos: [] });
  const { messages } = await s.ask('search', { words: 'cat' });
  const ranks = messages.map((m) =>
    found([m.body.replace(/<@([\w-]+)>/g, (_, id: string) => nameOf(id)), m.poll?.question, ...(m.poll?.options ?? [])].join(' '), 'cat')
  );
  expect(messages[0]!.body).toBe('A cat');
  expect(messages.some((m) => m.body === 'A wildcat')).toBe(false);
  expect(ranks).toEqual([...ranks].sort((a, b) => b - a));
  expect(ranks).not.toContain(0);
});
