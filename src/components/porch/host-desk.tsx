import { useEffect, useState, type ReactNode } from 'react';
import { usePorch, useState$ } from '~/client/react';
import { Photos } from '~/components/room/photos';
import { Words } from '~/components/room/words';
import { roomName } from '~/components/street/life';
import { useRooms } from '~/components/street/street';
import { Button } from '~/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '~/components/ui/dialog';
import { Input } from '~/components/ui/input';
import { count, date, when } from '~/shared/time';
import type { HostRecord, Invitation, Message, PersonAdmin, ReportView } from '~/shared/types';
import { Choice, Labeled } from './form';
import { Page } from './pages';
import { RoomLink } from './places';
import { RoomForm } from './room-form';

export const TABS = ['reports', 'invitations', 'people', 'rooms', 'record'] as const;
export type Tab = (typeof TABS)[number];
const NAMES: Record<Tab, string> = { reports: 'Reports', invitations: 'Invitations', people: 'People', rooms: 'Rooms', record: 'Record' };

export function HostDesk({ tab, onTab }: { tab: Tab; onTab(tab: Tab): void }) {
  const role = useState$((s) => s.me.role);
  const open = useState$((s) => s.reports);
  if (role === 'member')
    return <Page title='Host desk'><p className='mt-4 text-muted-foreground'>Only hosts can open this page.</p></Page>;
  return (
    <Page title='Host desk'>
      <div role='tablist' aria-label='Host desk' className='mt-5 -ml-2 flex border-b sm:-ml-2.5 sm:gap-1 border-border pb-2'>
        {TABS.map((t) => (
          <button key={t} id={`tab-${t}`} type='button' role='tab' aria-selected={t === tab} aria-controls='desk' tabIndex={t === tab ? 0 : -1} onClick={() => onTab(t)}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? TABS.length - 1 : 0;
          if (!step) return;
          const next = TABS[(TABS.indexOf(tab) + step) % TABS.length]!;
          onTab(next);
          document.getElementById(`tab-${next}`)?.focus();
        }}
            className='min-h-10 rounded px-2 text-muted max-sm:text-[15px] sm:px-2.5-foreground hover:bg-muted aria-selected:font-semibold aria-selected:text-foreground aria-selected:underline aria-selected:decoration-brick aria-selected:decoration-2 aria-selected:underline-offset-8'>
            {NAMES[t]}{t === 'reports' && open ? ` (${open})` : ''}
          </button>
        ))}
      </div>
      <div id='desk' role='tabpanel' aria-labelledby={`tab-${tab}`} className='pt-6'>
        {tab === 'reports' ? <Reports /> : tab === 'invitations' ? <Invitations /> : tab === 'people' ? <People /> : tab === 'rooms' ? <Rooms /> : <Record />}
      </div>
    </Page>
  );
}

/** Loads a list, and shows the same waiting and failing states everywhere. */
function useList<T>(ask: () => Promise<T[]>, again: unknown = 0) {
  const [list, setList] = useState<T[] | null>(null);
  const [error, setError] = useState('');
  const load = () => ask().then((l) => { setList(l); setError(''); }, (e: Error) => setError(e.message));
  useEffect(() => void load(), [again]);
  const state: ReactNode = error ? (
    <div role='alert' className='space-y-3'><p>{error}</p><Button onClick={() => void load()}>Try again</Button></div>
  ) : list ? null : <p className='text-muted-foreground'>Loading</p>;
  return { list, state, load };
}

