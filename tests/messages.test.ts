import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attachment, change, session } from '~/db/schema';
import { tidy } from '~/server/log';
import { findSelf } from '~/server/guard';
import { savePhoto } from '~/server/photos';
import type { Change, Message, SyncAnswer } from '~/shared/types';
import { jpegWithLocation } from './files';
import { refusal, world, type Actor, type World } from './world';

let w: World;
let room: string;
let ann: Actor;
let ben: Actor;
beforeAll(async () => {
  w = await world((c) => {
    c.limits.messagesPerMinute = 1000;
  });
  room = await w.room();
  ann = await w.join('Ann Aster');
  ben = await w.join('Ben Birch');
});
afterAll(() => w.dispose());

const messagesIn = (changes: Change[]) =>
  changes.flatMap((c) => (c.k === 'message' ? [c.m] : []));

/** A screen: keeps what it was told, as the app does. */
function screen(who: Actor) {
  const seen = new Map<string, Message>();
  let cursor = '';
  return {
    seen,
    async start() {
      cursor = (await who.ask('boot')).cursor;
    },
    async sync(): Promise<SyncAnswer> {
      const answer = await who.ask('sync', { cursor, room });
      cursor = answer.cursor;
      for (const m of messagesIn(answer.changes)) seen.set(m.id, m);
      return answer;
    },
    list: () =>
      [...seen.values()].sort((a, b) => a.seq - b.seq).map((m) => `${m.seq} ${m.body}`)
  };
}

