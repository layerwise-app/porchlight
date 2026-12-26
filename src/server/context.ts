
import { drizzle } from 'drizzle-orm/d1';
import { sql, type SQL, type Column } from 'drizzle-orm';
import type { PorchlightConfig } from '~/porchlight.config';
import type { SendEmailInput, SendEmailResult } from '~/lib/email';
import type { ProjectStorageRpc } from '~/lib/storage';

type AnyD1 = Parameters<typeof drizzle>[0];
export const openDb = (d1: AnyD1) => drizzle(d1);
export type Db = ReturnType<typeof openDb>;

/** What the rules need from the outside. Tests pass their own. */
export type Ctx = {
  db: Db;
  config: PorchlightConfig & { ownerEmail: string };
  storage: Pick<ProjectStorageRpc, 'put' | 'get' | 'delete'>;
  sendEmail(input: SendEmailInput): Promise<SendEmailResult>;
  /** Accounts, kept behind an interface so rules do not depend on the library. */
  accounts: Accounts;
  secret: string;
  origin: string;
  /** Used only to make a keyed hash for limits. Never stored. */
  ip: string;
  /** The session token from the cookie, already checked for its signature. */
  sessionToken: string | null;
  now(): number;
  /** When the session row was last read, if a cursor stood in for it. */
  checkedAt?: number;
  /** Runs work after the answer is sent. */
  later(work: Promise<unknown>): void;
  /** Headers to add to the answer, such as the sign-in cookie. */
  headers: Headers;
};

export type Accounts = {
  create(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<{ userId: string; cookies: string[] }>;
  checkPassword(userId: string, password: string): Promise<boolean>;
};



const encoder = new TextEncoder();
const keys = new Map<string, Promise<CryptoKey>>();

const hmacKey = (secret: string) => {
  const id = `hmac:${secret}`;
  let key = keys.get(id);
  if (!key) {
    key = crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    keys.set(id, key);
  }
  return key;
};

export const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

export const fromBase64url = (text: string) =>
  Uint8Array.from(
    atob(text.replaceAll('-', '+').replaceAll('_', '/')),
    (c) => c.charCodeAt(0)
  );

export async function sign(ctx: Pick<Ctx, 'secret'>, text: string) {
  const mac = await crypto.subtle.sign(
    'HMAC',
    await hmacKey(ctx.secret),
    encoder.encode(text)
  );
  return base64url(new Uint8Array(mac));
}

export async function sha256(text: string) {
  return base64url(
    new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
  );
}

/**
 * A cursor is encrypted. Its number counts every change in the community, so a
 * readable one would tell an outsider how busy private rooms are.
 */
export type Cursor = {
  seq: number;
  at: number;
  /** The person's own version, for reads and saves on other devices. */
  self: number;
  /** Who it was given to, for which session, and when that was last checked. */
  id: string;
  session: string;
  checked: number;
};

const boxKey = (secret: string) => {
  const id = `box:${secret}`;
  let key = keys.get(id);
  if (!key) {
    key = crypto.subtle
      .digest('SHA-256', encoder.encode(`cursor:${secret}`))
      .then((raw) =>
        crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [
          'encrypt',
          'decrypt'
        ])
      );
    keys.set(id, key);
  }
  return key;
};

export async function sealCursor(ctx: Ctx, c: Cursor): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const box = encoder.encode(JSON.stringify(c));
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      await boxKey(ctx.secret),
      box
    )
  );
  const out = new Uint8Array(12 + sealed.length);
  out.set(iv);
  out.set(sealed, 12);
  return base64url(out);
}

export async function openCursor(ctx: Ctx, text: string): Promise<Cursor | null> {
  try {
    const raw = fromBase64url(text);
    const box = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: raw.slice(0, 12) },
      await boxKey(ctx.secret),
      raw.slice(12)
    );
    return JSON.parse(new TextDecoder().decode(box)) as Cursor;
  } catch {
    return null;
  }
}

/** `column in (list)` with 1 bound value, because D1 allows 100 per query. */
export const inList = (column: Column | SQL, list: Iterable<string>) =>
  sql`${column} in (select value from json_each(${JSON.stringify([...list])}))`;
