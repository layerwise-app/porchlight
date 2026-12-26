import { env } from 'cloudflare:workers';
import { db } from '~/db';
import { sendAuthEmail } from '~/lib/auth-email';
import { createAuth } from '~/lib/auth-options';
import { verifyImportedPassword } from '~/lib/imported-password';

export const auth = createAuth({
  db,
  baseURL: env.BETTER_AUTH_URL || undefined,
  secret: env.BETTER_AUTH_SECRET || undefined,
  password: { verify: verifyImportedPassword },
  async sendCode(input) {
    try {
      await sendAuthEmail(input);
    } catch (error) {
      // Joining still works when a code cannot be sent. It can be sent again
      // from the banner in the app, which shows this error.
      console.warn('[auth] code not sent', error);
      if (input.type !== 'email-verification') throw error;
    }
  }
});
