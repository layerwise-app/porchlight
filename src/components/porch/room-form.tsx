import { useState } from 'react';
import { usePorch } from '~/client/react';
import { House, HouseInk } from '~/components/street/house';
import { Button } from '~/components/ui/button';
import { DialogDescription, DialogHeader, DialogTitle } from '~/components/ui/dialog';
import { Input } from '~/components/ui/input';
import { config, type HouseKey } from '~/porchlight.config';
import type { Room } from '~/shared/types';
import { Labeled } from './form';
import { PeoplePicker } from './people-picker';

const HOUSES = Object.keys(config.houses) as HouseKey[];

/** Makes a room, or changes 1. */
export function RoomForm({ room, done }: { room?: Room; done(room: Room): void }) {
  const porch = usePorch();
  const [name, setName] = useState(room?.name ?? '');
  const [about, setAbout] = useState(room?.about ?? '');
  const [house, setHouse] = useState<HouseKey>(room?.house ?? 'hall');
  const [closed, setClosed] = useState(false);
  const [people, setPeople] = useState<string[]>([]);
  const [error, setError] = useState('');
  return (
    <form
      className='space-y-5'
      onSubmit={(e) => {
        e.preventDefault();
        const asked = room
          ? porch.backend.ask('editRoom', { id: room.id, name, about, house })
          : porch.backend.ask('createRoom', { name, about, house, private: closed, people });
        asked.then((r) => { porch.putRoom(r); done(r); }, (x: Error) => setError(x.message));
      }}
    >
      <HouseInk />
      <DialogHeader>
        <DialogTitle className='text-2xl'>{room ? `Change ${room.name}` : 'Build a new house'}</DialogTitle>
        <DialogDescription>Every room is a house on the street.</DialogDescription>
      </DialogHeader>
      <Labeled label='Name'><Input required minLength={2} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></Labeled>
      <Labeled label='What it is for'><Input maxLength={160} value={about} onChange={(e) => setAbout(e.target.value)} /></Labeled>
      <fieldset>
        <legend className='mb-1.5 text-[15px] font-semibold'>House</legend>
        <div className='grid grid-cols-5 gap-1.5'>
          {HOUSES.map((h) => (
            <label key={h} title={config.houses[h].label} className='cursor-pointer rounded border border-border p-1.5 hover:bg-muted has-checked:border-brick has-checked:bg-muted has-focus-visible:outline-2 has-focus-visible:outline-ring'>
              <input type='radio' name='house' className='sr-only' aria-label={config.houses[h].label} checked={house === h} onChange={() => setHouse(h)} />
              <House house={h} lit={house === h ? 2 : 0} glow={0} dark={false} mail={false} />
            </label>
          ))}
        </div>
      </fieldset>
      {room ? null : (
        <>
          <label className='flex gap-3'>
            <input type='checkbox' className='mt-1 size-4 accent-[var(--brick)]' checked={closed} onChange={(e) => setClosed(e.target.checked)} />
            <span>Private<span className='block text-[15px] text-muted-foreground'>Nobody outside it can tell that it exists.</span></span>
          </label>
          {closed ? <PeoplePicker chosen={people} onChange={setPeople} most={config.limits.people} /> : null}
        </>
      )}
      {error ? <p role='alert' className='text-destructive'>{error}</p> : null}
      <Button type='submit'>{room ? 'Save' : 'Open the room'}</Button>
    </form>
  );
}

export function RoomPeople({ room, done }: { room: Room; done(): void }) {
  const porch = usePorch();
  const [people, setPeople] = useState((room.people ?? []).filter((id) => id !== porch.get().me.id));
  const [error, setError] = useState('');
  return (
    <>
      <DialogHeader>
        <DialogTitle className='text-2xl'>Who is in {room.name}</DialogTitle>
        <DialogDescription>People you take out lose the room on their next request.</DialogDescription>
      </DialogHeader>
      <PeoplePicker chosen={people} onChange={setPeople} most={config.limits.people} />
      {error ? <p role='alert' className='text-destructive'>{error}</p> : null}
      <Button onClick={() => porch.backend.ask('setRoomPeople', { id: room.id, people }).then((r) => { porch.putRoom(r); done(); }, (e: Error) => setError(e.message))}>Save</Button>
    </>
  );
}
