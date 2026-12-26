import { env, waitUntil } from 'cloudflare:workers';
import { db } from '~/db';
import { auth } from '~/lib/auth';
import { config, ownerEmail } from '~/porchlight.config';
import { PorchError } from '~/shared/types';
import { accountsFor, sessionTokenFrom } from './accounts';
import type { Ctx } from './context';

/** The context for a real request. */
export async function contextFor(request: Request): Promise<Ctx> {
  const url = new URL(request.url);
  return {
    db,
    config: { ...config, ownerEmail },
    storage: env.STORAGE,
    sendEmail: (input) => env.EMAIL.send(input),
    accounts: accountsFor(auth, db),
    secret: (await auth.$context).secret,
    origin: env.BETTER_AUTH_URL || url.origin,
    ip: request.headers.get('cf-connecting-ip') ?? 'local',
    sessionToken: await sessionTokenFrom(auth, request.headers.get('cookie')),
    now: Date.now,
    later: (work) =>
      waitUntil(work.catch((error) => console.error('[later]', error))),
    headers: new Headers({ 'cache-control': 'no-store' })
  };
}

const STATUS: Record<PorchError['code'], number> = {
  'signed-out': 401,
  paused: 403,
  removed: 403,
  forbidden: 403,
  'not-found': 404,
  invalid: 400,
  'slow-down': 429,
  full: 409,
  taken: 409,
  offline: 503,
  failed: 500
};

export function errorResponse(error: unknown): Response {
  if (error instanceof PorchError)
    return Response.json(
      { error: { code: error.code, message: error.message, until: error.until } },
      { status: STATUS[error.code], headers: { 'cache-control': 'no-store' } }
    );
  console.error('[porch]', error);
  return Response.json(
    { error: { code: 'failed', message: 'Something went wrong. Try again.' } },
    { status: 500, headers: { 'cache-control': 'no-store' } }
  );
}

/** Refuses requests that another site makes with this person's cookie. */
export function needSameSite(request: Request) {
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  const host = request.headers.get('host') ?? new URL(request.url).host;
  if (
    (origin && new URL(origin).host !== host) ||
    (site && site !== 'same-origin' && site !== 'none')
  )
    throw new PorchError('forbidden', 'Open the app to do this.');
}
