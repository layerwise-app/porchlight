import { ClientOnly, createFileRoute, Link, Outlet, redirect, useMatchRoute, useParams } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { ask, remote } from '~/client/backend';
import { App, Doorstep, Loading } from '~/components/porch/app';
import { ConfirmCode } from '~/components/porch/pages';
import { Button } from '~/components/ui/button';
import { authClient } from '~/lib/auth-client';
import { getAuthSession } from '~/lib/auth.functions';
import { config } from '~/porchlight.config';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/dashboard')({
  // Only a shortcut to the sign-in page. The server checks membership again on
  // every request, in src/server/guard.ts.
  beforeLoad: async ({ cause, location }) => {
    if (cause === 'stay') return;
    if (!(await getAuthSession())) throw redirect({ to: '/sign-in', search: { to: location.href } });
  },
  head: () => seo({ title: config.community.name, noindex: true }),
  component: Dashboard
});

function Dashboard() {
  const { room } = useParams({ strict: false });
  const home = Boolean(useMatchRoute()({ to: '/dashboard' }));
  return (
    <ClientOnly fallback={<Loading />}>
      <App make={() => remote} base='/dashboard' room={room} home={home} signedOut={<NotAMember />}><Outlet /></App>
    </ClientOnly>
  );
}

/** Signed in but not a member: the owner before the first visit, or signed out. */
function NotAMember() {
  const [who, setWho] = useState<{ email: string; ok: boolean } | null | undefined>();
  const [error, setError] = useState('');
  const claim = () =>
    ask('claimOwner', {}).then(() => window.location.assign('/dashboard'), (e: Error) => setError(e.message));
  useEffect(() => {
    void authClient.getSession().then(({ data }) => {
      const found = data ? { email: data.user.email, ok: data.user.emailVerified } : null;
      setWho(found);
      if (found?.ok) void claim();
    });
  }, []);
  if (who === undefined || (who?.ok && !error)) return <Loading />;
  if (who && !who.ok)
    return (
      <Doorstep title='Confirm that you are the owner'>
        <ConfirmCode email={who.email} done={() => void claim()} />
        {error ? <p role='alert' className='text-destructive'>{error}</p> : null}
      </Doorstep>
    );
  return (
    <Doorstep title={who ? 'You are not a member yet' : 'You are signed out'}>
      <p>{who ? 'This account has no place in the community. Ask a member for an invitation link.' : 'Sign in again to go on. Messages you did not send yet are kept in this browser.'}</p>
      <Button asChild><Link to='/sign-in'>Sign in</Link></Button>
    </Doorstep>
  );
}