describe('sending', () => {
  it('saves the same message once when it is sent 3 times', async () => {
    const input = { id: crypto.randomUUID(), room, body: 'only once' };
    const answers = await Promise.all([1, 2, 3].map(() => ann.ask('send', input)));
    const later = await ann.ask('send', input);
    expect(new Set([...answers, later].map((m) => m.seq)).size).toBe(1);
    expect((await ann.ask('search', { words: 'only once' })).messages.length).toBe(1);
    const logged = await w.db.select().from(change).where(eq(change.refId, input.id));
    expect(logged.length).toBe(1);
    expect(await refusal(ben.ask('send', input))).toBe('invalid');
  });

  it('gives every screen the same order when 5 people send 200 messages at once', async () => {
    const crowd = [ann, ben, ...(await Promise.all(['Cy Cedar', 'Di Dogwood', 'Eli Elm'].map((n) => w.join(n))))];
    const screens = crowd.map(screen);
    await Promise.all(screens.map((s) => s.start()));
    const talk = { open: true };
    // Screens ask while messages are still arriving.
    const watching = Promise.all(
      screens.map(async (s) => {
        while (talk.open) {
          await s.sync();
          await new Promise((r) => setTimeout(r, 150));
        }
        await s.sync();
      })
    );
    await Promise.all(
      Array.from({ length: 200 }, (_, i) => w.say(crowd[i % 5]!, room, `burst ${i}`))
    );
    talk.open = false;
    await watching;
    const orders = screens.map((s) => s.list());
    expect(orders[0]!.length).toBe(200);
    for (const order of orders) expect(order).toEqual(orders[0]);
    const seqs = [...screens[0]!.seen.values()].map((m) => m.seq).sort((a, b) => a - b);
    expect(new Set(seqs).size).toBe(200);
    expect(seqs.at(-1)! - seqs[0]!).toBe(199);
    const page = await ben.ask('open', { room, whole: true });
    expect(page.messages.map((m) => m.seq)).toEqual([...page.messages.map((m) => m.seq)].sort((a, b) => a - b));
  });

  it('removes scripts, unsafe links, and hidden characters, and keeps code', async () => {
    const m = await w.say(
      ann,
      room,
      'hi <script>alert(1)</script><scr<script>x</script>ipt>bad</script> <img src=x onerror=alert(1)> ' +
        '<b onclick="x()">bold</b> [click](javascript:alert(1)) [ok](https://example.com/a) \u202Etxt `<script>shown</script>`'
    );
    expect(m.body).not.toMatch(/alert|onerror|onclick|javascript:|\u202E/i);
    expect(m.body.replace(/`[^`]*`/g, '')).not.toMatch(/<\/?(script|img)/i);
    expect(m.body).toContain('[ok](https://example.com/a)');
    expect(m.body).toContain('`<script>shown</script>`');
    expect(await refusal(w.say(ann, room, '<script>x</script>'))).toBe('invalid');
    expect(await refusal(w.say(ann, room, 'x'.repeat(4001)))).toBe('invalid');
  });

  it('puts an answer to an answer in the same margin', async () => {
    const root = await w.say(ann, room, 'root');
    const a = await w.say(ben, room, 'a', { replyTo: root.id });
    const b = await w.say(ann, room, 'b', { replyTo: a.id });
    expect(b.replyTo).toBe(root.id);
    const list = await ben.ask('thread', { id: a.id });
    expect(list.map((m) => m.body)).toEqual(['root', 'a', 'b']);
    expect(list[0]!.replies).toBe(2);
    await ann.ask('remove', { id: b.id });
    expect((await ben.ask('thread', { id: root.id }))[0]!.replies).toBe(1);
  });
});

describe('edits and deletions', () => {
  it('reach everyone and say that they happened', async () => {
    const m = await w.say(ann, room, 'frist');
    const other = screen(ben);
    await other.start();
    await ann.ask('edit', { id: m.id, body: 'first' });
    await other.sync();
    expect(other.seen.get(m.id)).toMatchObject({ body: 'first', editedAt: expect.any(Number) });
    await ann.ask('remove', { id: m.id });
    await other.sync();
    expect(other.seen.get(m.id)).toMatchObject({ body: '', removed: 'author' });
    expect((await ben.ask('search', { words: 'first' })).messages.some((x) => x.id === m.id)).toBe(false);
    expect(await refusal(ben.ask('remove', { id: (await w.say(ann, room, 'mine')).id }))).toBe('forbidden');
  });

  it('allow editing for 15 minutes, and only your own', async () => {
    const m = await w.say(ann, room, 'typo');
    expect(await refusal(ben.ask('edit', { id: m.id, body: 'x' }))).toBe('forbidden');
    w.pass(14 * 60_000);
    expect(await refusal(ann.ask('edit', { id: m.id, body: 'ok' }))).toBe('allowed');
    w.pass(2 * 60_000);
    expect(await refusal(ann.ask('edit', { id: m.id, body: 'late' }))).toBe('forbidden');
  });

  it('delete the photos too, and photos lose their location', async () => {
    const id = crypto.randomUUID();
    const c = w.ctx(ann.token);
    await savePhoto(c, await findSelf(c), { id, room, width: 40, height: 30, bytes: jpegWithLocation() });
    const [row] = await w.db.select().from(attachment).where(eq(attachment.id, id));
    const kept = String.fromCharCode(...w.files.get(row!.key)!);
    expect(kept).not.toMatch(/GPS|Exif|xap|comment/);
    expect(await refusal(w.say(ben, room, 'steal', { photos: [{ id, alt: '' }] }))).toBe('invalid');
    const m = await w.say(ann, room, '', { photos: [{ id, alt: 'A cat' }] });
    expect(m.photos).toEqual([{ id, alt: 'A cat', width: 40, height: 30 }]);
    await ann.ask('remove', { id: m.id });
    expect(w.files.has(row!.key)).toBe(false);
  });
});

describe('the change log', () => {
  it('sends a cursor that is too old, or made up, back to the start', async () => {
    const { cursor } = await ben.ask('boot');
    await w.say(ann, room, 'while away');
    w.pass(23 * 3_600_000);
    expect((await ben.ask('sync', { cursor, room })).reset).toBeUndefined();
    w.pass(2 * 3_600_000);
    expect(await ben.ask('sync', { cursor, room })).toMatchObject({ reset: true, changes: [] });
    expect((await ben.ask('sync', { cursor: 'nonsense', room })).reset).toBe(true);
    // Old entries go during normal requests, and numbering goes on.
    await tidy(w.ctx());
    const [left] = await w.db.select({ n: sql<number>`count(*)` }).from(change).where(sql`created_at < ${Date.now() + 1000}`);
    expect(left!.n).toBe(0);
    const s = screen(ben);
    await s.start();
    await w.say(ann, room, 'after tidying');
    await s.sync();
    expect(s.list().at(-1)).toContain('after tidying');
  });

  it('starts over instead of sending more than its limit', async () => {
    const { cursor } = await ben.ask('boot');
    w.config.limits.changesPerAnswer = 5;
    for (let i = 0; i < 7; i++) await w.say(ann, room, `many ${i}`);
    expect((await ben.ask('sync', { cursor, room })).reset).toBe(true);
    w.config.limits.changesPerAnswer = 400;
  });

  it('costs 2 indexed rows or fewer when nothing is new', async () => {
    let { cursor } = await ben.ask('boot');
    cursor = (await ben.ask('sync', { cursor, room })).cursor;
    w.meter.reset();
    const answer = await ben.ask('sync', { cursor, room });
    expect(answer.changes).toEqual([]);
    expect(w.meter.queries).toBeLessThanOrEqual(2);
    expect(w.meter.rows).toBeLessThanOrEqual(2);
  });
});

describe('a cursor', () => {
  it('works only for the person and session it was made for', async () => {
    const { cursor } = await ben.ask('boot');
    expect((await ann.ask('sync', { cursor, room })).reset).toBe(true);
    const { run } = await import('~/server/actions');
    expect(await refusal(run(w.ctx(null), 'sync', { cursor, room }))).toBe('signed-out');
    expect(await refusal(run(w.ctx('another-session'), 'sync', { cursor, room }))).toBe('signed-out');
  });

  it('does not outlive an ended session by more than 45 seconds', async () => {
    const eve = await w.join('Eve Elder');
    let { cursor } = await eve.ask('boot');
    await w.db.delete(session).where(eq(session.userId, eve.id));
    expect(await refusal(eve.ask('open', { room }))).toBe('signed-out');
    for (let i = 0; i < 4; i++) {
      w.pass(11_000);
      cursor = (await eve.ask('sync', { cursor, room })).cursor;
    }
    w.pass(11_000);
    expect(await refusal(eve.ask('sync', { cursor, room }))).toBe('signed-out');
  });
});

describe('polls and reactions', () => {
  it('count each person once', async () => {
    const m = await w.say(ann, room, '', { poll: { question: 'When?', options: ['June 13', 'June 20'], multi: false } });
    await ben.ask('vote', { id: m.id, choices: [0] });
    const after = await ben.ask('vote', { id: m.id, choices: [1] });
    expect(after.poll!.votes).toEqual([[], [ben.id]]);
    expect(await refusal(ben.ask('vote', { id: m.id, choices: [0, 1] }))).toBe('invalid');
    await ben.ask('react', { id: m.id, emoji: '👍', on: true });
    const twice = await ben.ask('react', { id: m.id, emoji: '👍', on: true });
    expect(twice.reactions).toEqual({ '👍': [ben.id] });
    expect(await refusal(ben.ask('react', { id: m.id, emoji: '💣', on: true }))).toBe('invalid');
  });
});