function Reports() {
  const porch = usePorch();
  const open = useState$((s) => s.reports);
  const { list, state, load } = useList<ReportView>(() => porch.backend.ask('reports', {}), open);
  const [error, setError] = useState('');
  if (!list) return state;
  if (!list.length)
    return <p className='text-muted-foreground'>Nobody has reported anything. When someone does, you see the message here with the lines around it.</p>;
  const decide = (id: string, removeMessage: boolean) =>
    porch.backend.ask('closeReport', { id, removeMessage }).then(() => { porch.askNow(); void load(); }, (e: Error) => setError(e.message));
  return (
    <ul className='space-y-10'>
      {error ? <li role='alert' className='text-destructive'>{error}</li> : null}
      {list.map((r) => {
        const lines = [...r.around, r.message].sort((a, b) => a.seq - b.seq);
        return (
          <li key={r.id} className={r.status === 'closed' ? 'opacity-70' : ''}>
            <h2 className='text-xl'>{r.reason}{r.roomName ? ` in ${r.roomName}` : ', from a private conversation'}</h2>
            <p className='text-[15px] text-muted-foreground'>
              Reported by {porch.nameOf(r.reporter) ?? 'someone who left'}, {when(r.createdAt, porch.backend.now())}
              {r.status === 'closed' ? '. Closed.' : ''}
            </p>
            {r.note ? <p className='mt-2'>“{r.note}”</p> : null}
            <ul className='stacked mt-3 space-y-1.5 rounded border border-border bg-card p-4'>
              {lines.map((m) => <ReportLine key={m.id} m={m} on={m.id === r.message.id} />)}
            </ul>
            {r.status === 'open' ? (
              <div className='mt-3 flex flex-wrap items-center gap-2'>
                <Button size='sm' variant='destructive' disabled={Boolean(r.message.removed)} onClick={() => void decide(r.id, true)}>Remove the message</Button>
                <Button size='sm' variant='outline' onClick={() => void decide(r.id, false)}>It is fine, close this</Button>
                <PauseButtons id={r.message.author} name={porch.nameOf(r.message.author) ?? ''} onError={setError} />
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function ReportLine({ m, on }: { m: Message; on: boolean }) {
  const porch = usePorch();
  return (
    <li className={on ? '-mx-2 rounded-sm border-l-2 border-brick bg-muted px-2 py-1' : 'text-muted-foreground'}>
      <span className='name mr-2'>{porch.nameOf(m.author) ?? 'Someone who left'}</span>
      {m.body ? <div className='words !text-base'><Words body={m.body} /></div> : m.removed ? <em>removed</em> : null}
      <Photos photos={m.photos} />
    </li>
  );
}

function PauseButtons({ id, name, onError }: { id: string; name: string; onError(text: string): void }) {
  const porch = usePorch();
  const [done, setDone] = useState('');
  if (done) return <p role='status' className='text-[15px]'>{done}</p>;
  return (
    <Choice
      label={`Pause ${name}`}
      value=''
      options={[['', 'Pause the person'], ['hour', 'For 1 hour'], ['day', 'For 1 day'], ['week', 'For 1 week']]}
      onChange={(v) => {
        if (v) porch.backend.ask('pause', { id, for: v as 'hour' }).then(() => setDone(`${name} is paused.`), (e: Error) => onError(e.message));
      }}
    />
  );
}

function Invitations() {
  const porch = usePorch();
  const { list, state, load } = useList<Invitation>(() => porch.backend.ask('invitations', {}));
  const [label, setLabel] = useState('');
  const [days, setDays] = useState('7');
  const [uses, setUses] = useState('10');
  const [link, setLink] = useState('');
  const [said, setSaid] = useState('');
  const now = porch.backend.now();
  return (
    <>
      <form
        className='grid gap-3 sm:grid-cols-[1fr_8rem_8rem_auto] sm:items-end'
        onSubmit={(e) => {
          e.preventDefault();
          porch.backend.ask('invite', { label, days: Number(days), uses: Number(uses) }).then(
            (r) => { setLink(r.link); setSaid(''); setLabel(''); void load(); },
            (x: Error) => setSaid(x.message)
          );
        }}
      >
        <Labeled label='Who is it for?'><Input placeholder='New neighbors' maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} /></Labeled>
        <Labeled label='Works for'><Choice value={days} onChange={setDays} options={[['1', '1 day'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days']]} /></Labeled>
        <Labeled label='People'><Input type='number' required min={1} max={300} value={uses} onChange={(e) => setUses(e.target.value)} /></Labeled>
        <Button type='submit' className='h-10'>Make a link</Button>
      </form>
      {link ? (
        <div className='mt-4 rounded border border-brick bg-card p-4' role='status'>
          <p>Copy this link now. It is shown only once.</p>
          <div className='mt-2 flex gap-2'>
            <Input readOnly value={link} aria-label='Invitation link' onFocus={(e) => e.target.select()} />
            <Button type='button' onClick={() => void navigator.clipboard.writeText(link).then(() => setSaid('Copied.'))}>Copy</Button>
          </div>
        </div>
      ) : null}
      {said ? <p role='status' className='mt-2'>{said}</p> : null}
      <h2 className='mt-10 mb-1 text-xl'>Links you gave out</h2>
      {list ? list.length ? (
        <ul>
          {list.map((i) => {
            const over = i.revoked ? 'Ended' : i.expiresAt < now ? 'Too old' : i.uses >= i.maxUses ? 'Used up' : '';
            return (
              <li key={i.id} className='flex min-h-14 items-center gap-4 border-b border-border py-2'>
                <div className='min-w-0 flex-1'>
                  <p className='name truncate'>{i.label || 'No label'}</p>
                  <p className='text-[15px] text-muted-foreground'>
                    {i.uses} of {count(i.maxUses, 'person', 'people')} joined, {over ? over.toLowerCase() : `works until ${date(i.expiresAt)}`}, by {porch.nameOf(i.by) ?? 'someone'}
                  </p>
                </div>
                {over ? null : <Button size='sm' variant='outline' onClick={() => porch.backend.ask('revoke', { id: i.id }).then(() => load(), (e: Error) => setSaid(e.message))}>End it</Button>}
              </li>
            );
          })}
        </ul>
      ) : <p className='text-muted-foreground'>None yet. Make a link and send it to a neighbor.</p> : state}
    </>
  );
}

function People() {
  const porch = usePorch();
  const me = useState$((s) => s.me);
  const { list, state, load } = useList<PersonAdmin>(() => porch.backend.ask('roster', {}));
  const [find, setFind] = useState('');
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState<PersonAdmin | null>(null);
  if (!list) return state;
  const act = (asked: Promise<unknown>) => asked.then(() => { setError(''); porch.askNow(); void load(); }, (e: Error) => setError(e.message));
  const now = porch.backend.now();
  const shown = list.filter((p) => p.name.toLowerCase().includes(find.toLowerCase()));
  return (
    <>
      <Input aria-label='Find a person' placeholder={`Find 1 of ${count(list.length, 'person', 'people')}`} value={find} onChange={(e) => setFind(e.target.value)} />
      {error ? <p role='alert' className='mt-3 text-destructive'>{error}</p> : null}
      <ul className='mt-3'>
        {shown.map((p) => {
          const may = p.id !== me.id && p.role !== 'owner' && (p.role === 'member' || me.role === 'owner');
          const options: [string, string][] = p.removed
            ? [['', 'Change'], ['back', 'Let back in']]
            : [
                ['', 'Change'],
                ...(p.pausedUntil ? [['end', 'End the pause'] as [string, string]] : [['hour', 'Pause for 1 hour'], ['day', 'Pause for 1 day'], ['week', 'Pause for 1 week']] as [string, string][]),
                ...(me.role === 'owner' ? [[p.role === 'host' ? 'member' : 'host', p.role === 'host' ? 'End host role' : 'Make a host'] as [string, string]] : []),
                ['remove', 'Remove from the community']
              ];
          return (
            <li key={p.id} className='flex min-h-14 items-center gap-4 border-b border-border py-2'>
              <div className='min-w-0 flex-1'>
                <p className='name truncate'>{p.name}</p>
                <p className='text-[15px] text-muted-foreground'>
                  {[p.role === 'member' ? '' : p.role === 'owner' ? 'Owner' : 'Host', p.removed ? 'Removed' : p.pausedUntil ? `Paused until ${when(p.pausedUntil, now)}` : '', `joined ${date(p.joinedAt)}`].filter(Boolean).join(', ')}
                </p>
              </div>
              {may ? (
                <div className='w-32 shrink-0'>
                  <Choice label={`Change ${p.name}`} value='' options={options} onChange={(v) => {
                    if (v === 'remove') setLeaving(p);
                    else if (v === 'back') void act(porch.backend.ask('removePerson', { id: p.id, undo: true }));
                    else if (v === 'host' || v === 'member') void act(porch.backend.ask('setRole', { id: p.id, role: v }));
                    else if (v) void act(porch.backend.ask('pause', { id: p.id, for: v as 'hour' }));
                  }} />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {shown.length ? null : <p className='mt-4 text-muted-foreground'>Nobody by that name.</p>}
      <Dialog open={Boolean(leaving)} onOpenChange={() => setLeaving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className='text-2xl'>Remove {leaving?.name}?</DialogTitle>
            <DialogDescription>They are signed out on their next request and cannot come back unless a host lets them in. Their messages stay.</DialogDescription>
          </DialogHeader>
          <div className='flex justify-end gap-2'>
            <Button variant='outline' onClick={() => setLeaving(null)}>Never mind</Button>
            <Button variant='destructive' onClick={() => { void act(porch.backend.ask('removePerson', { id: leaving!.id })); setLeaving(null); }}>Remove</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Rooms() {
  const { houses } = useRooms();
  const porch = usePorch();
  const [making, setMaking] = useState(false);
  return (
    <>
      <Button onClick={() => setMaking(true)}>Open a new room</Button>
      <ul className='mt-4'>
        {houses.map((r) => (
          <li key={r.id} className='border-b border-border py-2.5'>
            <RoomLink room={r.slug} className='name text-link'>{roomName(r, porch.get())}</RoomLink>
            <p className='text-[15px] text-muted-foreground'>{[r.kind === 'private' ? `Private, ${count(r.people?.length ?? 0, 'person', 'people')}` : '', r.about].filter(Boolean).join('. ')}</p>
          </li>
        ))}
      </ul>
      <p className='mt-4 text-[15px] text-muted-foreground'>To rename a room, choose its people, or close it, open it and press Room. Private rooms you are not in are not listed.</p>
      <Dialog open={making} onOpenChange={setMaking}>
        <DialogContent className='max-h-[90dvh] overflow-y-auto'><RoomForm done={() => setMaking(false)} /></DialogContent>
      </Dialog>
    </>
  );
}

function Record() {
  const porch = usePorch();
  const { list, state } = useList<HostRecord>(() => porch.backend.ask('records', {}));
  if (!list) return state;
  return (
    <>
      <p className='text-muted-foreground'>What hosts did, newest first. Every host can read it, and nobody can change it.</p>
      <ul className='mt-4'>
        {list.map((r) => (
          <li key={r.id} className='border-b border-border py-2.5'>
            <span className='name'>{r.host}</span> {r.action} {r.target ? <span className='name'>{r.target}</span> : null} {r.detail}
            <span className='block text-[15px] text-muted-foreground'>{when(r.at, porch.backend.now())}</span>
          </li>
        ))}
      </ul>
      {list.length ? null : <p className='mt-4'>Nothing yet.</p>}
    </>
  );
}
