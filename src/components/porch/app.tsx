import { Link } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';
import type { Backend } from '~/client/backend';
import { Porch } from '~/client/porch';
import { PorchContext, useState$, usePorch } from '~/client/react';
import { House, HouseInk } from '~/components/street/house';
import { useRooms } from '~/components/street/street';
import { Button } from '~/components/ui/button';
import { when } from '~/shared/time';
import { BaseContext, usePlaces, type Base } from './places';
import { Shell } from './shell';

/** The whole signed-in app, over the server or over the sample. */
export function App({ make, base, room, home, signedOut, children }: {
  make(): Backend; base: Base; room?: string; home: boolean; signedOut?: ReactNode; children: ReactNode;
}) {
  const [porch] = useState(() => new Porch(make()));
  useEffect(() => {
    void porch.start();
    return () => porch.stop();
  }, [porch]);
  useScreenHeight();
  return (
    <PorchContext value={porch}>
      <BaseContext value={base}>
        <Gate signedOut={signedOut}>
          <Shell room={room} tall={home}>{children}</Shell>
          <NextRoomKeys room={room} />
        </Gate>
      </BaseContext>
    </PorchContext>
  );
}

/**
 * On a phone the keyboard covers the page instead of making it smaller. This
 * keeps --screen at the height that can be seen, so the message field stays
 * above the keyboard.
 */
function useScreenHeight() {
  useEffect(() => {
    const seen = window.visualViewport;
    if (!seen) return;
    const fit = () => {
      if (seen.scale > 1.01) return;
      document.documentElement.style.setProperty('--screen', `${Math.round(seen.height)}px`);
      if (document.querySelector('[data-composer]') && window.scrollY) window.scrollTo(0, 0);
    };
    fit();
    seen.addEventListener('resize', fit);
    seen.addEventListener('scroll', fit);
    return () => {
      seen.removeEventListener('resize', fit);
      seen.removeEventListener('scroll', fit);
      document.documentElement.style.removeProperty('--screen');
    };
  }, []);
}

/** Alt with the up and down arrows walks along the street. */
function NextRoomKeys({ room }: { room?: string }) {
  const { houses } = useRooms();
  const { toRoom } = usePlaces();
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key) || !houses.length) return;
      e.preventDefault();
      const at = houses.findIndex((r) => r.slug === room);
      const next = e.key === 'ArrowDown' ? at + 1 : at < 0 ? houses.length - 1 : at - 1 + houses.length;
      void toRoom(houses[next % houses.length]!.slug);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  return null;
}

function Gate({ signedOut, children }: { signedOut?: ReactNode; children: ReactNode }) {
  const porch = usePorch();
  const status = useState$((s) => s.status);
  const until = useState$((s) => s.until);
  const now = useState$((s) => s.now) || Date.now();
  if (status === 'ready') return children;
  if (status === 'loading') return <Loading />;
  if (status === 'paused')
    return (
      <Doorstep title='You are paused for now'>
        <p>A host paused you until {until ? when(until, now) : 'later'}. Until then you cannot read or write here. Nothing was deleted.</p>
        <Button onClick={porch.retry}>Check again</Button>
      </Doorstep>
    );
  if (status === 'removed')
    return (
      <Doorstep title='You are no longer a member'>
        <p>A host removed you from this community. If you think that is a mistake, ask the person who invited you.</p>
        <Button asChild><Link to='/'>Go to the front page</Link></Button>
      </Doorstep>
    );
  if (status === 'signed-out')
    return signedOut ?? (
      <Doorstep title='You are signed out'>
        <p>Sign in again to go on. Messages you did not send yet are kept in this browser.</p>
        <Button asChild><Link to='/sign-in'>Sign in</Link></Button>
      </Doorstep>
    );
  return (
    <Doorstep title='The street did not load'>
      <p>Check your connection. Nothing you wrote is lost.</p>
      <Button onClick={porch.retry}>Try again</Button>
    </Doorstep>
  );
}

export const Loading = () => (
  <div className='flex min-h-dvh flex-col' role='status' aria-label='Opening the street'>
    <div className='street h-[300px]' aria-hidden>
      <HouseInk />
      <div className='street-row absolute inset-x-0 bottom-0 max-md:hidden'>
        {(['porch', 'workshop', 'greenhouse', 'hall', 'garage', 'bungalow', 'bakery', 'tower', 'cottage'] as const).map((h) => (
          <div key={h} className='lot'><House house={h} lit={0} glow={0} dark mail={false} /><span className='lot-label' /></div>
        ))}
      </div>
    </div>
    <p className='p-8 text-center text-muted-foreground'>Opening the street</p>
  </div>
);

/** A page with 1 house and 1 thing to do. Used for signing in and for stops. */
export function Doorstep({ title, children, house = 'cottage', wide }: {
  title: string; children: ReactNode; house?: Parameters<typeof House>[0]['house']; wide?: ReactNode;
}) {
  return (
    <div className='flex min-h-dvh flex-col'>
      <div className='street shrink-0' style={{ '--walk': '22px' } as object}>
        <HouseInk />
        <div className={`mx-auto flex items-end px-5 pt-6 ${wide ? 'max-w-5xl' : 'max-w-md'}`}>
          <div className='w-32 sm:w-36'><House house={house} lit={2} glow={0.55} dark={false} mail={false} /></div>
        </div>
        <div className='-mt-[3px] h-(--walk) bg-(--ground)' />
      </div>
      <main className={`mx-auto w-full flex-1 px-5 py-8 sm:py-10 ${wide ? 'grid max-w-5xl gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]' : 'max-w-md'}`}>
        <div>
          <h1 className='text-4xl'>{title}</h1>
          <div className='mt-4 space-y-5 text-[17px]'>{children}</div>
        </div>
        {wide}
      </main>
    </div>
  );
}
