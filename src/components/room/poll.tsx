import { useState } from 'react';
import { usePorch, useState$ } from '~/client/react';
import { count } from '~/shared/time';
import type { Message } from '~/shared/types';

export function Poll({ m, still }: { m: Message; still?: boolean }) {
  const porch = usePorch();
  const me = useState$((s) => s.me.id);
  const people = useState$((s) => s.people);
  const [error, setError] = useState('');
  const { poll } = m;
  if (!poll) return null;
  const mine = poll.votes.flatMap((who, i) => (who.includes(me) ? [i] : []));
  const voters = new Set(poll.votes.flat()).size;
  const most = Math.max(1, ...poll.votes.map((v) => v.length));
  const choose = (i: number, on: boolean) => {
    const choices = poll.multi ? (on ? [...mine, i] : mine.filter((x) => x !== i)) : on ? [i] : [];
    porch.change('vote', { id: m.id, choices }).catch((e: Error) => setError(e.message));
  };
  return (
    <fieldset className='my-2 max-w-[480px] rounded border border-border bg-card p-4' disabled={still}>
      <legend className='sr-only'>Poll: {poll.question}</legend>
      <p className='name text-lg leading-snug'>{poll.question}</p>
      <p className='mb-2 text-sm text-muted-foreground'>
        {poll.multi ? 'Pick 1 or more' : 'Pick 1'}, {count(voters, 'person has', 'people have')} voted
      </p>
      {poll.options.map((o, i) => {
        const votes = poll.votes[i]!;
        return (
          <label key={i} className='relative mt-1.5 flex min-h-10 cursor-pointer items-center gap-3 overflow-hidden rounded-sm bg-muted px-3 text-base' title={votes.map((v) => people[v]?.name).filter(Boolean).slice(0, 12).join(', ')}>
            <span aria-hidden className='absolute inset-y-0 left-0 bg-lamp/35 transition-[width] duration-500' style={{ width: `${(votes.length / most) * 100}%` }} />
            <input
              type={poll.multi ? 'checkbox' : 'radio'}
              name={m.id}
              checked={mine.includes(i)}
              onChange={(e) => choose(i, e.target.checked)}
              className='relative size-4 accent-[var(--brick)]'
            />
            <span className='relative flex-1'>{o}</span>
            <span className='relative tabular-nums'>{votes.length}</span>
          </label>
        );
      })}
      {error ? <p role='alert' className='mt-2 text-sm text-destructive'>{error}</p> : null}
    </fieldset>
  );
}
