import { useTheme } from 'next-themes';
import { useEffect, useState, type ReactNode } from 'react';
import { keep, recall } from '~/client/keep';
import { useState$ } from '~/client/react';
import { RoomList, Street } from '~/components/street/street';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger
} from '~/components/ui/dropdown-menu';
import { authClient } from '~/lib/auth-client';
import { config } from '~/porchlight.config';
import { sampleName } from '~/demo/sample';
import { Link } from '@tanstack/react-router';
import { FenceMenu } from './fence';
import { PageLink, usePlaces } from './places';
import { Switcher } from './switcher';
import { Pane } from './person';

const bar = 'inline-flex min-h-9 whitespace-nowrap items-center gap-2 rounded px-2.5 text-[15px] hover:bg-foreground/10 aria-expanded:bg-foreground/10 data-[state=open]:bg-foreground/10';

/** The top of every signed-in page: the street, or the same rooms as a list. */
export function Shell({ room, tall, children }: { room?: string; tall?: boolean; children: ReactNode }) {
  const [list, setList] = useState(() => recall<boolean>('list') ?? false);
  const { base } = usePlaces();
  const sample = base === '/demo';
  const change = () => {
    keep('list', !list);
    setList(!list);
  };
  useTitleCount();

  const top = (
    <header className={`relative z-10 mx-auto flex w-full max-w-[1400px] items-center justify-between gap-3 px-4 sm:px-6 ${room ? 'max-md:hidden' : ''} ${tall ? 'pt-4' : 'pt-2'}`}>
      <PageLink className={`name shrink-0 leading-none ${tall ? 'text-2xl sm:text-3xl' : 'text-xl'}`}>
        {sample ? sampleName : config.community.name}
      </PageLink>
      <div className='flex items-center gap-0.5 sm:gap-1.5'>
        <button type='button' onClick={change} className={`${bar} max-sm:hidden`}>
          {list ? 'Show the street' : 'Show as a list'}
        </button>
        <Switcher className={`${bar} max-sm:hidden`} />
        <PageLink page='search' className={bar}>Search</PageLink>
        <FenceMenu className={bar} />
        <YouMenu className={bar} />
      </div>
    </header>
  );

  return (
    <div className={room ? 'flex h-(--screen) flex-col overflow-hidden' : 'flex min-h-dvh flex-col'}>
      <a href='#main' className='sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-card focus:p-3'>
        Skip to the conversation
      </a>
      {sample ? <SampleNote room={Boolean(room)} /> : <ConfirmNote />}
      <div className={`shrink-0 ${room ? 'max-md:hidden' : ''}`}>
        {list ? (
          <div className='bg-[linear-gradient(var(--sky-top),var(--background))] pb-4'>
            {top}
            <div className='mx-auto mt-3 max-w-[1400px] px-4 sm:px-6'><RoomList current={room} /></div>
          </div>
        ) : (
          <Street current={room} compact={!tall}>{top}</Street>
        )}
      </div>
      <main id='main' tabIndex={-1} className={`flex min-h-0 flex-1 flex-col outline-none ${room ? '' : 'pb-16'}`}>
        {children}
      </main>
    </div>
  );
}

const SampleNote = ({ room }: { room: boolean }) => (
  <p className={`shrink-0 bg-[var(--ground)] px-4 py-1.5 text-center text-sm ${room ? 'max-md:hidden' : ''}`}>
    {sampleName} is made up. Some neighbors answer from written scripts, and nothing you do here is saved.{' '}
    <Link to='/' className='text-link whitespace-nowrap'>About Porchlight</Link>
  </p>
);

function ConfirmNote() {
  const confirmed = useState$((s) => s.me.emailConfirmed);
  const ready = useState$((s) => s.status === 'ready');
  if (confirmed || !ready) return null;
  return (
    <p className='shrink-0 bg-[var(--ground)] px-4 py-1.5 text-center text-sm'>
      We sent a 6-digit code to your address.{' '}
      <PageLink page='you' className='text-link'>Confirm it</PageLink>
    </p>
  );
}

function YouMenu({ className }: { className: string }) {
  const { theme, setTheme } = useTheme();
  const me = useState$((s) => s.me);
  const reports = useState$((s) => s.reports);
  const { base, toPage } = usePlaces();
  const host = me.role !== 'member' && base === '/dashboard';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={`${className} max-w-36`}>
        <Pane lit />
        <span className='name truncate text-base max-sm:sr-only'>{me.name.split(' ')[0] || 'You'}</span>
        {host && reports ? <span className='rounded-sm bg-brick px-1.5 text-sm text-background' aria-label={`${reports} open reports`}>{reports}</span> : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end' className='w-56 text-[15px]'>
        <DropdownMenuItem onSelect={() => void toPage('you')}>Your name and settings</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void toPage('saved')}>Saved for later</DropdownMenuItem>
        {host ? (
          <DropdownMenuItem asChild>
            <Link to='/dashboard/hosts'>Host desk{reports ? ` (${reports} open)` : ''}</Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className='text-muted-foreground'>Light</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
          <DropdownMenuRadioItem value='light'>Day</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value='dark'>Evening</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value='system'>Same as this device</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {base === '/dashboard' ? (
          <DropdownMenuItem
            onSelect={async () => {
              await authClient.signOut();
              window.location.assign('/sign-in');
            }}
          >
            Sign out
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem asChild>
          <a href='https://layerwise.app' target='_blank' rel='noopener'>Powered by Layerwise</a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The browser tab says how much is waiting for you. */
function useTitleCount() {
  const mine = useState$((s) =>
    Object.values(s.rooms).reduce((n, r) => n + (r.notify === 'all' ? r.unread : r.notify === 'mentions' ? r.named : 0), 0)
  );
  useEffect(() => {
    const bare = document.title.replace(/^\(\d+\) /, '');
    document.title = mine ? `(${mine}) ${bare}` : bare;
  });
}
