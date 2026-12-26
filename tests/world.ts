import { drizzle } from 'drizzle-orm/d1';
import { migrate } from 'drizzle-orm/d1/migrator';
import { eq } from 'drizzle-orm';
import { member, user } from '~/db/schema';
import { createAuth } from '~/lib/auth-options';
import type { SendEmailInput } from '~/lib/email';
import { config as shipped, type PorchlightConfig } from '~/porchlight.config';
import { accountsFor, sessionTokenFrom } from '~/server/accounts';
import {
  run,
  type ActionName,
  type Input,
  type Output
} from '~/server/actions';
import { openDb, type Ctx } from '~/server/context';
import { PorchError } from '~/shared/types';
import { memoryD1 } from './d1';

export type Actor = {
  id: string;
  name: string;
  token: string;
  ask<K extends ActionName>(name: K, input?: Input<K>): Promise<Output<K>>;
};

export async function world(change: (c: PorchlightConfig) => void = () => {}) {
  const { d1, meter, dispose } = await memoryD1();
  await migrate(drizzle(d1), { migrationsFolder: 'drizzle' });
  const db = openDb(d1);
  const config = structuredClone(shipped);
  config.ownerEmail = 'owner@example.test';
  change(config);

  const emails: SendEmailInput[] = [];
  const codes: { email: string; otp: string; type: string }[] = [];
  const files = new Map<string, Uint8Array>();
  const work: Promise<unknown>[] = [];
  const clock = { offset: 0 };
  const auth = createAuth({
    db,
    baseURL: 'https://porch.example.test',
    secret: 'a-secret-only-for-tests-0123456789',
    // Real hashing is slow on purpose. These tests are not about it.
    password: {
      hash: async (password) => `plain:${password}`,
      verify: async ({ hash, password }) => hash === `plain:${password}`
    },
    async sendCode(input) {
      codes.push(input);
    }
  });
  const storage = {
    async put(key: string, body: ArrayBuffer) {
      files.set(key, new Uint8Array(body));
    },
    async get(key: string) {
      const found = files.get(key);
      return found ? { body: found } : null;
    },
    async delete(keys: string | string[]) {
      for (const k of [keys].flat()) files.delete(k);
    }
  } as unknown as Ctx['storage'];

  const ctx = (token: string | null = null, ip = '10.0.0.1'): Ctx => ({
    db,
    config,
    storage,
    async sendEmail(input) {
      emails.push(input);
      return { data: { id: String(emails.length) }, error: null };
    },
    accounts: accountsFor(auth, db),
    secret: 'a-secret-only-for-tests-0123456789',
    origin: 'https://porch.example.test',
    ip,
    sessionToken: token,
    now: () => Date.now() + clock.offset,
    later: (p) => void work.push(p),
    headers: new Headers()
  });

  const actor = (id: string, name: string, token: string): Actor => ({
    id,
    name,
    token,
    ask: (action, input) => run(ctx(token), action, input ?? {})
  });

  async function signUp(name: string, token: string, email: string, ip: string) {
    const c = ctx(null, ip);
    await run(c, 'join', { token, name, email, password: 'a long password' });
    const cookie = c.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
    const session = (await sessionTokenFrom(auth, cookie))!;
    const [row] = await db.select().from(user).where(eq(user.email, email));
    return actor(row!.id, name, session);
  }

  const owner = await signUp('Olive Owner', '', 'owner@example.test', '10.9.9.9');
  await db.update(user).set({ emailVerified: true }).where(eq(user.id, owner.id));
  await run(ctx(owner.token), 'claimOwner', {});

  let n = 0;
  return {
    db,
    ctx,
    config,
    meter,
    emails,
    codes,
    files,
    owner,
    auth,
    /** Moves time forward for everything but D1's own functions. */
    pass: (ms: number) => void (clock.offset += ms),
    settle: () => Promise.all(work.splice(0)),
    async invite(uses = 300, days = 7) {
      const made = await owner.ask('invite', { label: 'Test', uses, days });
      return { token: made.link.split('/').at(-1)!, id: made.invitation.id };
    },
    async join(name: string, token?: string) {
      const mine = ++n;
      const link = token ?? (await this.invite(1)).token;
      return signUp(name, link, `p${mine}@example.test`, `10.1.0.${mine}`);
    },
    async host(name: string) {
      const p = await this.join(name);
      await owner.ask('setRole', { id: p.id, role: 'host' });
      return p;
    },
    room: async (slug = 'front-porch') =>
      (await owner.ask('boot')).rooms.find((r) => r.slug === slug)!.id,
    say: (who: Actor, room: string, body: string, more: Partial<Input<'send'>> = {}) =>
      who.ask('send', { id: crypto.randomUUID(), room, body, ...more }),
    confirm: (p: Actor) =>
      db.update(user).set({ emailVerified: true }).where(eq(user.id, p.id)),
    setMember: (id: string, set: Partial<typeof member.$inferInsert>) =>
      db.update(member).set(set).where(eq(member.id, id)),
    dispose
  };
}

export type World = Awaited<ReturnType<typeof world>>;

/** The code of the refusal, or 'allowed'. */
export const refusal = (work: Promise<unknown>) =>
  work.then(
    () => 'allowed',
    (error: unknown) => {
      if (error instanceof PorchError) return error.code;
      throw error;
    }
  );
