import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { actions, type ActionName } from '~/server/actions';
import { sessionTokenFrom } from '~/server/accounts';
import { refusal, world, type Actor, type World } from './world';

let w: World;
let host: Actor;
let ann: Actor;
beforeAll(async () => {
  w = await world();
  host = await w.host('Hal Host');
  ann = await w.join('Ann Member');
});
afterAll(() => w.dispose());

const names = Object.keys(actions) as ActionName[];

describe('roles', () => {
  it('stops members at every host and owner action', async () => {
    const guarded = names.filter((n) => ['host', 'owner'].includes(actions[n].access));
    expect(guarded.length).toBeGreaterThan(12);
    for (const name of guarded)
      expect([name, await refusal(ann.ask(name, {} as never))]).toEqual([name, 'forbidden']);
  });

  it('stops hosts at every owner action', async () => {
    for (const name of names.filter((n) => actions[n].access === 'owner'))
      expect([name, await refusal(host.ask(name, {} as never))]).toEqual([name, 'forbidden']);
  });

  it('asks everyone to sign in for every action that needs it', async () => {
    const { run } = await import('~/server/actions');
    const open = names.filter((n) => actions[n].access === 'anyone');
    expect(open.sort()).toEqual(['claimOwner', 'emailOff', 'join', 'peek']);
    for (const name of names.filter((n) => !open.includes(n)))
      for (const token of [null, 'made-up'])
        expect([name, await refusal(run(w.ctx(token), name, {}))]).toEqual([name, 'signed-out']);
  });

  it('protects the owner and other hosts from hosts', async () => {
    const other = await w.host('Hana Host');
    for (const id of [w.owner.id, other.id, host.id]) {
      expect(await refusal(host.ask('pause', { id, for: 'hour' }))).toBe('forbidden');
      expect(await refusal(host.ask('removePerson', { id }))).toBe('forbidden');
    }
    expect(await refusal(w.owner.ask('pause', { id: other.id, for: 'hour' }))).toBe('allowed');
  });

  it('gives the owner place only to a confirmed owner address', async () => {
    const { run } = await import('~/server/actions');
    expect(await refusal(ann.ask('claimOwner'))).toBe('forbidden');
    // The owner changes in the config, and someone joins with that address
    // before its real owner does. Without the code, nothing is given.
    w.config.ownerEmail = 'next@example.test';
    const c = w.ctx(null, '10.5.5.5');
    const answer = await run(c, 'join', { token: '', name: 'Not Really', email: 'next@example.test', password: 'long enough' });
    expect(answer.confirmFirst).toBe(true);
    const cookie = c.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
    const token = await sessionTokenFrom(w.auth, cookie);
    expect(await refusal(run(w.ctx(token), 'claimOwner', {}))).toBe('forbidden');
    expect(await refusal(run(w.ctx(token), 'boot', {}))).toBe('signed-out');
  });
});

describe('a new owner', () => {
  it('takes over by opening the app, and the old owner stays as a host', async () => {
    const other = await world();
    const next = await other.join('Nell Next');
    const { email } = (await next.ask('boot')).me;
    other.config.ownerEmail = email;
    expect((await next.ask('boot')).me.role).toBe('member');
    await other.confirm(next);
    expect((await next.ask('boot')).me.role).toBe('owner');
    expect((await other.owner.ask('boot')).me.role).toBe('host');
    expect(await refusal(other.owner.ask('setRole', { id: next.id, role: 'member' }))).toBe('forbidden');
    await other.dispose();
  });
});

describe('paused and removed people', () => {
  it('are stopped on their next request, everywhere', async () => {
    const pat = await w.join('Pat Paused');
    const room = await w.room();
    const { cursor } = await pat.ask('boot');
    await w.say(pat, room, 'before');
    await host.ask('pause', { id: pat.id, for: 'hour' });
    for (const name of names.filter((n) => actions[n].access !== 'anyone'))
      expect([name, await refusal(pat.ask(name, {} as never))]).toEqual([name, 'paused']);
    const error = await pat.ask('sync', { cursor, room }).catch((e: { until: number }) => e);
    expect((error as { until: number }).until).toBeGreaterThan(Date.now() + 3_500_000);
    w.pass(61 * 60_000);
    expect(await refusal(w.say(pat, room, 'back'))).toBe('allowed');
    await host.ask('pause', { id: pat.id, for: 'week' });
    expect(await refusal(pat.ask('boot'))).toBe('paused');
    await host.ask('pause', { id: pat.id, for: 'end' });
    expect(await refusal(pat.ask('boot'))).toBe('allowed');

    await host.ask('removePerson', { id: pat.id });
    for (const name of names.filter((n) => actions[n].access !== 'anyone'))
      expect([name, await refusal(pat.ask(name, {} as never))]).toEqual([name, 'signed-out']);
  });

  it('write a line in the record for each thing a host does', async () => {
    const lines = (await host.ask('records')).map((r) => `${r.host} ${r.action} ${r.target ?? ''} ${r.detail}`.trim());
    expect(lines).toContain('Hal Host paused Pat Paused for 1 hour');
    expect(lines).toContain('Hal Host removed Pat Paused');
    expect(lines).toContain('Olive Owner made a host of Hal Host');
  });
});

describe('reports', () => {
  it('show the lines around a message, and let a host remove it', async () => {
    const room = await w.room();
    const bo = await w.join('Bo Rude');
    for (let i = 0; i < 6; i++) await w.say(ann, room, `line ${i}`);
    const bad = await w.say(bo, room, 'something unkind');
    await w.say(ann, room, 'after');
    await ann.ask('report', { id: bad.id, reason: 'Unkind', note: 'Not ok' });
    await ann.ask('report', { id: bad.id, reason: 'Unkind', note: 'twice' });
    const [report, ...rest] = await host.ask('reports');
    expect(rest).toEqual([]);
    expect(report!.around.map((m) => m.body)).toEqual(['line 2', 'line 3', 'line 4', 'line 5', 'after']);
    await host.ask('closeReport', { id: report!.id, removeMessage: true });
    const page = await ann.ask('open', { room, message: bad.id });
    expect(page.messages.find((m) => m.id === bad.id)).toMatchObject({ body: '', removed: 'host' });
    expect((await host.ask('reports'))[0]).toMatchObject({ status: 'closed', message: { body: '' } });
  });

  it('let a member mute someone only for themselves', async () => {
    const bo = await w.join('Bo Second');
    await ann.ask('mute', { id: bo.id, on: true });
    expect((await ann.ask('boot')).muted).toEqual([bo.id]);
    expect((await host.ask('boot')).muted).toEqual([]);
    expect(JSON.stringify(await bo.ask('boot'))).not.toContain('"muted":["');
  });
});
