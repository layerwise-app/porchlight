import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refusal, world, type Actor, type World } from './world';

let w: World;
let room: string;
let ann: Actor;
let ben: Actor;
beforeAll(async () => {
  w = await world();
  room = await w.room();
  ann = await w.join('Ann Aster');
  ben = await w.join('Ben Birch');
});
afterAll(() => w.dispose());

const inRoom = async (who: Actor) =>
  (await who.ask('boot')).rooms.find((r) => r.id === room)!;

describe('unread counts', () => {
  it('are the same on 2 devices, and reading on 1 clears the other', async () => {
    const phone = await ben.ask('boot');
    let laptopCursor = phone.cursor;
    const sent = [];
    for (let i = 0; i < 5; i++) sent.push(await w.say(ann, room, i === 3 ? `<@${ben.id}> look` : `m${i}`));
    await w.say(ben, room, 'my own is not unread');
    expect(await inRoom(ben)).toMatchObject({ unread: 5, named: 1 });

    laptopCursor = (await ben.ask('sync', { cursor: laptopCursor, room: null })).cursor;
    await ben.ask('markRead', { room, seq: sent[2]!.seq });
    const answer = await ben.ask('sync', { cursor: laptopCursor, room: null });
    const self = answer.changes.find((c) => c.k === 'self');
    expect(self).toMatchObject({ s: { reads: { [room]: { unread: 2, named: 1, seq: sent[2]!.seq } } } });

    // A slower device cannot take back what was read.
    await ben.ask('markRead', { room, seq: sent[0]!.seq });
    expect(await inRoom(ben)).toMatchObject({ unread: 2 });
    // Mark as unread can.
    await ben.ask('markRead', { room, seq: sent[0]!.seq, unread: true });
    expect(await inRoom(ben)).toMatchObject({ unread: 4, named: 1 });
    // Nobody else learns about it.
    const annAnswer = await ann.ask('sync', { cursor: (await ann.ask('boot')).cursor, room });
    expect(annAnswer.changes).toEqual([]);
    // A deleted message is not unread.
    await ann.ask('remove', { id: sent[3]!.id });
    expect(await inRoom(ben)).toMatchObject({ unread: 3, named: 0 });
  });

  it('start at nothing for someone who just joined', async () => {
    const cy = await w.join('Cy Cedar');
    expect(await inRoom(cy)).toMatchObject({ unread: 0 });
  });
});

describe('who is here', () => {
  it('is the room you last walked into, with 2 devices open', async () => {
    const other = await w.room('welcome');
    const di = await w.join('Dee Dogwood');
    const { cursor } = await di.ask('boot');
    const where = async () => (await ann.ask('boot')).people.find((p) => p.id === di.id)!.room;
    await di.ask('sync', { cursor, room });
    await di.ask('sync', { cursor, room: other });
    await di.ask('sync', { cursor, room, still: true });
    expect(await where()).toBe(other);
    await di.ask('sync', { cursor, room, still: true, typing: true });
    expect(await where()).toBe(room);
    // The first device to ask after everyone was gone is where you are.
    w.pass(10 * 60_000);
    await di.ask('sync', { cursor, room: other, still: true });
    expect(await where()).toBe(other);
  });
});

describe('catching up', () => {
  it('folds a room by counting, and opens the gaps in place', async () => {
    const latest = await inRoom(ben);
    await ben.ask('markRead', { room, seq: latest.lastSeq });
    w.pass(20 * 3_600_000);
    const people = [ann, w.owner];
    const sent = [];
    for (let i = 0; i < 30; i++) {
      if (i % 15 === 0) w.pass(61_000);
      sent.push(await w.say(people[i % 2]!, room, i === 20 ? `<@${ben.id}> can you help?` : `talk ${i}`));
    }
    const loved = sent[8]!;
    for (const emoji of ['👍', '❤️', '🎉']) await w.owner.ask('react', { id: loved.id, emoji, on: true });
    const page = await ben.ask('open', { room });
    expect(page.since).toBeGreaterThan(0);
    const fresh = page.messages.filter((m) => m.seq > latest.lastSeq);
    expect(fresh.map((m) => m.id)).toEqual([loved.id, sent[20]!.id, sent[28]!.id, sent[29]!.id]);
    expect(page.gaps.map((g) => g.count)).toEqual([8, 11, 7]);
    const gap = page.gaps[1]!;
    const inside = await ben.ask('more', { room, after: gap.after, before: gap.before });
    expect(inside.messages.length).toBe(11);
    expect((await ben.ask('open', { room, whole: true })).gaps).toEqual([]);

    const digest = await ben.ask('digest');
    expect(digest.items.map((i) => [i.m.id, i.why])).toEqual([
      [sent[20]!.id, ['names you']],
      [loved.id, ['3 reactions']]
    ]);
    expect(digest.rest).toBe(28);
  });
});

