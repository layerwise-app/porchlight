import { createServerFn } from '@tanstack/react-start';
import { getRequestHeaders } from '@tanstack/react-start/server';
import { auth } from '~/lib/auth';

/** Whether someone is signed in, for redirects. Each action checks again. */
export const getAuthSession = createServerFn({ method: 'GET' }).handler(
  async () => {
    const session = await auth.api.getSession({ headers: getRequestHeaders() });
    return session ? { signedIn: true as const } : null;
  }
);
