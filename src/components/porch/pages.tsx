import { useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';
import { usePorch, useState$ } from '~/client/react';
import { roomName } from '~/components/street/life';
import { Button } from '~/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle
} from '~/components/ui/dialog';
import { Input } from '~/components/ui/input';
import { authClient } from '~/lib/auth-client';
import { count } from '~/shared/time';
import type { Message } from '~/shared/types';
import { Choice, Labeled } from './form';
import { Found } from './found';

export const Page = ({ title, children }: { title: string; children: ReactNode }) => {
  const porch = usePorch();
  useEffect(() => porch.goTo(null), [porch]);
  return (
    <div className='play w-full pt-8 sm:pt-11'>
      <div className='play-column'>
        <h1 className='text-3xl sm:text-4xl'>{title}</h1>
        {children}
      </div>
    </div>
  );
};

// --- Saved ------------------------------------------------------------------

export function SavedPage() {
  const porch = usePorch();
  const saved = useState$((s) => s.saved);
  const [list, setList] = useState<Message[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    porch.backend.ask('saved', {}).then(setList, () => setFailed(true));
  };
  useEffect(load, [porch]);
  const shown = list?.filter((m) => saved.has(m.id));
  return (
    <Page title='Saved for later'>
      {failed ? (
        <div role='alert' className='mt-4 space-y-3'><p>Your saved messages did not load.</p><Button onClick={load}>Try again</Button></div>
      ) : !shown ? (
        <p className='mt-4 text-muted-foreground'>Looking for them</p>
      ) : shown.length ? (
        <ul className='mt-6 space-y-5'>
          {shown.map((m) => (
            <Found key={m.id} m={m}>
              <button type='button' className='text-link min-h-7 text-foreground' onClick={() => void porch.setSaved(m.id, false)}>Remove</button>
            </Found>
          ))}
        </ul>
      ) : (
        <p className='mt-4 text-muted-foreground'>
          Nothing here yet. Under More on any message, pick Save for later. Only you can see what you saved.
        </p>
      )}
    </Page>
  );
}

// --- Search -----------------------------------------------------------------

export type Asked = { q?: string; from?: string; room?: string; since?: string; until?: string };
export const askedFrom = (s: Record<string, unknown>): Asked =>
  Object.fromEntries(
    ['q', 'from', 'room', 'since', 'until'].flatMap((k) => (typeof s[k] === 'string' || typeof s[k] === 'number' ? [[k, String(s[k])]] : []))
  );

const startOf = (text?: string) => (text ? new Date(`${text}T00:00:00`).getTime() || undefined : undefined);
const endOf = (text?: string) => (text ? new Date(`${text}T23:59:59.999`).getTime() || undefined : undefined);

