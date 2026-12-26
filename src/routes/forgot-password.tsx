import { createFileRoute, Link, useHydrated } from '@tanstack/react-router';
import { useState } from 'react';
import { Doorstep } from '~/components/porch/app';
import { fields, Labeled } from '~/components/porch/form';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { authClient } from '~/lib/auth-client';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/forgot-password')({
  head: () => seo({ title: 'Reset your password', noindex: true }),
  component: Forgot
});

function Forgot() {
  // Before the page is ready, a press would only reload it.
  const ready = useHydrated();
  const [step, setStep] = useState<'ask' | 'code' | 'done'>('ask');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (asked: Promise<{ error: { message?: string } | null }>, next: typeof step) => {
    setBusy(true);
    const result = await asked;
    setBusy(false);
    setError(result.error ? (result.error.message ?? 'That did not work. Try again.') : '');
    if (!result.error) setStep(next);
  };
  if (step === 'done')
    return (
      <Doorstep title='Your new password works' house='porch'>
        <p>Every other device was signed out.</p>
        <Button asChild size='lg'><Link to='/sign-in'>Sign in</Link></Button>
      </Doorstep>
    );
  return (
    <Doorstep title='Reset your password' house='porch'>
      {step === 'ask' ? (
        <form className='space-y-4' key='ask' method='post' onSubmit={(e) => {
          e.preventDefault();
          const to = fields(e.currentTarget, 'email').email;
          setEmail(to);
          void run(authClient.emailOtp.requestPasswordReset({ email: to }), 'code');
        }}>
          <p>We will send a 6-digit code to your address.</p>
          <Labeled label='Email'><Input type='email' required autoFocus autoComplete='email' name='email' defaultValue={email} /></Labeled>
          {error ? <p role='alert' className='text-destructive'>{error}</p> : null}
          <Button type='submit' size='lg' disabled={busy || !ready}>Send the code</Button>
        </form>
      ) : (
        <form className='space-y-4' key='code' method='post' onSubmit={(e) => {
          e.preventDefault();
          const { otp, password } = fields(e.currentTarget, 'otp', 'password');
          void run(authClient.emailOtp.resetPassword({ email, otp: otp.trim(), password }), 'done');
        }}>
          <p>If {email} has an account, a code is on its way. It works for 10 minutes.</p>
          <Labeled label='6-digit code'><Input required autoFocus inputMode='numeric' autoComplete='one-time-code' name='otp' /></Labeled>
          <Labeled label='New password' hint='At least 8 characters.'><Input type='password' required minLength={8} maxLength={128} autoComplete='new-password' name='password' /></Labeled>
          {error ? <p role='alert' className='text-destructive'>{error}</p> : null}
          <div className='flex gap-2'>
            <Button type='submit' size='lg' disabled={busy || !ready}>Save the password</Button>
            <Button type='button' size='lg' variant='ghost' onClick={() => { setStep('ask'); setError(''); }}>Send a new code</Button>
          </div>
        </form>
      )}
      <p className='text-[15px]'><Link to='/sign-in' className='text-link'>Back to signing in</Link></p>
    </Doorstep>
  );
}