describe('search', () => {
  it('finds by words, person, room, and date', async () => {
    const m = await w.say(ann, room, `The **100%** wool mittens, <@${ben.id}>`);
    const ids = async (input: object) =>
      (await ben.ask('search', { words: '', ...input })).messages.map((x) => x.id);
    expect(await ids({ words: 'wool MITTENS' })).toEqual([m.id]);
    expect(await ids({ words: '100%' })).toEqual([m.id]);
    expect(await ids({ words: 'ben birch' })).toContain(m.id);
    expect(await ids({ words: 'mittens', from: ben.id })).toEqual([]);
    expect(await ids({ words: 'mittens', since: m.at + 1 })).toEqual([]);
    expect(await ids({ words: 'mittens', until: m.at, room })).toEqual([m.id]);
    const page = await ben.ask('open', { room, message: m.id });
    expect(page.target).toBe(m.id);
  });
});

describe('limits', () => {
  it('stop a person at 20 messages a minute, and a retry still counts as sent', async () => {
    const di = await w.join('Di Dogwood');
    const results = await Promise.all(Array.from({ length: 25 }, (_, i) => refusal(w.say(di, room, `fast ${i}`))));
    expect(results.filter((r) => r === 'allowed').length).toBe(20);
    expect(results.filter((r) => r === 'slow-down').length).toBe(5);
    expect(await refusal(w.say(ann, room, 'others are fine'))).toBe('allowed');
    w.pass(61_000);
    expect(await refusal(w.say(di, room, 'again'))).toBe('allowed');
  });
});

describe('email when someone names you', () => {
  it('goes to people away for a day, once a day, and can be turned off', async () => {
    const eli = await w.join('Eli Elm');
    await w.confirm(eli);
    await w.say(ann, room, `<@${eli.id}> hello`);
    await w.settle();
    expect(w.emails.length).toBe(0);
    w.pass(25 * 3_600_000);
    await Promise.all([1, 2, 3].map((i) => w.say(ann, room, `<@${eli.id}> <b>note</b> ${i}`)));
    await w.settle();
    expect(w.emails.length).toBe(1);
    const [mail] = w.emails;
    expect(mail!.subject).toBe('Ann Aster named you in Front Porch');
    expect(mail!.html).not.toContain('<b>note');
    w.pass(25 * 3_600_000);
    const token = /email-off\?t=(\S+)/.exec(mail!.text!)![1]!;
    const { run } = await import('~/server/actions');
    expect(await refusal(run(w.ctx(), 'emailOff', { token: `${token}x` }))).toBe('not-found');
    await run(w.ctx(), 'emailOff', { token });
    await w.say(ann, room, `<@${eli.id}> again`);
    await w.settle();
    expect(w.emails.length).toBe(1);
  });

  it('stops at the total for a day', async () => {
    w.config.limits.emailsPerDay = 1;
    const two = [await w.join('Fay Fir'), await w.join('Gus Gum')];
    for (const p of two) await w.confirm(p);
    w.pass(49 * 3_600_000);
    const before = w.emails.length;
    for (const p of two) await w.say(ann, room, `<@${p.id}> hi`);
    await w.settle();
    expect(w.emails.length - before).toBe(1);
  });
});
