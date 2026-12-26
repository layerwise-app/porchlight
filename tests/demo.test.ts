import { afterEach, expect, test, vi } from 'vitest';
import { Porch } from '~/client/porch';
import { lifeOf } from '~/components/street/life';
import { createSample } from '~/demo/backend';
import type { ActionName } from '~/server/actions';
import type { Message } from '~/shared/types';

afterEach(() => vi.unstubAllGlobals());

test('the sample answers everything without 1 request or 1 thing stored', async () => {
  const never = vi.fn(() => {
    throw new Error('The sample may not do this.');
  });
  vi.stubGlobal('fetch', never);
  vi.stubGlobal('XMLHttpRequest', never);
  vi.stubGlobal('WebSocket', never);
  vi.stubGlobal('navigator', { sendBeacon: never });
  vi.stubGlobal('indexedDB', { open: never });
  vi.stubGlobal('localStorage', { getItem: never, setItem: never });
  const s = createSample();
  const boot = await s.ask('boot', {});
  const room = boot.rooms.find((r) => r.slug === 'front-porch')!.id;
  const id = crypto.randomUUID();
  const photo = crypto.randomUUID();
  await s.sendPhoto({ id: photo, room, width: 10, height: 10, file: new Blob(['x']) });
  const sent = await s.ask('send', { id, room, body: 'Hello', photos: [{ id: photo, alt: 'A test' }] });
  expect(sent.photos).toHaveLength(1);
  await s.ask('sync', { cursor: 'sample', room, typing: true });
  await s.ask('open', { room });
  await s.ask('more', { room, before: 100 });
  await s.ask('thread', { id });
  await s.ask('digest', {});
  await s.ask('edit', { id, body: 'Hello again' });
  await s.ask('react', { id, emoji: '👍', on: true });
  await s.ask('save', { id, on: true });
  await s.ask('saved', {});
  await s.ask('markRead', { room, seq: 1, unread: true });
  await s.ask('notify', { room, notify: 'all' });
  await s.ask('search', { words: 'party' });
  await s.ask('report', { id, reason: 'Spam', note: '' });
  await s.ask('mute', { id: 'bea', on: true });
  await s.ask('direct', { people: ['bea'] });
  await s.ask('profile', { name: 'Robin', about: '', mentionEmails: false });
  await s.ask('remove', { id });
  expect(never).not.toHaveBeenCalled();
  for (const name of ['invite', 'pause', 'leave', 'createRoom'] as ActionName[])
    await expect(s.ask(name, {} as never)).rejects.toThrow('not in the sample');
});

test('the sample is as big and as varied as it says', async () => {
  const s = createSample();
  const { rooms, people } = await s.ask('boot', {});
  const open = rooms.filter((r) => r.kind === 'open');
  expect(people).toHaveLength(64);
  expect(open).toHaveLength(9);
  const total = rooms.reduce((n, r) => n + r.lastSeq, 0);
  expect(total).toBeGreaterThan(1700);
  expect(total).toBeLessThan(1900);
});

test('a message that arrives after a later one takes its place in order', () => {
  const say = (seq: number, author: string): Message => ({
    id: `m${seq}`, room: 'r', seq, author, body: String(seq), at: Date.now(),
    replies: 0, names: [], photos: [], reactions: {}
  });
  const porch = new Porch(createSample(), {
    status: 'ready',
    me: { id: 'me', name: 'Me', role: 'member', about: '', email: '', emailConfirmed: true, mentionEmails: true },
    rooms: {
      r: {
        id: 'r', slug: 'r', kind: 'open', name: 'R', about: '', house: 'hall', position: 0, lastSeq: 1,
        lastAt: 0, hour: [], readSeq: 1, readAt: 0, unread: 0, named: 0, notify: 'all'
      }
    },
    messages: { m1: say(1, 'ann') },
    open: { r: { ids: ['m1'], gaps: [], older: false, newer: false, line: 1, opened: 1, end: 1 } }
  });
  const hear = (m: Message, fromLog?: boolean) =>
    (porch as unknown as { apply(a: object, log?: boolean): void }).apply({ changes: [{ k: 'message', m }] }, fromLog);
  hear(say(3, 'me'));
  hear(say(2, 'ben'), true);
  hear(say(3, 'me'), true);
  expect(porch.get().open.r!.ids).toEqual(['m1', 'm2', 'm3']);
  expect(porch.get().rooms.r!.unread).toBe(1);
});

test('you count in the room you are in as soon as you walk in', async () => {
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  vi.stubGlobal('window', new EventTarget());
  const porch = new Porch(createSample());
  await porch.start();
  const { me, rooms, people, now } = porch.get();
  const kitchen = Object.values(rooms).find((r) => r.slug === 'kitchen')!;
  const here = () => lifeOf(kitchen, { people: porch.get().people, now }).here;
  const before = lifeOf(kitchen, { people, now }).here;
  porch.goTo(kitchen.id);
  expect(here()).toBe(before + 1);
  // Late news about yourself from the server does not take you out again.
  (porch as unknown as { apply(a: object): void }).apply({ changes: [{ k: 'person', p: { ...people[me.id]!, room: null } }] });
  expect(here()).toBe(before + 1);
  porch.goTo(null);
  expect(here()).toBe(before);
  porch.stop();
});
