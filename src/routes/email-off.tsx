import { createFileRoute, Link, useHydrated } from '@tanstack/react-router';
import { useState } from 'react';
import { ask } from '~/client/backend';
import { Doorstep } from '~/components/porch/app';
import { Button } from '~/components/ui/button';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/email-off')({
  validateSearch: (s: Record<string, unknown>) => ({ t: String(s.t ?? '') }),
  head: () => seo({ title: 'Turn off emails', noindex: true }),
  component: EmailOff
});

/** Asks for 1 press, because mail scanners open links by themselves. */
function EmailOff() {
  // Before the page is ready, a press would only reload it.
  const ready = useHydrated();
  const { t } = Route.useSearch();
  const [state, setState] = useState<'ask' | 'done' | string>('ask');
  return (
    <Doorstep title={state === 'done' ? 'No more of those emails' : 'Turn off these emails?'} house='hall'>
      {state === 'done' ? (
        <p>You can turn them on again under your name and settings.</p>
      ) : (
        <>
          <p>You will not get an email any more when someone names you while you are away. The letter still waits in the mailbox on the street.</p>
          {state === 'ask' ? null : <p role='alert' className='text-destructive'>{state}</p>}
          <Button size='lg' disabled={!ready} onClick={() => ask('emailOff', { token: t }).then(() => setState('done'), (e: Error) => setState(e.message))}>Turn them off</Button>
        </>
      )}
      <p className='text-[15px]'><Link to='/dashboard' className='text-link'>Go to the street</Link></p>
    </Doorstep>
  );
}
