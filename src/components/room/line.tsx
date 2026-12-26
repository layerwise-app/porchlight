import { memo, useEffect, useRef, useState } from 'react';
import { usePorch, useState$ } from '~/client/react';
import type { Outgoing } from '~/client/porch';
import { PersonName } from '~/components/porch/person';
import { usePlaces } from '~/components/porch/places';
import { Button } from '~/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle
} from '~/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger
} from '~/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover';
import { Textarea } from '~/components/ui/textarea';
import { config } from '~/porchlight.config';
import { showNames } from '~/shared/text';
import { count, MINUTE, time, when } from '~/shared/time';
import type { Message } from '~/shared/types';
import { Field, type FieldHandle } from './field';
import { Photos } from './photos';
import { Poll } from './poll';
import { Words } from './words';

export const Time = ({ at }: { at: number }) => {
  const now = useState$((s) => s.now);
  return <time className='line-time' dateTime={new Date(at).toISOString()} title={when(at, now)}>{time(at)}</time>;
};

/** The part of a message that is the same in the talk and in the margin. */
export const Said = memo(function Said({ m, still }: { m: Message; still?: boolean }) {
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    const open = (e: Event) => { if ((e as CustomEvent).detail === m.id) setEditing(true); };
    window.addEventListener('porch:edit', open);
    return () => window.removeEventListener('porch:edit', open);
  }, [m.id]);
  if (m.removed)
    return (
      <p className='text-[15.5px] text-muted-foreground italic'>
        {m.removed === 'host' ? 'A host removed this message.' : 'This message was deleted.'}
      </p>
    );
  return (
    <>
      {editing ? <Edit m={m} done={() => setEditing(false)} /> : m.body ? (
        <div className='words'>
          <Words body={m.body} />
        </div>
      ) : null}
      {m.editedAt && !editing ? <EditedNote at={m.editedAt} /> : null}
      <Photos photos={m.photos} />
      {m.poll ? <Poll m={m} still={still} /> : null}
      <Reactions m={m} still={still} />
    </>
  );
});

const EditedNote = ({ at }: { at: number }) => {
  const now = useState$((s) => s.now);
  return <span className='text-sm text-muted-foreground' title={when(at, now)}>edited</span>;
};

function Edit({ m, done }: { m: Message; done(): void }) {
  const porch = usePorch();
  const [text, setText] = useState(() => showNames(m.body, porch.nameOf));
  const [error, setError] = useState('');
  const save = (body: string) =>
    body === m.body ? done() : porch.change('edit', { id: m.id, body }).then(done, (e: Error) => setError(e.message));
  return (
    <div className='my-1 rounded border border-input bg-card'>
      <Field value={text} onChange={setText} onSend={save} onEscape={done} room={m.room} label='Edit your message' autoFocus />
      <div className='flex items-center gap-2 px-2 pb-2'>
        <p className='flex-1 px-1 text-sm text-muted-foreground' role={error ? 'alert' : undefined}>
          {error || 'Enter saves. Esc stops.'}
        </p>
        <Button size='sm' variant='ghost' onClick={done}>Stop</Button>
      </div>
    </div>
  );
}

function Reactions({ m, still }: { m: Message; still?: boolean }) {
  const porch = usePorch();
  const me = useState$((s) => s.me.id);
  const all = Object.entries(m.reactions);
  if (!all.length) return null;
  return (
    <div className='mt-1 mb-1 flex flex-wrap gap-1.5'>
      {all.map(([emoji, who]) => {
        const mine = who.includes(me);
        const names = who.map((id) => porch.nameOf(id) ?? 'someone');
        const list = names.length > 8 ? `${names.slice(0, 8).join(', ')}, and ${names.length - 8} more` : names.join(', ');
        return (
          <button
            key={emoji}
            type='button'
            disabled={still}
            aria-pressed={mine}
            title={list}
            aria-label={`${emoji} ${who.length}, from ${list}`}
            onClick={() => void porch.change('react', { id: m.id, emoji, on: !mine }).catch(() => {})}
            className='inline-flex min-h-7 items-center gap-1.5 rounded-sm border border-border px-2 text-sm tabular-nums hover:border-foreground/50 aria-pressed:border-lamp aria-pressed:bg-lamp/20 max-sm:min-h-8'
          >
            <span className='text-[15px]'>{emoji}</span>{who.length}
          </button>
        );
      })}
    </div>
  );
}

