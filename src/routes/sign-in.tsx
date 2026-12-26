import { createFileRoute, Link, useRouter, useHydrated } from '@tanstack/react-router';
import { useState } from 'react';
import { Doorstep } from '~/components/porch/app';
import { fields, Labeled } from '~/components/porch/form';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { authClient } from '~/lib/auth-client';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/sign-in')({
  // Only addresses inside the app are followed after signing in.
  validateSearch: (s: Record<string, unknown>): { to?: string } =>
    typeof s.to === 'string' && /^\/dashboard(?:[/?]|$)/.test(s.to) ? { to: s.to } : {},
  head: () => seo({ title: 'Sign in', noindex: true }),
  component: SignIn
});

function SignIn() {
  // Before the page is ready, a press would only reload it.
  const ready = useHydrated();
  const { to } = Route.useSearch();
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Doorstep title='Welcome back' house='porch'>
      <form
        method='post'
        className='space-y-4'
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const { email, password } = fields(e.currentTarget, 'email', 'password');
          const { error: failed } = await authClient.signIn.email({ email, password });
          setBusy(false);
          if (failed) return setError(failed.status === 401 ? 'That address and password do not match.' : (failed.message ?? 'Signing in did not work. Try again.'));
          router.history.push(to ?? '/dashboard');
        }}
      >
        <Labeled label='Email'><Input type='email' required autoFocus autoComplete='email' name='email' /></Labeled>
        <Labeled label='Password'><Input type='password' required autoComplete='current-password' name='password' /></Labeled>
        {error ? <p role='alert' className='text-destructive'>{error}</p> : null}
        <Button type='submit' size='lg' disabled={busy || !ready}>{busy ? 'Opening the door' : 'Sign in'}</Button>
      </form>
      <p className='text-[15px] text-muted-foreground'>
        <Link to='/forgot-password' className='text-link text-foreground'>Forgot your password?</Link>
        <br />New here? You need an invitation link from a member.
      </p>
    </Doorstep>
  );
}