export function SearchPage({ asked }: { asked: Asked }) {
  const porch = usePorch();
  const navigate = useNavigate();
  const [form, setForm] = useState(asked);
  const [found, setFound] = useState<{ list: Message[]; more: boolean; words: string } | null>(null);
  const [error, setError] = useState('');
  const people = useState$((s) => s.people);
  const rooms = useState$((s) => s.rooms);
  const any = Boolean(form.q?.trim() || form.from || form.since || form.until);

  const ask = (skip = 0) =>
    porch.backend.ask('search', {
      words: form.q ?? '', from: form.from || undefined, room: form.room || undefined,
      since: startOf(form.since), until: endOf(form.until), skip
    });
  useEffect(() => {
    let old = false;
    const timer = setTimeout(() => {
      void navigate({ to: '.', search: Object.fromEntries(Object.entries(form).filter(([, v]) => v)) as never, replace: true });
      if (!any) return setFound(null);
      ask().then(
        (r) => { if (!old) { setFound({ list: r.messages, more: r.more, words: form.q ?? '' }); setError(''); } },
        (e: Error) => { if (!old) setError(e.message); }
      );
    }, 250);
    return () => { old = true; clearTimeout(timer); };
  }, [form]);

  const put = (k: keyof Asked) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const names = Object.values(people).filter((p) => !p.gone).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Page title='Search'>
      <form role='search' className='mt-5 space-y-3' onSubmit={(e) => e.preventDefault()}>
        <Input autoFocus type='search' aria-label='Words to find' placeholder='Words to find' value={form.q ?? ''} onChange={(e) => put('q')(e.target.value)} className='h-12 text-lg' />
        <div className='grid grid-cols-2 gap-3 sm:grid-cols-4'>
          <Labeled label='From'>
            <Choice value={form.from ?? ''} onChange={put('from')} options={[['', 'Anyone'], ...names.map((p) => [p.id, p.name] as [string, string])]} />
          </Labeled>
          <Labeled label='In'>
            <Choice value={form.room ?? ''} onChange={put('room')} options={[['', 'Every room'], ...Object.values(rooms).map((r) => [r.id, roomName(r, porch.get())] as [string, string])]} />
          </Labeled>
          <Labeled label='After'><Input type='date' value={form.since ?? ''} onChange={(e) => put('since')(e.target.value)} /></Labeled>
          <Labeled label='Before'><Input type='date' value={form.until ?? ''} onChange={(e) => put('until')(e.target.value)} /></Labeled>
        </div>
      </form>
      <div aria-live='polite' className='mt-7'>
        {error ? <p role='alert' className='text-destructive'>{error}</p> : null}
        {!any ? (
          <p className='text-muted-foreground'>Finds messages in every room you can read. Whole words come first, then words that start the same.</p>
        ) : found?.list.length ? (
          <>
            <p className='text-[15px] text-muted-foreground'>{found.more ? `The first ${found.list.length}` : count(found.list.length, 'message')}</p>
            <ul className='mt-2 space-y-5'>{found.list.map((m) => <Found key={m.id} m={m} words={found.words} />)}</ul>
            {found.more ? (
              <Button
                variant='outline'
                className='mt-7'
                onClick={() => ask(found.list.length).then((r) => setFound({ ...found, list: [...found.list, ...r.messages], more: r.more }), (e: Error) => setError(e.message))}
              >
                Show more
              </Button>
            ) : null}
          </>
        ) : found ? (
          <p>Nothing matches. Try fewer words, or the start of a word.</p>
        ) : null}
      </div>
    </Page>
  );
}

// --- You --------------------------------------------------------------------

const KEYS: [string, string][] = [
  ['Ctrl K or ⌘ K', 'Go to any room or person'],
  ['Alt ↑ and Alt ↓', 'The house next door'],
  ['↑ in an empty field', 'Edit your last message'],
  ['↑ and ↓', 'Move between messages'],
  ['R, E, S, U', 'Reply, edit, save, mark as unread'],
  ['1 to 6', 'React'],
  ['Esc', 'Back to writing']
];

