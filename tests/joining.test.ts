import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { invitation, member, message, session, tally, user } from '~/db/schema';
import { run } from '~/server/actions';
import { refusal, world, type World } from './world';

let w: World;
beforeAll(async () => {
  w = await world();
});
afterAll(() => w.dispose());

const join = (token: string, n: number, name = `Guest Number ${n}`) =>
  run(w.ctx(null, `10.2.0.${n}`), 'join', {
    token,
    name,
    email: `guest${n}@example.test`,
    password: 'a long password'
  });

describe('invitations', () => {
  it('let 1 person in when 20 people use the last place', async () => {
    const { token, id } = await w.invite(1);
    const results = await Promise.all(Array.from({ length: 20 }, (_, n) => refusal(join(token, n))));
    expect(results.filter((r) => r === 'allowed').length).toBe(1);
    expect(results.filter((r) => r === 'not-found').length).toBe(19);
    const [row] = await w.db.select().from(invitation).where(eq(invitation.id, id));
    expect(row!.uses).toBe(1);
    const [people] = await w.db.select({ n: sql<number>`count(*)` }).from(user);
    expect(people!.n).toBe(2);
  });

  it('stop working when they end, are revoked, or are wrong', async () => {
    const old = await w.invite(5, 1);
    const ended = await w.invite(5);
    await w.owner.ask('revoke', { id: ended.id });
    expect(await refusal(join(ended.token, 31))).toBe('not-found');
    expect(await refusal(join('AAAAAAAAAAAAAAAAAAAAAA', 32))).toBe('not-found');
    expect(await refusal(join('', 33))).toBe('forbidden');
    w.pass(25 * 3_600_000);
    expect(await refusal(join(old.token, 34))).toBe('not-found');
    w.pass(-25 * 3_600_000);
  });

  it('give the place back when an account cannot be made', async () => {
    const { token, id } = await w.invite(1);
    expect(await refusal(join(token, 40, 'Olive Owner'))).toBe('taken');
    expect(
      await refusal(run(w.ctx(null, '10.3.0.1'), 'join', { token, name: 'New Name', email: 'owner@example.test', password: 'a long password' }))
    ).toBe('taken');
    const [row] = await w.db.select().from(invitation).where(eq(invitation.id, id));
    expect(row!.uses).toBe(0);
    expect(await refusal(join(token, 41))).toBe('allowed');
  });

  it('hold a 128-bit token that is not kept', async () => {
    const { token } = await w.invite();
    expect(Buffer.from(token, 'base64url').length).toBe(16);
    expect(JSON.stringify(await w.db.select().from(invitation))).not.toContain(token);
    expect(JSON.stringify(await w.owner.ask('invitations'))).not.toContain(token);
  });

  it('show a guest the Welcome room and nothing else', async () => {
    const welcome = await w.room('welcome');
    await w.say(w.owner, welcome, 'Hello, guests');
    await w.say(w.owner, await w.room(), 'members only');
    const { token } = await w.invite();
    const seen = await run(w.ctx(), 'peek', { token });
    expect(seen.room!.name).toBe('Welcome');
    expect(seen.messages.map((m) => m.body)).toEqual(['Hello, guests']);
    expect(await refusal(run(w.ctx(), 'peek', { token: '' }))).toBe('not-found');
  });

  it('are not needed when the config opens the door', async () => {
    w.config.join.openToAnyone = true;
    expect(await refusal(join('', 50))).toBe('allowed');
    w.config.join.openToAnyone = false;
  });
});

describe('limits before joining', () => {
  it('count sign-ups and invitation tries without keeping addresses', async () => {
    const c = () => w.ctx(null, '203.0.113.77');
    const tries = [];
    for (let i = 0; i < 42; i++) tries.push(await refusal(run(c(), 'peek', { token: 'nope' })));
    expect(tries.filter((t) => t === 'slow-down').length).toBe(2);
    const joins = [];
    for (let i = 0; i < 12; i++)
      joins.push(await refusal(run(c(), 'join', { token: '', name: 'Some One', email: 'x@example.test', password: 'long enough' })));
    expect(joins.filter((t) => t === 'slow-down').length).toBe(2);
    expect(JSON.stringify(await w.db.select().from(tally))).not.toContain('203.0.113');
    const sessions = await w.db.select().from(session);
    expect(sessions.every((s) => !s.ipAddress && !s.userAgent)).toBe(true);
  });
});

describe('leaving', () => {
  it('deletes the account and keeps or deletes messages as asked', async () => {
    const room = await w.room();
    const stay = await w.join('Kay Keeps');
    const wipe = await w.join('Dee Deletes');
    await w.say(stay, room, 'kept words');
    const gone = await w.say(wipe, room, 'deleted words');
    await stay.ask('react', { id: gone.id, emoji: '👍', on: true });
    expect(await refusal(stay.ask('leave', { password: 'wrong', messages: 'keep' }))).toBe('invalid');
    await stay.ask('leave', { password: 'a long password', messages: 'keep' });
    await wipe.ask('leave', { password: 'a long password', messages: 'delete' });
    const bodies = (await w.db.select().from(message)).map((m) => m.body);
    expect(bodies).toContain('kept words');
    expect(bodies).not.toContain('deleted words');
    for (const p of [stay, wipe]) {
      expect(await refusal(p.ask('boot'))).toBe('signed-out');
      expect(await w.db.select().from(user).where(eq(user.id, p.id))).toEqual([]);
      const [row] = await w.db.select().from(member).where(eq(member.id, p.id));
      expect(row!.name).toBe('Someone who left');
    }
    expect(await refusal(w.owner.ask('leave', { password: 'a long password', messages: 'keep' }))).toBe('forbidden');
  });
});
