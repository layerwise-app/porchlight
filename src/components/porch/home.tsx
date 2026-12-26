import { useEffect, useState } from 'react';
import { usePorch, useState$ } from '~/client/react';
import { RoomList } from '~/components/street/street';
import { roomName } from '~/components/street/life';
import { Button } from '~/components/ui/button';
import { count, when } from '~/shared/time';
import type { Digest } from '~/shared/types';
import { Found } from './found';
import { Pane, PersonName } from './person';

/** The first screen: what mattered in every room, and who is around. */
export function Home() {
  const porch = usePorch();
  const now = useState$((s) => s.now);
  const [digest, setDigest] = useState<Digest | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    porch.backend.ask('digest', {}).then(setDigest, () => setFailed(true));
  };
  useEffect(() => {
    porch.goTo(null);
    load();
    // Loads once for each visit to this page.
  }, [porch]);
  const names = digest?.items.filter((i) => i.why.includes('names you')).length ?? 0;
  return (
    <div className='play w-full pt-8 sm:pt-11'>
      <div className='grid gap-x-11 gap-y-12 min-[1160px]:grid-cols-[minmax(0,1fr)_304px]'>
        <section aria-labelledby='since'>
          <div className='play-column'>
            <h1 id='since' className='text-3xl sm:text-4xl'>
              {digest?.items.length ? `Since ${when(digest.since, now)}` : digest ? 'You are all caught up' : 'What you missed'}
            </h1>
            {failed ? (
              <div role='alert' className='mt-4 space-y-3'>
                <p>This did not load. The rooms are still open.</p>
                <Button onClick={load}>Try again</Button>
              </div>
            ) : digest?.items.length ? (
              <>
                <p className='mt-3 text-muted-foreground'>
                  {count(digest.items.length, 'message')} that mattered{names ? `, ${names} naming you` : ''}. Picked by counting, not by AI:
                  the most replies and reactions, everything that names you, and the photos.
                </p>
                <ul className='mt-6 space-y-5'>
                  {digest.items.map(({ m, why }) => <Found key={m.id} m={m} why={why} answer />)}
                </ul>
                {digest.rest > 0 ? (
                  <p className='rule mt-8'>and {digest.rest.toLocaleString('en-US')} more, in their rooms</p>
                ) : null}
              </>
            ) : digest ? (
              <p className='mt-3 text-muted-foreground'>
                Nothing new names you, and nothing new gathered many replies. Pick a house with a light on.
              </p>
            ) : (
              <div className='mt-6 space-y-7' aria-hidden>
                {[92, 64, 78].map((w) => <div key={w} className='h-12 rounded-sm bg-muted' style={{ width: `${w}%` }} />)}
              </div>
            )}
          </div>
        </section>
        <Around />
        <section aria-labelledby='rooms' className='min-[1160px]:col-span-2'>
          <h2 id='rooms' className='mb-2 text-2xl'>Every room</h2>
          <RoomList />
        </section>
      </div>
    </div>
  );
}

function Around() {
  const people = useState$((s) => s.people);
  const rooms = useState$((s) => s.rooms);
  const me = useState$((s) => s.me);
  const porch = usePorch();
  const here = Object.values(people)
    .filter((p) => p.here)
    .sort((a, b) => Number(b.id === me.id) - Number(a.id === me.id) || a.name.localeCompare(b.name));
  const [all, setAll] = useState(false);
  const shown = all ? here : here.slice(0, 12);
  return (
    <section aria-labelledby='around' className='min-[720px]:max-[1159px]:ml-[calc(var(--name)+var(--gutter))]'>
      <h2 id='around' className='text-2xl'>{here.length > 1 ? `${here.length} people around` : 'Only you are around'}</h2>
      {here.length > 1 ? null : <p className='mt-2 text-muted-foreground'>Leave a message. People see it when they come by.</p>}
      <ul className='mt-3 min-[480px]:max-[1159px]:columns-2'>
        {shown.map((p) => {
          const r = p.room ? rooms[p.room] : undefined;
          return (
            <li key={p.id} className='flex min-h-8 items-center gap-2.5'>
              <Pane lit />
              <PersonName id={p.id} className='shrink-0 text-base' />
              {p.id === me.id ? <span className='text-sm text-muted-foreground'>you</span> : null}
              {r && r.kind !== 'direct' ? <span className='truncate text-sm text-muted-foreground'>{roomName(r, porch.get())}</span> : null}
            </li>
          );
        })}
      </ul>
      {here.length > shown.length ? (
        <button type='button' className='text-link mt-2 min-h-9 text-[15px]' onClick={() => setAll(true)}>and {here.length - shown.length} more</button>
      ) : null}
    </section>
  );
}
