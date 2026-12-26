import { createFileRoute } from '@tanstack/react-router';
import { auth } from '~/lib/auth';
import { sha256 } from '~/server/context';
import { take } from '~/server/guard';
import { contextFor, errorResponse } from '~/server/live';
import { MINUTE } from '~/shared/time';
import { PorchError } from '~/shared/types';

/**
 * The parts of Better Auth this app uses. Everything else is closed, so an
 * account can only be made with an invitation, in src/server/people.ts.
 */
const OPEN = new Set([
  'GET /get-session',
  'POST /sign-in/email',
  'POST /sign-out',
  'POST /email-otp/send-verification-otp',
  'POST /email-otp/verify-email',
  'POST /email-otp/request-password-reset',
  'POST /email-otp/reset-password'
]);

async function handle(request: Request) {
  try {
    const path = new URL(request.url).pathname.replace(/^\/api\/auth/, '');
    if (!OPEN.has(`${request.method} ${path}`))
      return new Response('Not found', { status: 404 });
    if (request.method === 'POST' && path !== '/sign-out') {
      const body = (await request.clone().json().catch(() => null)) as {
        email?: unknown;
        type?: unknown;
      } | null;
      if (path.endsWith('send-verification-otp') && body?.type !== 'email-verification')
        return new Response('Not found', { status: 404 });
      const ctx = await contextFor(request);
      const limit = ctx.config.limits.signInsPerQuarterHour;
      const email = typeof body?.email === 'string' ? body.email.toLowerCase() : '';
      const allowed =
        (await take(ctx, `auth:${ctx.ip}`, limit * 2, 15 * MINUTE)) &&
        (await take(ctx, `auth:${await sha256(email)}`, limit, 15 * MINUTE));
      if (!allowed)
        throw new PorchError('slow-down', 'Too many tries. Wait 15 minutes and try again.');
    }
    return auth.handler(request);
  } catch (error) {
    if (error instanceof PorchError)
      return Response.json({ message: error.message, code: error.code }, { status: 429 });
    return errorResponse(error);
  }
}

export const Route = createFileRoute('/api/auth/$')({
  server: {
    handlers: {
      GET: ({ request }) => handle(request),
      POST: ({ request }) => handle(request)
    }
  }
});