export function YouPage() {
  const porch = usePorch();
  const me = useState$((s) => s.me);
  const muted = useState$((s) => s.muted);
  const [name, setName] = useState(me.name);
  const [about, setAbout] = useState(me.about);
  const [mail, setMail] = useState(me.mentionEmails);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <Page title='You'>
      {me.emailConfirmed ? null : (
        <section className='mt-6 rounded border border-brick bg-card p-5'>
          <h2 className='text-xl'>Confirm your address</h2>
          <ConfirmCode email={me.email} done={() => porch.setMe({ ...porch.get().me, emailConfirmed: true })} />
        </section>
      )}
      <form
        className='mt-6 max-w-md space-y-5'
        onSubmit={(e) => {
          e.preventDefault();
          porch.backend.ask('profile', { name, about, mentionEmails: mail }).then(
            (next) => { porch.setMe(next); setSaid({ ok: true, text: 'Saved. Everyone sees it now.' }); porch.askNow(); },
            (x: Error) => setSaid({ ok: false, text: x.message })
          );
        }}
      >
        <Labeled label='Your name'><Input required minLength={2} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></Labeled>
        <Labeled label='About you, in 1 line'><Input maxLength={160} placeholder='The blue house with the loud dog' value={about} onChange={(e) => setAbout(e.target.value)} /></Labeled>
        <label className='flex gap-3'>
          <input type='checkbox' className='mt-1 size-4 shrink-0 accent-[var(--brick)]' checked={mail} onChange={(e) => setMail(e.target.checked)} />
          <span>
            Email me when someone names me and I have been away for more than a day
            <span className='block text-[15px] text-muted-foreground'>At most 1 email a day, to {me.email}.</span>
          </span>
        </label>
        <div className='flex items-center gap-4'>
          <Button type='submit'>Save</Button>
          {said ? <p role='status' className={said.ok ? 'text-muted-foreground' : 'text-destructive'}>{said.text}</p> : null}
        </div>
      </form>

      {muted.size ? (
        <section className='mt-12'>
          <h2 className='text-2xl'>People you muted</h2>
          <ul className='mt-2'>
            {[...muted].map((id) => (
              <li key={id} className='flex min-h-11 max-w-md items-center justify-between border-b border-border'>
                <span className='name'>{porch.nameOf(id) ?? 'Someone who left'}</span>
                <Button size='sm' variant='ghost' onClick={() => void porch.setMuted(id, false)}>Unmute</Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className='mt-12 max-md:hidden'>
        <h2 className='text-2xl'>Without a mouse</h2>
        <dl className='mt-3 grid grid-cols-[max-content_1fr] gap-x-8 gap-y-1.5'>
          {KEYS.map(([k, what]) => (
            <div key={k} className='contents'><dt className='font-semibold'>{k}</dt><dd className='text-muted-foreground'>{what}</dd></div>
          ))}
        </dl>
      </section>

      <section className='mt-12'>
        <h2 className='text-2xl'>Leaving</h2>
        {porch.backend.sample ? (
          <p className='mt-2 text-muted-foreground'>In a real community, this is where you delete your account and choose whether your messages go too.</p>
        ) : me.role === 'owner' ? (
          <p className='mt-2 text-muted-foreground'>You are the owner. To leave, first put someone else’s address in the config file.</p>
        ) : (
          <Leave />
        )}
      </section>
    </Page>
  );
}

function Leave() {
  const porch = usePorch();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<'keep' | 'delete'>('keep');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  return (
    <>
      <p className='mt-2 mb-4 text-muted-foreground'>This deletes your account, your address, your reactions, and what you saved.</p>
      <Button variant='outline' onClick={() => setOpen(true)}>Leave this community</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className='text-2xl'>Leave this community?</DialogTitle>
            <DialogDescription>Your account is deleted at once. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <form
            className='space-y-4'
            onSubmit={(e) => {
              e.preventDefault();
              porch.backend.ask('leave', { password, messages }).then(
                () => window.location.assign('/'),
                (x: Error) => setError(x.message)
              );
            }}
          >
            <fieldset className='space-y-1'>
              <legend className='mb-1 font-semibold'>What happens to your messages?</legend>
              {([['keep', 'They stay, from “Someone who left”'], ['delete', 'They go too, with their photos']] as const).map(([v, text]) => (
                <label key={v} className='flex min-h-9 items-center gap-3'>
                  <input type='radio' name='messages' className='size-4 accent-[var(--brick)]' checked={messages === v} onChange={() => setMessages(v)} />{text}
                </label>
              ))}
            </fieldset>
            <Labeled label='Your password'><Input type='password' required autoComplete='current-password' value={password} onChange={(e) => setPassword(e.target.value)} /></Labeled>
            {error ? <p role='alert' className='text-destructive'>{error}</p> : null}
            <div className='flex justify-end gap-2'>
              <Button type='button' variant='outline' onClick={() => setOpen(false)}>Stay</Button>
              <Button type='submit' variant='destructive'>Leave and delete my account</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The 6-digit code from the email. */
export function ConfirmCode({ email, done }: { email: string; done(): void }) {
  const [code, setCode] = useState('');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className='mt-3 space-y-3'
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const { error } = await authClient.emailOtp.verifyEmail({ email, otp: code.trim() });
        setBusy(false);
        if (error) setSaid(error.message ?? 'That code did not work.');
        else done();
      }}
    >
      <p>We sent a 6-digit code to {email}. It works for 10 minutes.</p>
      <div className='flex max-w-sm gap-2'>
        <Input required inputMode='numeric' autoComplete='one-time-code' pattern='[0-9 ]{6,7}' aria-label='6-digit code' placeholder='6-digit code' value={code} onChange={(e) => setCode(e.target.value)} />
        <Button type='submit' disabled={busy}>Confirm</Button>
      </div>
      <p className='text-[15px]' role='status'>
        {said ? `${said} ` : ''}
        <button
          type='button'
          className='text-link'
          onClick={async () => {
            const { error } = await authClient.emailOtp.sendVerificationOtp({ email, type: 'email-verification' });
            setSaid(error ? (error.message ?? 'The code was not sent.') : 'A new code is on its way.');
          }}
        >
          Send a new code
        </button>
      </p>
    </form>
  );
}
