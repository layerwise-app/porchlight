import { and, eq } from 'drizzle-orm';
import { account } from '~/db/schema';
import type { Auth } from '~/lib/auth-options';
import { PorchError } from '~/shared/types';
import type { Accounts, Db } from './context';

export const accountsFor = (auth: Auth, db: Db): Accounts => ({
  async create({ name, email, password }) {
    try {
      const { headers, response } = await auth.api.signUpEmail({
        body: { name, email, password },
        returnHeaders: true
      });
      return { userId: response.user.id, cookies: headers.getSetCookie() };
    } catch (error) {
      const code = (error as { body?: { code?: string } }).body?.code ?? '';
      if (code.startsWith('USER_ALREADY_EXISTS'))
        throw new PorchError('taken', 'That address already has an account. Sign in instead.');
      if (code.startsWith('PASSWORD') || code === 'INVALID_EMAIL')
        throw new PorchError('invalid', (error as Error).message);
      throw error;
    }
  },
  async checkPassword(userId, password) {
    const [row] = await db
      .select({ hash: account.password })
      .from(account)
      .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')));
    if (!row?.hash) return false;
    const context = await auth.$context;
    return context.password.verify({ hash: row.hash, password });
  }
});

/** The session token, when its signature is right. No database read. */
export async function sessionTokenFrom(
  auth: Auth,
  cookies: string | null
): Promise<string | null> {
  const context = await auth.$context;
  const { name } = context.authCookies.sessionToken;
  const found = cookies
    ?.split(/;\s*/)
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
  if (!found) return null;
  const value = decodeURIComponent(found);
  const at = value.lastIndexOf('.');
  if (at < 1) return null;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(context.secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  try {
    const ok = await crypto.subtle.verify(
      'HMAC',
      key,
      Uint8Array.from(atob(value.slice(at + 1)), (c) => c.charCodeAt(0)),
      encoder.encode(value.slice(0, at))
    );
    return ok ? value.slice(0, at) : null;
  } catch {
    return null;
  }
}
