import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import type { Room } from '~/shared/types';
import { Porch } from '~/client/porch';
import { PorchContext } from '~/client/react';
import { Pane } from '~/components/porch/person';
import { BaseContext } from '~/components/porch/places';
import { PoweredBy } from '~/components/porch/powered-by';
import { Street } from '~/components/street/street';
import { Button } from '~/components/ui/button';
import { sampleName, samplePlace, sampleRooms } from '~/demo/sample';
import { site, siteUrl } from '~/lib/site';
import { config } from '~/porchlight.config';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/')({
  head: () =>
    seo({
      title: `${site.name}, chat rooms where you can see who is around`,
      description: site.description,
      path: '/',
      jsonLd: { '@context': 'https://schema.org', '@type': 'WebSite', name: site.name, url: siteUrl('/') }
    }),
  component: Landing
});

/** The street before anyone is awake. The lamps go on when the sample loads. */
const asleep = () =>
  new Porch(null as never, {
    status: 'ready',
    rooms: Object.fromEntries(
      sampleRooms.map((r, position): [string, Room] => [
        r.slug,
        {
          ...r, id: r.slug, position, kind: 'open', lastSeq: 0, lastAt: 0, hour: [],
          readSeq: 0, readAt: 0, unread: 0, named: 0, notify: 'mentions'
        }
      ])
    ),
    now: 1
  });

function useStreet() {
  const [porch, setPorch] = useState(asleep);
  useEffect(() => {
    let live: Porch | undefined;
    let gone = false;
    void import('~/demo/backend').then(async ({ createSample }) => {
      if (gone) return;
      live = new Porch(createSample());
      await live.start();
      if (!gone) setPorch(live);
    });
    return () => {
      gone = true;
      live?.stop();
    };
  }, []);
  return porch;
}

function Landing() {
  const porch = useStreet();
  return (
    <div className='flex min-h-dvh flex-col'>
      <PorchContext value={porch}>
        <BaseContext value='/demo'>
          <Street>
            <div className='mx-auto w-full max-w-[1400px] px-5 sm:px-8'>
              <header className='flex items-center justify-between py-4'>
                <p className='name text-2xl'>{site.name}</p>
                <Link to='/sign-in' className='min-h-10 content-center rounded px-3 hover:bg-foreground/10'>Sign in</Link>
              </header>
              <div className='pt-6 pb-8 sm:pt-[min(6vh,56px)] sm:pb-14'>
                <h1 className='text-[clamp(3.1rem,8.6vw,8rem)] leading-[0.95] tracking-[-0.025em]'>
                  See who has a light on
                </h1>
                <p className='mt-6 max-w-[36rem] text-lg sm:text-xl'>
                  Chat rooms for a club, a class, or a neighborhood of up to {config.limits.people} people. Every room is a house, and its windows show who is in.
                </p>
                <Button asChild size='lg' className='mt-7'><Link to='/demo'>Walk down {sampleName}</Link></Button>
              </div>
            </div>
          </Street>
        </BaseContext>
      </PorchContext>
      <main>
        <p className='bg-(--ground) px-5 pb-6 text-center text-[15px] sm:-mt-px'>
          This is {sampleName}, {samplePlace}. Knock on any door.
        </p>
        <Play />
      </main>
      <footer className='mt-auto border-t border-border'>
        <div className='mx-auto flex w-full max-w-[1400px] flex-wrap items-center justify-between gap-x-8 gap-y-5 px-5 py-7 sm:px-8'>
          <p className='text-[15px] text-muted-foreground'>1 copy is 1 community, and it belongs to the people in it.</p>
          <PoweredBy />
        </div>
      </footer>
    </div>
  );
}

const LINES: { who: string; says: string; note?: { who: string; says: string }; lit?: boolean }[] = [
  {
    who: 'The window',
    lit: true,
    says: 'I light up when someone is in the room. The more talk there was this hour, the warmer I glow. If nothing happened today, I stay dark, and you can walk past.'
  },
  {
    who: 'The mailbox',
    says: 'I hold a letter when something is for you. You choose what counts, room by room: your name, every message, or nothing.',
    note: { who: 'The list', says: 'I say all of this in plain words, if you would rather read than look at houses.' }
  },
  {
    who: 'The porch chair',
    says: 'Gone for a day? I keep the messages with the most replies and reactions, everything that names you, and the photos. The rest folds into “and 46 more” until you open it. It is counting, not AI.'
  },
  {
    who: 'The margin',
    says: 'Say it beside the message it answers, and the room goes on without tripping over you.',
    note: { who: 'Side talk', says: 'Like this. On a phone I fold up under the message.' }
  },
  {
    who: 'The door',
    says: 'A link from a friend opens me. Pick a name and you are talking. A private room behind me stays private: nobody outside can tell that it is there, hosts included.'
  }
];

/** What it does, told the way a conversation looks in the app. */
function Play() {
  return (
    <section aria-labelledby='cast' className='play w-full py-14 sm:py-20'>
      <div className='play-column'>
        <h2 id='cast' className='text-3xl sm:text-4xl'>The street, in its own words</h2>
        <div className='mt-7 space-y-6'>
          {LINES.map((l) => (
            <div key={l.who} className='line' data-first>
              <div className='line-who min-[720px]:!top-[5px]'><span className='name'>{l.who}</span>{l.lit ? <span className='ml-2 inline-block align-middle min-[720px]:hidden'><Pane lit /></span> : null}</div>
              {l.note ? (
                <div className='notes'>
                  <p className='name'>{l.note.who}</p>
                  <p className='words'>{l.note.says}</p>
                </div>
              ) : null}
              <p className='words !text-lg sm:!text-xl sm:!leading-normal'>{l.says}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
