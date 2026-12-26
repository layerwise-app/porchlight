import { useState } from 'react';
import { usePorch, useState$ } from '~/client/react';
import { Button } from '~/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover';
import { usePlaces } from './places';

/** A person's window: lit when they are around, flickering while they type. */
export const Pane = ({ lit, typing }: { lit: boolean; typing?: boolean }) => (
  <span className='pane' data-lit={lit || undefined} data-typing={typing || undefined} aria-hidden />
);

const ROLE = { owner: 'Owner', host: 'Host', member: '' };

const pressable = 'name max-w-full text-left hover:underline hover:decoration-brick hover:decoration-2 hover:underline-offset-4';

/** A name you can press. The card behind it is made on the first press. */
export function PersonName({ id, className = '' }: { id: string; className?: string }) {
  const [used, setUsed] = useState(false);
  const name = useState$((s) => (s.people[id]?.gone ? undefined : s.people[id]?.name));
  if (!name) return <span className={`name text-muted-foreground ${className}`}>Someone who left</span>;
  if (used) return <PersonCard id={id} className={className} />;
  return (
    <button type='button' aria-haspopup='dialog' className={`${pressable} ${className}`} onClick={() => setUsed(true)}>
      {name}
    </button>
  );
}

function PersonCard({ id, className }: { id: string; className: string }) {
  const porch = usePorch();
  const { toRoom } = usePlaces();
  const [open, setOpen] = useState(true);
  const person = useState$((s) => s.people[id]);
  const muted = useState$((s) => s.muted.has(id));
  const mine = useState$((s) => s.me.id === id);
  const where = useState$((s) => {
    const r = person?.here && person.room ? s.rooms[person.room] : undefined;
    return r && r.kind !== 'direct' ? r.name : '';
  });
  if (!person) return null;
  const { name } = person;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={`${pressable} ${className}`}>
        {name}
      </PopoverTrigger>
      <PopoverContent align='start' className='w-72 space-y-3 p-4'>
        <div>
          <p className='name text-xl leading-tight'>{name}</p>
          <p className='mt-1 text-[15px] text-muted-foreground'>
            {[ROLE[person.role], person.about].filter(Boolean).join('. ') || 'A neighbor.'}
          </p>
          <p className='mt-2 flex items-center gap-2 text-[15px]'>
            <Pane lit={person.here} />
            {person.here ? (where ? `Around, in ${where}` : 'Around') : 'Not around right now'}
          </p>
        </div>
        {mine ? null : (
          <div className='flex gap-2'>
            <Button
              size='sm'
              onClick={async () => {
                const room = await porch.direct([id]);
                setOpen(false);
                void toRoom(room.slug);
              }}
            >
              Write to them
            </Button>
            <Button size='sm' variant='outline' onClick={() => void porch.setMuted(id, !muted)}>
              {muted ? 'Unmute' : 'Mute for me'}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
