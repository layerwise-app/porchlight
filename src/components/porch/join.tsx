import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { ask, remote } from '~/client/backend';
import { Porch } from '~/client/porch';
import { PorchContext } from '~/client/react';
import { Photos } from '~/components/room/photos';
import { Words } from '~/components/room/words';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { config } from '~/porchlight.config';
import type { Output } from '~/server/actions';
import { when } from '~/shared/time';
import type { Person } from '~/shared/types';
import { Doorstep } from './app';
import { Labeled } from './form';

type Seen = Output<'peek'>;

/** Joining with a link: 3 fields, next to the Welcome room as it is now. */
export function Join({ token }: { token: string }) {
  const [seen, setSeen] = useState<Seen | null>(null);
  const [error, setError] = useState('');
  const open = Boolean(token) || config.join.openToAnyone;
  useEffect(() => {
    if (open) ask('peek', { token }).then(setSeen, (e: Error) => setError(e.message));
  }, [token, open]);
  const { name } = config.community;

  if (error)
    return (
      <Doorstep title='This link does not work'>
        <p>{error}</p>
        <Button asChild><Link to='/'>Go to the front page</Link></Button>
      </Doorstep>
    );
  if (!open)
    return (
      <Doorstep title={`${name} is by invitation`}>
        <p>Ask a member for a link. If this is your own copy, make the owner’s account here, with the address from the config file.</p>
        <Form token='' button='Make the owner’s account' />
        <p className='text-[15px]'>Already a member? <Link to='/sign-in' className='text-link'>Sign in</Link></p>
      </Doorstep>
    );
  return (
    <Doorstep title={`Come in to ${name}`} wide={<Welcome seen={seen} token={token} />}>
      <p>Pick a name and start talking. {seen?.room ? 'You can read Welcome first, without an account.' : ''}</p>
      <Form token={token} button='Come in' />
      <p className='text-[15px]'>Already a member? <Link to='/sign-in' className='text-link'>Sign in</Link></p>
    </Doorstep>
  );
}

function Form({ token, button }: { token: string; button: string }) {
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const put = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  return (
    <form
      className='space-y-4'
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        ask('join', { token, ...form }).then(
          ({ confirmFirst }) => navigate(confirmFirst ? { to: '/dashboard' } : { to: '/dashboard/$room', params: { room: config.rooms[0]!.slug }, search: {} }),
          (x: Error) => { setError(x.message); setBusy(false); }
        );
      }}
    >
      <Labeled label='Your name' hint='The name your neighbors know.'><Input required autoFocus minLength={2} maxLength={40} autoComplete='name' value={form.name} onChange={put('name')} /></Labeled>
      <Labeled label='Email'><Input required type='email' autoComplete='email' value={form.email} onChange={put('email')} /></Labeled>
      <Labeled label='Password' hint='At least 8 characters.'><Input required type='password' minLength={8} maxLength={128} autoComplete='new-password' value={form.password} onChange={put('password')} /></Labeled>
      {error ? <p role='alert' className='text-destructive'>{error}</p> : null}
      <Button type='submit' size='lg' disabled={busy}>{busy ? 'Opening the door' : button}</Button>
    </form>
  );
}

function Welcome({ seen, token }: { seen: Seen | null; token: string }) {
  if (!seen) return <p role='status' className='text-muted-foreground'>Opening the Welcome room</p>;
  const { room, messages, names } = seen;
  if (!room) return null;
  const people = Object.fromEntries(Object.entries(names).map(([id, name]) => [id, { id, name } as Person]));
  const now = Date.now();
  return (
    <PorchContext value={new Porch(remote, { people })}>
      <section aria-labelledby='welcome'>
        <h2 id='welcome' className='text-2xl'>{room.name}</h2>
        <p className='text-muted-foreground'>{messages.length ? room.about : 'Nobody has said anything here yet. You could be the first.'}</p>
        <ol className='stacked mt-4 max-h-[70dvh] space-y-4 overflow-y-auto border-l-2 border-border pl-5' tabIndex={0} aria-label={`Messages in ${room.name}`}>
          {messages.map((m) => (
            <li key={m.id}>
              <span className='name'>{names[m.author] ?? 'Someone who left'}</span>{' '}
              <span className='text-sm text-muted-foreground'>{when(m.at, now)}</span>
              <div className='words'>{m.body ? <Words body={m.body} /> : null}</div>
              <Photos photos={m.photos} invitation={token} />
            </li>
          ))}
        </ol>
      </section>
    </PorchContext>
  );
}