const editable = (m: Message, me: string, now: number) =>
  m.author === me && !m.removed && now - m.at < config.limits.editMinutes * MINUTE;

export function Tools({ m, onReply }: { m: Message; onReply(): void }) {
  const porch = usePorch();
  const { linkTo, toRoom } = usePlaces();
  const [reacting, setReacting] = useState(false);
  const [asking, setAsking] = useState<'delete' | 'report' | null>(null);
  const [copied, setCopied] = useState(false);
  const me = useState$((s) => s.me);
  const saved = useState$((s) => s.saved.has(m.id));
  const muted = useState$((s) => s.muted.has(m.author));
  const room = useState$((s) => s.rooms[m.room]);
  if (m.removed || !room) return null;
  const mine = m.author === me.id;
  const mayPin = room.kind !== 'open' || me.role !== 'member';
  const copy = () => {
    void navigator.clipboard?.writeText(linkTo(room.slug, m.id));
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className='line-tools' role='group' aria-label='Message actions'>
      <button type='button' tabIndex={-1} onClick={onReply}>Reply</button>
      <Popover open={reacting} onOpenChange={setReacting}>
        <PopoverTrigger tabIndex={-1} data-tool='react'>React</PopoverTrigger>
        <PopoverContent align='end' className='flex w-auto gap-0.5 p-1'>
          {config.reactions.map((emoji) => (
            <button
              key={emoji}
              type='button'
              aria-label={`React with ${emoji}`}
              className='size-10 rounded-sm text-xl hover:bg-muted'
              onClick={() => {
                setReacting(false);
                void porch.change('react', { id: m.id, emoji, on: !m.reactions[emoji]?.includes(me.id) }).catch(() => {});
              }}
            >
              {emoji}
            </button>
          ))}
        </PopoverContent>
      </Popover>
      <DropdownMenu>
        <DropdownMenuTrigger tabIndex={-1} data-tool='more'>{copied ? 'Copied' : 'More'}</DropdownMenuTrigger>
        <DropdownMenuContent align='end' className='w-56 text-[15px]' onCloseAutoFocus={(e) => e.preventDefault()}>
          {editable(m, me.id, porch.backend.now()) ? (
            <DropdownMenuItem onSelect={() => window.dispatchEvent(new CustomEvent('porch:edit', { detail: m.id }))}>Edit</DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={() => void porch.setSaved(m.id, !saved)}>{saved ? 'Remove from saved' : 'Save for later'}</DropdownMenuItem>
          <DropdownMenuItem onSelect={copy}>Copy link</DropdownMenuItem>
          {m.replyTo ? null : <DropdownMenuItem onSelect={() => void porch.markUnread(m)}>Mark as unread from here</DropdownMenuItem>}
          {mayPin ? (
            <DropdownMenuItem onSelect={() => void porch.change('pin', { id: m.id, on: !m.pinned }).catch(() => {})}>{m.pinned ? 'Unpin' : 'Pin to the room'}</DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          {mine ? (
            <DropdownMenuItem variant='destructive' onSelect={() => setAsking('delete')}>Delete</DropdownMenuItem>
          ) : (
            <>
              <DropdownMenuItem onSelect={async () => toRoom((await porch.direct([m.author])).slug)}>Write to {porch.nameOf(m.author)?.split(' ')[0]}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void porch.setMuted(m.author, !muted)}>{muted ? 'Unmute' : 'Mute for me'}</DropdownMenuItem>
              <DropdownMenuItem variant='destructive' onSelect={() => setAsking('report')}>Report to the hosts</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteDialog m={m} open={asking === 'delete'} close={() => setAsking(null)} />
      <ReportDialog m={m} open={asking === 'report'} close={() => setAsking(null)} />
    </div>
  );
}

function DeleteDialog({ m, open, close }: { m: Message; open: boolean; close(): void }) {
  const porch = usePorch();
  const [error, setError] = useState('');
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className='text-2xl'>Delete this message?</DialogTitle>
          <DialogDescription>
            {m.photos.length ? 'Its photos go too. ' : ''}The room will see that a message was deleted, but not what it said.
          </DialogDescription>
        </DialogHeader>
        {error ? <p role='alert' className='text-destructive'>{error}</p> : null}
        <div className='flex justify-end gap-2'>
          <Button variant='outline' onClick={close}>Keep it</Button>
          <Button variant='destructive' onClick={() => porch.change('remove', { id: m.id }).then(close, (e: Error) => setError(e.message))}>Delete</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const REASONS = ['Unkind', 'Spam', 'Private information', 'Not safe', 'Something else'] as const;

function ReportDialog({ m, open, close }: { m: Message; open: boolean; close(): void }) {
  const porch = usePorch();
  const kind = useState$((s) => s.rooms[m.room]?.kind);
  const [reason, setReason] = useState<(typeof REASONS)[number]>('Unkind');
  const [note, setNote] = useState('');
  const [state, setState] = useState<'' | 'sent' | string>('');
  const shut = () => { close(); setState(''); setNote(''); };
  return (
    <Dialog open={open} onOpenChange={shut}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className='text-2xl'>{state === 'sent' ? 'Thank you' : 'Report this message'}</DialogTitle>
          <DialogDescription>
            {state === 'sent'
              ? porch.backend.sample
                ? 'In a real community, the hosts would see it now. This is the sample, so nobody will.'
                : 'The hosts will look at it. The person is not told who reported it.'
              : kind === 'open'
                ? 'The hosts will see it with the lines around it.'
                : 'The hosts will see this 1 message, and nothing else from this conversation.'}
          </DialogDescription>
        </DialogHeader>
        {state === 'sent' ? (
          <Button onClick={shut}>Back to the room</Button>
        ) : (
          <form className='space-y-4' onSubmit={(e) => {
            e.preventDefault();
            porch.backend.ask('report', { id: m.id, reason, note }).then(() => setState('sent'), (x: Error) => setState(x.message));
          }}>
            <fieldset>
              <legend className='mb-1 font-semibold'>What is wrong?</legend>
              {REASONS.map((r) => (
                <label key={r} className='flex min-h-9 items-center gap-3 text-base'>
                  <input type='radio' name='reason' className='size-4 accent-[var(--brick)]' checked={reason === r} onChange={() => setReason(r)} />{r}
                </label>
              ))}
            </fieldset>
            <label className='block space-y-1.5'>
              <span className='font-semibold'>Anything to add? You can leave this empty.</span>
              <Textarea value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
            </label>
            {state ? <p role='alert' className='text-destructive'>{state}</p> : null}
            <div className='flex justify-end gap-2'>
              <Button type='button' variant='outline' onClick={shut}>Never mind</Button>
              <Button type='submit'>Report</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Replies beside the message on a wide screen, and under it on a narrow one. */
export const Notes = memo(function Notes({ m, replies, line, replying, onDone, animate }: {
  m: Message; replies: Message[]; line: number; replying: boolean; onDone(): void; animate(id: string): boolean;
}) {
  const porch = usePorch();
  const [all, setAll] = useState(false);
  const [folded, setFolded] = useState(true);
  const [loading, setLoading] = useState(false);
  const outgoing = useState$((s) => s.outgoing.filter((o) => o.replyTo === m.id));
  const total = Math.max(m.replies, replies.length);
  if (!total && !replying && !outgoing.length) return null;
  const shown = all ? replies : replies.slice(-3);
  const hidden = total - shown.length;
  const last = replies.at(-1);
  const more = async () => {
    setLoading(true);
    await porch.thread(m.id).catch(() => {});
    setLoading(false);
    setAll(true);
  };
  const words = (m.body ? showNames(m.body, porch.nameOf) : (m.poll?.question ?? 'a photo')).slice(0, 60);
  return (
    <div className='notes' role='group' aria-label={`${count(total, 'reply', 'replies')} to ${porch.nameOf(m.author) ?? 'someone'}: ${words}`}>
      {total ? (
        <button
          type='button'
          aria-expanded={!folded}
          onClick={() => setFolded(!folded)}
          className='min-h-9 text-left text-[15px] text-brick min-[1160px]:hidden'
        >
          {folded
            ? `${count(total, 'reply', 'replies')}${last ? `, last from ${porch.nameOf(last.author) ?? 'someone'} at ${time(last.at)}` : ''}`
            : 'Fold the replies'}
        </button>
      ) : null}
      <div className={folded && !replying && !outgoing.length ? 'max-[1159px]:hidden' : ''}>
        {hidden > 0 ? (
          <button type='button' disabled={loading} onClick={() => void more()} className='mb-1.5 block min-h-7 text-sm text-brick hover:underline'>
            {loading ? 'Opening' : `${count(hidden, 'earlier reply', 'earlier replies')}`}
          </button>
        ) : all && total > 3 ? (
          <button type='button' onClick={() => setAll(false)} className='mb-1.5 block min-h-7 text-sm text-brick hover:underline'>Show the last 3</button>
        ) : null}
        {shown.map((r) => <Note key={r.id} r={r} fresh={r.seq > line} animate={animate(r.id)} />)}
        {outgoing.map((o) => <Leaving key={o.id} o={o} note />)}
        {replying ? <ReplyField m={m} onDone={onDone} /> : null}
      </div>
    </div>
  );
});

function Note({ r, fresh, animate }: { r: Message; fresh: boolean; animate: boolean }) {
  const [open, setOpen] = useState(false);
  const [near, setNear] = useState(false);
  const mine = useState$((s) => s.me.id === r.author);
  const muted = useState$((s) => s.muted.has(r.author));
  const [show, setShow] = useState(false);
  if (muted && !show)
    return <button type='button' className='note block text-sm text-muted-foreground' onClick={() => setShow(true)}>1 reply from someone you muted</button>;
  return (
    <div id={`m-${r.id}`} data-id={r.id} className='note line' data-new={animate || undefined} data-active={open || undefined} onPointerEnter={() => setNear(true)} onFocus={() => setNear(true)}
      onClick={(e) => { if (!(e.target as Element).closest('a,button,textarea,input,label')) setOpen(!open); }}>
      <p className='flex items-baseline gap-2'>
        <PersonName id={r.author} />
        <span className='text-sm text-muted-foreground'>{time(r.at)}</span>
        {fresh && !mine ? <span className='text-sm font-semibold text-brick'>new</span> : null}
      </p>
      <Said m={r} />
      {near || open ? <Tools m={r} onReply={() => window.dispatchEvent(new CustomEvent('porch:reply', { detail: r.replyTo }))} /> : null}
    </div>
  );
}

function ReplyField({ m, onDone }: { m: Message; onDone(): void }) {
  const porch = usePorch();
  const key = `${m.room}/${m.id}`;
  const text = useState$((s) => s.drafts[key]?.text ?? '');
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<FieldHandle>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  const send = (body: string) => {
    if (!body.trim()) return;
    porch.send({ room: m.room, body, replyTo: m.id, photos: [] });
    porch.setDraft(key, { text: '' });
    onDone();
  };
  return (
    <div ref={box} className='mt-2 rounded border border-input bg-card focus-within:border-brick'>
      <Field
        ref={field}
        value={text}
        onChange={(t) => porch.setDraft(key, { text: t })}
        onSend={send}
        onEscape={onDone}
        room={m.room}
        label={`Reply to ${porch.nameOf(m.author) ?? 'this message'}`}
        placeholder='Say it in the margin'
        autoFocus
      />
      <div className='flex justify-end gap-1.5 px-2 pb-2'>
        <Button size='sm' variant='ghost' onClick={onDone}>Close</Button>
        <Button size='sm' disabled={!text.trim()} onClick={() => field.current?.send()}>Reply</Button>
      </div>
    </div>
  );
}

/** A message on its way, with what is happening to it. */
export function Leaving({ o, note, first }: { o: Outgoing; note?: boolean; first?: boolean }) {
  const porch = usePorch();
  const me = useState$((s) => s.me);
  const failed = o.state === 'failed';
  const inner = (
    <>
      <div className={`words ${failed ? '' : 'opacity-75'}`}>{o.body ? <Words body={o.body} /> : null}</div>
      {o.photos.length ? <p className='text-sm text-muted-foreground'>with {count(o.photos.length, 'photo')}</p> : null}
      {o.poll ? <p className='text-sm text-muted-foreground'>Poll: {o.poll.question}</p> : null}
      {failed ? (
        <p className='text-sm text-destructive' role='alert'>
          {o.error}{' '}
          <button type='button' className='text-link font-semibold' onClick={() => porch.again(o.id)}>Try again</button>{' '}
          <button type='button' className='text-link' onClick={() => porch.discard(o.id)}>Delete</button>
        </p>
      ) : null}
    </>
  );
  // Beside the name, so nothing below moves when the message has gone.
  const sending = failed ? null : <span className='line-time'>Sending</span>;
  if (note) return <div className='note'><p className='flex items-baseline gap-2'><span className='name'>{me.name}</span>{sending}</p>{inner}</div>;
  return (
    <div className='line' data-first={first || undefined} data-leaving>
      <div className='line-who'>{first ? <span className='name'>{me.name}</span> : null}{sending}</div>
      {inner}
    </div>
  );
}
