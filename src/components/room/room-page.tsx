import { useEffect, useState } from 'react';
import { usePorch, useState$ } from '~/client/react';
import { Found } from '~/components/porch/found';
import { FenceMenu } from '~/components/porch/fence';
import { Pane, PersonName } from '~/components/porch/person';
import { PageLink, usePlaces } from '~/components/porch/places';
import { RoomForm, RoomPeople } from '~/components/porch/room-form';
import { roomName } from '~/components/street/life';
import { Button } from '~/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle
} from '~/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger
} from '~/components/ui/dropdown-menu';
import { count } from '~/shared/time';
import type { Message, Notify, Room } from '~/shared/types';
import { Composer } from './composer';
import { Log } from './log';

export function RoomPage({ slug, m, answer }: { slug: string; m?: string; answer?: boolean }) {
  const porch = usePorch();
  const room = useState$((s) => Object.values(s.rooms).find((r) => r.slug === slug));
  const id = room?.id;
  const [entered, setEntered] = useState('');
  const [slow, setSlow] = useState(false);
  const problem = useState$((s) => (id ? s.problem[id] : ''));
  const open = useState$((s) => Boolean(id && s.open[id]));
  const visit = `${id}:${m ?? ''}`;

  useEffect(() => {
    if (!id) return;
    let gone = false;
    setSlow(false);
    const timer = setTimeout(() => setSlow(true), 300);
    porch.goTo(id);
    void porch.enter(id, m).then(() => { if (!gone) setEntered(visit); });
    return () => { gone = true; clearTimeout(timer); };
  }, [porch, id, m]);
  useEffect(() => () => porch.goTo(null), [porch]);

  if (!room)
    return (
      <div className='play w-full pt-12'>
        <div className='play-column'>
          <h1 className='text-3xl'>That room is not here</h1>
          <p className='mt-3 mb-5 text-muted-foreground'>It was closed, or it is not open to you.</p>
          <Button asChild><PageLink>Back to the street</PageLink></Button>
        </div>
      </div>
    );
  return (
    <>
      <Header key={visit} room={room} />
      {problem ? (
        <div className='play w-full flex-1 pt-10'>
          <div role='alert' className='play-column space-y-4'>
            <p>{problem}</p>
            <div className='flex gap-2'>
              <Button onClick={() => void porch.enter(room.id, m).then(() => setEntered(visit))}>Try again</Button>
              {m ? <Button variant='outline' onClick={() => void porch.enter(room.id).then(() => setEntered(visit))}>Open the room</Button> : null}
            </div>
          </div>
        </div>
      ) : open && entered === visit ? (
        <Log key={room.id} room={room.id} answer={answer ? m : undefined} />
      ) : (
        <div className='play w-full flex-1 pt-10' role='status' aria-label='Opening the room'>
          {slow ? (
            <div className='play-column space-y-6' aria-hidden>
              {[88, 55, 72, 40].map((w) => <div key={w} className='h-6 rounded-sm bg-muted' style={{ width: `${w}%` }} />)}
            </div>
          ) : null}
        </div>
      )}
      <Composer key={`c-${room.id}`} room={room.id} focus={!m && !answer && !window.matchMedia('(pointer: coarse)').matches} />
    </>
  );
}

const listed = (list: (string | undefined)[]) =>
  list.length > 2 ? `${list.slice(0, -1).join(', ')}, and ${list.at(-1)}` : list.join(' and ');

const NOTIFY: [Notify, string][] = [['mentions', 'When someone names me'], ['all', 'For every message'], ['nothing', 'Never']];

