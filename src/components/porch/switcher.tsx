import { useEffect, useState } from 'react';
import { usePorch, useState$ } from '~/client/react';
import { lifeOf, roomName } from '~/components/street/life';
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, Command
} from '~/components/ui/command';
import { usePlaces } from './places';

/** Go to any room or person by typing. Opens with Ctrl+K or Command+K. */
export function Switcher({ className }: { className: string }) {
  const [open, setOpen] = useState(false);
  const porch = usePorch();
  const { toRoom } = usePlaces();
  const rooms = useState$((s) => s.rooms);
  const people = useState$((s) => s.people);
  const now = useState$((s) => s.now);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const go = (slug: string) => {
    setOpen(false);
    void toRoom(slug);
  };
  const list = Object.values(rooms).sort(
    (a, b) => b.named - a.named || Number(b.unread > 0) - Number(a.unread > 0) || b.lastAt - a.lastAt
  );
  return (
    <>
      <button type='button' className={className} onClick={() => setOpen(true)} aria-keyshortcuts='Meta+K Control+K'>
        Go to
      </button>
      <CommandDialog open={open} onOpenChange={setOpen} title='Go to a room' description='Type a room or a name'>
        <Command>
          <CommandInput placeholder='Type a room or a name' />
          <CommandList className='max-h-96'>
            <CommandEmpty>Nothing by that name.</CommandEmpty>
            <CommandGroup heading='Rooms'>
              {list.map((r) => (
                <CommandItem key={r.id} value={`${roomName(r, porch.get())} ${r.id}`} onSelect={() => go(r.slug)} className='min-h-10'>
                  <span className='name flex-1 truncate text-base'>{roomName(r, porch.get())}</span>
                  <span className='text-sm text-muted-foreground'>{lifeOf(r, { people, now }).words.join(', ')}</span>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandGroup heading='People'>
              {Object.values(people).filter((p) => !p.gone && p.id !== porch.get().me.id).map((p) => (
                <CommandItem
                  key={p.id}
                  value={`${p.name} person ${p.id}`}
                  className='min-h-10'
                  onSelect={async () => go((await porch.direct([p.id])).slug)}
                >
                  <span className='name flex-1 truncate text-base'>{p.name}</span>
                  <span className='text-sm text-muted-foreground'>{p.here ? 'around' : ''}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
