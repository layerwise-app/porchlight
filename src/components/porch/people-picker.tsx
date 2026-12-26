import { useState } from 'react';
import { useState$ } from '~/client/react';
import { Input } from '~/components/ui/input';
import { Pane } from './person';

export function PeoplePicker({ chosen, onChange, most }: {
  chosen: string[]; onChange(ids: string[]): void; most: number;
}) {
  const [find, setFind] = useState('');
  const people = useState$((s) => s.people);
  const me = useState$((s) => s.me.id);
  const list = Object.values(people)
    .filter((p) => p.id !== me && !p.gone && p.name.toLowerCase().includes(find.toLowerCase()))
    .sort((a, b) => Number(b.here) - Number(a.here) || a.name.localeCompare(b.name));
  return (
    <div className='space-y-2'>
      <Input aria-label='Find a person' placeholder='Find a person' value={find} onChange={(e) => setFind(e.target.value)} />
      <ul className='h-56 overflow-y-auto border border-border' aria-label='People'>
        {list.map((p) => {
          const on = chosen.includes(p.id);
          return (
            <li key={p.id} className='border-b border-border last:border-0'>
              <label className='flex min-h-10 cursor-pointer items-center gap-3 px-3 hover:bg-muted'>
                <input
                  type='checkbox'
                  className='size-4 accent-[var(--brick)]'
                  checked={on}
                  disabled={!on && chosen.length >= most}
                  onChange={() => onChange(on ? chosen.filter((x) => x !== p.id) : [...chosen, p.id])}
                />
                <span className='name flex-1 text-base'>{p.name}</span>
                <Pane lit={p.here} />
              </label>
            </li>
          );
        })}
        {list.length ? null : <li className='p-3 text-muted-foreground'>Nobody by that name.</li>}
      </ul>
    </div>
  );
}
