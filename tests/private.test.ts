import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { actions, type ActionName } from '~/server/actions';
import { findPhoto, savePhoto } from '~/server/photos';
import { findSelf } from '~/server/guard';
import type { Message } from '~/shared/types';
import { refusal, world, type Actor, type World } from './world';
import { jpegWithLocation } from './files';

const SECRETS = ['Surprise', 'balloon', 'party-planning', 'Priya', 'cake flavor'];

let w: World;
let ina: Actor;
let priya: Actor;
let outsider: Actor;
let host: Actor;
let room: { id: string; slug: string };
let message: Message;
let reply: Message;
let photo: string;
let poll: Message;
let outsiderCursor: string;

beforeAll(async () => {
  w = await world();
  ina = await w.host('Ina Host');
  priya = await w.join('Priya Inside');
  outsider = await w.join('Oscar Outside');
  host = await w.host('Hal Host');
  await w.confirm(outsider);
  outsiderCursor = (await outsider.ask('boot')).cursor;
  room = await ina.ask('createRoom', {
    name: 'Surprise party',
    about: 'balloon colors',
    house: 'bakery',
    private: true,
    people: [priya.id]
  });
  photo = crypto.randomUUID();
  const c = w.ctx(ina.token);
  await savePhoto(c, await findSelf(c), {
    id: photo,
    room: room.id,
    width: 10,
    height: 10,
    bytes: jpegWithLocation()
  });
  message = await w.say(ina, room.id, 'Which balloon color?', {
    photos: [{ id: photo, alt: 'balloon' }]
  });
  reply = await w.say(priya, room.id, `cake flavor first <@${outsider.id}>`, {
    replyTo: message.id
  });
  poll = await w.say(ina, room.id, '', {
    poll: { question: 'cake flavor', options: ['Lemon', 'Plum'], multi: false }
  });
  await priya.ask('sync', { cursor: (await priya.ask('boot')).cursor, room: room.id, typing: true });
  await ina.ask('react', { id: reply.id, emoji: '🎉', on: true });
  await ina.ask('pin', { id: message.id, on: true });
});
afterAll(() => w.dispose());

const leaks = (value: unknown) => {
  const text = JSON.stringify(value);
  return [
    ...SECRETS.filter((s) => s !== 'Priya').filter((s) => text.includes(s)),
    ...[room.id, room.slug, message.id, reply.id, poll.id, photo].filter((s) =>
      text.includes(s)
    )
  ];
};