function Header({ room }: { room: Room }) {
  const porch = usePorch();
  const name = useState$((s) => roomName(room, s));
  const me = useState$((s) => s.me);
  // You come first. The street counts the same people.
  const here = useState$((s) => Object.values(s.people).filter((p) => p.here && p.room === room.id).sort((a, b) => Number(b.id === s.me.id) - Number(a.id === s.me.id)).map((p) => p.id));
  const { toPage } = usePlaces();
  const [show, setShow] = useState<'pinned' | 'people' | 'edit' | 'inside' | 'close' | null>(null);
  const [error, setError] = useState('');
  const host = me.role !== 'member' && room.kind !== 'direct' && !porch.backend.sample;
  const others = here.filter((id) => id !== me.id);
  const firsts = others.map((id) => porch.nameOf(id)?.split(' ')[0] ?? 'Someone');
  // 2 people with the same first name are shown with their whole names.
  const first = others.slice(0, 3).map((id, i) => (firsts.indexOf(firsts[i]!) === firsts.lastIndexOf(firsts[i]!) ? firsts[i] : porch.nameOf(id)));
  const who = others.length
    ? `${here.length} here: ${listed(['you', ...first, ...(others.length > 3 ? [`${others.length - 3} more`] : [])])}`
    : 'Only you are here';
  const direct = room.kind === 'direct';
  return (
    <header className='z-10 shrink-0 border-b border-border bg-background'>
      <div className='play flex w-full items-center gap-x-1 py-2 max-[719px]:!px-2 md:gap-x-4 md:py-2.5'>
        <PageLink className='min-h-10 content-center rounded px-1.5 text-[15px] text-brick md:hidden'>Street</PageLink>
        <div className='min-w-0 flex-1 min-[720px]:pl-[calc(var(--name)+var(--gutter))]'>
          <h1 className='truncate text-xl leading-tight sm:text-2xl'>{name}</h1>
          <button type='button' onClick={() => setShow('people')} className='flex max-w-full items-center gap-2 text-left text-sm text-muted-foreground hover:text-foreground md:text-[15px]'>
            <Pane lit />
            <span className='truncate'>{room.kind === 'private' ? 'Private. ' : direct ? `Only ${(room.people?.length ?? 2) > 2 ? 'this group' : 'you 2'} can read this. ` : ''}{who}</span>
          </button>
        </div>
        <div className='md:hidden'><FenceMenu className='inline-flex min-h-10 items-center gap-1.5 rounded px-2 text-[15px] hover:bg-muted' /></div>
        <DropdownMenu>
          <DropdownMenuTrigger className='min-h-10 shrink-0 rounded px-2.5 text-[15px] hover:bg-muted data-[state=open]:bg-muted'>Room</DropdownMenuTrigger>
          <DropdownMenuContent align='end' className='w-64 text-[15px]'>
            {room.about ? <p className='px-2 py-2 text-muted-foreground'>{room.about}</p> : null}
            <DropdownMenuItem onSelect={() => setShow('pinned')}>Pinned messages</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setShow('people')}>Who is here</DropdownMenuItem>
            <DropdownMenuItem className='md:hidden' onSelect={() => void toPage('search')}>Search</DropdownMenuItem>
            <DropdownMenuItem className='md:hidden' onSelect={() => void toPage('you')}>Your name and settings</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className='font-normal text-muted-foreground'>Put a letter in the mailbox</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={room.notify} onValueChange={(v) => void porch.setNotify(room.id, v as Notify)}>
              {NOTIFY.map(([v, text]) => <DropdownMenuRadioItem key={v} value={v}>{text}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
            {host ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setShow('edit')}>Change the name or house</DropdownMenuItem>
                {room.kind === 'private' ? <DropdownMenuItem onSelect={() => setShow('inside')}>Choose who is in it</DropdownMenuItem> : null}
                <DropdownMenuItem variant='destructive' onSelect={() => setShow('close')}>Close this room</DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <Dialog open={show !== null} onOpenChange={() => { setShow(null); setError(''); }}>
        <DialogContent className='max-h-[88dvh] overflow-y-auto'>
          {show === 'pinned' ? <Pinned room={room} name={name} /> : null}
          {show === 'people' ? <WhoIsHere room={room} name={name} here={here} /> : null}
          {show === 'edit' ? <RoomForm room={room} done={() => setShow(null)} /> : null}
          {show === 'inside' ? <RoomPeople room={room} done={() => setShow(null)} /> : null}
          {show === 'close' ? (
            <>
              <DialogHeader>
                <DialogTitle className='text-2xl'>Close {name}?</DialogTitle>
                <DialogDescription>The house leaves the street, and nobody can read the room any more.</DialogDescription>
              </DialogHeader>
              {error ? <p role='alert' className='text-destructive'>{error}</p> : null}
              <div className='flex justify-end gap-2'>
                <Button variant='outline' onClick={() => setShow(null)}>Keep it open</Button>
                <Button variant='destructive' onClick={() => porch.backend.ask('closeRoom', { id: room.id }).then(() => { setShow(null); porch.askNow(); void toPage(); }, (e: Error) => setError(e.message))}>Close the room</Button>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </header>
  );
}

function Pinned({ room, name }: { room: Room; name: string }) {
  const porch = usePorch();
  const [list, setList] = useState<Message[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    porch.backend.ask('pinned', { room: room.id }).then(setList, () => setFailed(true));
  }, [porch, room.id]);
  return (
    <>
      <DialogHeader>
        <DialogTitle className='text-2xl'>Pinned in {name}</DialogTitle>
        <DialogDescription>{room.kind === 'open' ? 'Hosts choose what is pinned here.' : 'Anyone in it can pin a message.'}</DialogDescription>
      </DialogHeader>
      {failed ? <p role='alert'>The pinned messages did not load.</p> : list && !list.length ? <p>Nothing is pinned yet.</p> : (
        <ul className='stacked space-y-4'>{list?.map((m) => <Found key={m.id} m={m} />)}</ul>
      )}
    </>
  );
}

function WhoIsHere({ room, name, here }: { room: Room; name: string; here: string[] }) {
  const porch = usePorch();
  const me = porch.get().me.id;
  const inside = room.people?.filter((id) => !here.includes(id)) ?? [];
  return (
    <>
      <DialogHeader>
        <DialogTitle className='text-2xl'>{count(here.length, 'person', 'people')} in {name}</DialogTitle>
        <DialogDescription>{room.about || 'Only the people in it can read it.'}</DialogDescription>
      </DialogHeader>
      <ul>
        {[...here, ...inside].map((id) => (
          <li key={id} className='flex min-h-9 items-center gap-3'><Pane lit={here.includes(id)} /><PersonName id={id} />{id === me ? <span className='text-sm text-muted-foreground'>you</span> : null}</li>
        ))}
      </ul>
    </>
  );
}
