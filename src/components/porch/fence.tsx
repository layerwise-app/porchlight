import { useState } from 'react';
import { usePorch, useState$ } from '~/client/react';
import { roomName } from '~/components/street/life';
import { useRooms } from '~/components/street/street';
import { Button } from '~/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle
} from '~/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger
} from '~/components/ui/dropdown-menu';
import { config } from '~/porchlight.config';
import { count } from '~/shared/time';
import { PeoplePicker } from './people-picker';
import { Pane } from './person';
import { usePlaces } from './places';

/** Direct conversations: talk over the fence. */
export function FenceMenu({ className }: { className: string }) {
  const { direct } = useRooms();
  const porch = usePorch();
  const people = useState$((s) => s.people);
  const { toRoom } = usePlaces();
  const [picking, setPicking] = useState(false);
  const waiting = direct.reduce((n, r) => n + (r.notify === 'nothing' ? 0 : r.unread), 0);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className={className} aria-label={`Direct messages, ${waiting} new`}>
          Direct
          {waiting ? <span className='rounded-sm bg-lamp px-1.5 text-sm text-lamp-foreground'>{waiting}</span> : null}
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end' className='w-72 text-[15px]'>
          {direct.slice(0, 10).map((r) => {
            const others = (r.people ?? []).filter((id) => id !== porch.get().me.id);
            return (
              <DropdownMenuItem key={r.id} className='min-h-10 gap-3' onSelect={() => void toRoom(r.slug)}>
                <Pane lit={others.some((id) => people[id]?.here)} />
                <span className='name min-w-0 flex-1 truncate text-base'>{roomName(r, porch.get())}</span>
                {r.unread ? <span className='text-sm text-brick'>{r.unread} new</span> : null}
              </DropdownMenuItem>
            );
          })}
          {direct.length ? <DropdownMenuSeparator /> : (
            <p className='px-2 py-3 text-muted-foreground'>Write to 1 person, or a few. Only the people in it can read it.</p>
          )}
          <DropdownMenuItem onSelect={() => setPicking(true)}>Write to someone</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <WriteTo open={picking} onOpenChange={setPicking} />
    </>
  );
}

function WriteTo({ open, onOpenChange }: { open: boolean; onOpenChange(open: boolean): void }) {
  const porch = usePorch();
  const { toRoom } = usePlaces();
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState('');
  const most = config.limits.groupSize - 1;
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); setChosen([]); setError(''); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className='text-2xl'>Write to someone</DialogTitle>
          <DialogDescription>Pick 1 person, or up to {most}. Hosts cannot read it.</DialogDescription>
        </DialogHeader>
        <PeoplePicker chosen={chosen} onChange={setChosen} most={most} />
        {error ? <p role='alert' className='text-destructive'>{error}</p> : null}
        <Button
          disabled={!chosen.length}
          onClick={async () => {
            try {
              const room = await porch.direct(chosen);
              onOpenChange(false);
              setChosen([]);
              void toRoom(room.slug);
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          {chosen.length ? `Start with ${count(chosen.length, 'person', 'people')}` : 'Start'}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