describe('someone outside a private room', () => {
  it('gets the same refusal as for a room that does not exist, from every action that takes a room or a message', async () => {
    const attempts: Partial<Record<ActionName, unknown[]>> = {
      open: [{ room: room.id }, { room: room.id, message: message.id }],
      more: [{ room: room.id, before: 5 }],
      thread: [{ id: message.id }, { id: reply.id }],
      send: [
        { id: crypto.randomUUID(), room: room.id, body: 'hi' }
      ],
      edit: [{ id: message.id, body: 'x' }],
      remove: [{ id: message.id }],
      react: [{ id: message.id, emoji: '👍', on: true }],
      vote: [{ id: poll.id, choices: [0] }],
      pin: [{ id: message.id, on: false }],
      pinned: [{ room: room.id }],
      save: [{ id: message.id, on: true }],
      markRead: [{ room: room.id, seq: 1 }],
      notify: [{ room: room.id, notify: 'all' }],
      search: [{ words: 'balloon', room: room.id }],
      report: [{ id: message.id, reason: 'Spam', note: '' }],
      editRoom: [{ id: room.id, name: 'Mine', about: '', house: 'porch' }],
      setRoomPeople: [{ id: room.id, people: [host.id] }],
      closeRoom: [{ id: room.id }]
    };
    // A new action that takes a room or message must be added above.
    const takesOne = (Object.keys(actions) as ActionName[]).filter((name) => {
      const shape = (actions[name].input as { shape?: object }).shape ?? {};
      return 'room' in shape || ('id' in shape && actions[name].access === 'member');
    });
    const others = ['sync', 'mute'];
    expect(takesOne.filter((n) => !attempts[n] && !others.includes(n))).toEqual([]);

    for (const [name, inputs] of Object.entries(attempts))
      for (const input of inputs!) {
        // Hosts are outsiders too when they are not in the room.
        const who = actions[name as ActionName].access === 'member' ? [outsider, host] : [host];
        for (const person of who) {
          const error = await person
            .ask(name as ActionName, input as never)
            .then(() => null, (e: Error & { code: string }) => e);
          expect([name, error?.code]).toEqual([name, 'not-found']);
          expect(leaks({ m: error!.message })).toEqual([]);
        }
      }
  });

  it('sees nothing of it in any list, count, search, or digest', async () => {
    for (const person of [outsider, host]) {
      const boot = await person.ask('boot');
      expect(leaks(boot)).toEqual([]);
      expect(boot.rooms.map((r) => r.slug)).toEqual(['welcome', 'front-porch']);
      expect(boot.rooms.reduce((n, r) => n + r.unread + r.named + r.hour.length, 0)).toBe(0);
      // Someone in a private room is around, and that is all.
      expect(boot.people.find((p) => p.id === priya.id)).toMatchObject({ here: true, room: null });
      expect(leaks(await person.ask('digest'))).toEqual([]);
      expect((await person.ask('digest')).rest).toBe(0);
      for (const words of ['balloon', 'cake', 'Surprise'])
        expect(await person.ask('search', { words })).toEqual({ messages: [], more: false });
      expect(await person.ask('search', { words: '', from: priya.id })).toEqual({ messages: [], more: false });
      expect(await person.ask('saved')).toEqual([]);
    }
    for (const name of ['records', 'roster', 'reports', 'invitations'] as const)
      expect(leaks(await host.ask(name))).toEqual([]);
  });

  it('gets nothing from the change log, and a cursor that cannot be read', async () => {
    const answer = await outsider.ask('sync', { cursor: outsiderCursor, room: null });
    expect(leaks(answer)).toEqual([]);
    expect(answer.changes.filter((c) => !['here', 'person'].includes(c.k))).toEqual([]);
    for (const c of answer.changes) if (c.k === 'here') expect(c.room).toBeNull();
    // The same position looks different every time, so it does not count talk.
    const again = await outsider.ask('sync', { cursor: answer.cursor, room: null });
    expect(again.cursor).not.toBe(answer.cursor);
    expect(again.changes).toEqual([]);
  });

  it('cannot open its photo by address', async () => {
    for (const token of [outsider.token, host.token])
      expect(await refusal(findPhoto(w.ctx(token), photo, null))).toBe('not-found');
    expect(await refusal(findPhoto(w.ctx(null), photo, null))).toBe('signed-out');
    const { token } = await w.invite();
    expect(await refusal(findPhoto(w.ctx(null), photo, token))).toBe('not-found');
    expect(await refusal(findPhoto(w.ctx(priya.token), photo, null))).toBe('allowed');
  });

  it('is not named, counted, or emailed when someone inside writes their name', async () => {
    w.pass(3 * 86_400_000);
    await w.say(priya, room.id, `<@${outsider.id}> must not know`);
    await w.settle();
    expect(w.emails).toEqual([]);
    expect((await outsider.ask('boot')).rooms.some((r) => r.named > 0)).toBe(false);
  });

  it('cannot tell from a name that a private room exists', async () => {
    const made = await host.ask('createRoom', {
      name: 'Surprise party', about: '', house: 'porch', private: false, people: []
    });
    expect(made.slug).toBe('surprise-party');
    await host.ask('closeRoom', { id: made.id });
  });

  it('sees 1 message when someone inside reports it, without the lines around it', async () => {
    await priya.ask('report', { id: message.id, reason: 'Unkind', note: '' });
    const [report] = await host.ask('reports');
    expect(report!.message.body).toBe('Which balloon color?');
    expect(report!.around).toEqual([]);
    expect(report!.roomName).toBe('');
    expect(report!.message.room).toBe('');
    // A host who is in the room sees the lines around it.
    expect((await ina.ask('reports'))[0]!.around.length).toBeGreaterThan(0);
  });

  it('loses the room on the next request after being taken out', async () => {
    const { cursor } = await priya.ask('boot');
    await ina.ask('setRoomPeople', { id: room.id, people: [] });
    expect(await refusal(priya.ask('open', { room: room.id }))).toBe('not-found');
    const { changes } = await priya.ask('sync', { cursor, room: room.id });
    expect(changes).toContainEqual({ k: 'room-gone', id: room.id });
    expect(changes.some((c) => c.k === 'room' || c.k === 'message')).toBe(false);
  });
});

describe('direct conversations', () => {
  it('are found again, hold up to 8 people, and stay between them', async () => {
    const a = await priya.ask('direct', { people: [outsider.id] });
    const b = await outsider.ask('direct', { people: [priya.id] });
    expect(b.id).toBe(a.id);
    await w.say(priya, a.id, 'just us');
    expect(await refusal(ina.ask('open', { room: a.id }))).toBe('not-found');
    expect((await outsider.ask('boot')).rooms.find((r) => r.id === a.id)).toMatchObject({ unread: 1, notify: 'all' });
    const many = Array.from({ length: 8 }, () => crypto.randomUUID());
    expect(await refusal(priya.ask('direct', { people: many }))).toBe('invalid');
  });
});
