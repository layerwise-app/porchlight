import { type ReactNode, useEffect, useRef } from 'react';
import { usePorch, useState$ } from '~/client/react';
import { RoomLink } from '~/components/porch/places';
import type { Room } from '~/shared/types';
import { House, HouseInk } from './house';
import { lifeOf, roomName, spoken } from './life';

const SPRUCES = [36, 70, 232, 262, 430, 604, 642, 792, 958, 1006, 1172, 1210, 1398];

/** A spruce in 3 tiers, standing at x on the ground. */
const spruce = (x: number, h: number) => {
  const w = h * 0.3;
  const y = 128 - h;
  return `M${x} ${y}l${w * 0.5} ${h * 0.34}h${-w * 0.2}l${w * 0.4} ${h * 0.3}h${-w * 0.22}l${w * 0.44} ${h * 0.36}h${-w * 1.84}l${w * 0.44} ${-h * 0.36}h${-w * 0.22}l${w * 0.4} ${-h * 0.3}h${-w * 0.2}z`;
};

/** Hills and spruces behind the houses. */
export const FarAway = () => (
  <>
    <svg className='street-far' viewBox='0 0 1440 160' preserveAspectRatio='none' aria-hidden>
      <path fill='currentColor' opacity='0.45' d='M0 86C170 40 330 66 470 52S760 14 930 44S1260 58 1440 26V160H0Z' />
      <path fill='currentColor' d='M0 118C200 92 330 116 560 100S900 82 1080 104S1330 92 1440 100V160H0Z' />
    </svg>
    <svg className='street-trees' viewBox='0 0 1440 128' preserveAspectRatio='xMidYMax slice' aria-hidden>
      <path fill='currentColor' d={SPRUCES.map((x, i) => spruce(x, 78 + ((i * 17) % 44))).join('')} />
    </svg>
  </>
);

const byPlace = (a: Room, b: Room) => a.position - b.position;

export function useRooms() {
  const rooms = useState$((s) => s.rooms);
  const list = Object.values(rooms).sort(byPlace);
  return {
    houses: list.filter((r) => r.kind !== 'direct'),
    direct: list.filter((r) => r.kind === 'direct').sort((a, b) => b.lastAt - a.lastAt)
  };
}

export function Street({ current, children, compact }: { current?: string; children?: ReactNode; compact?: boolean }) {
  const { houses } = useRooms();
  const people = useState$((s) => s.people);
  const now = useState$((s) => s.now);
  const porch = usePorch();
  const row = useRef<HTMLElement>(null);
  const count = houses.length;
  // When the street is wider than the screen, stand in front of the current house.
  useEffect(() => {
    const el = row.current;
    const lot = el?.querySelector<HTMLElement>('[aria-current=page]');
    if (!el || !lot || !count) return;
    const a = el.getBoundingClientRect();
    const b = lot.getBoundingClientRect();
    el.scrollLeft += b.left + b.width / 2 - (a.left + a.width / 2);
  }, [current, count]);
  return (
    <div className='street' style={compact ? ({ '--lot': '118px', '--walk': '50px' } as object) : undefined}>
      <HouseInk />
      {children}
      <FarAway />
      <nav ref={row} aria-label='Rooms on the street' className='street-row'>
        {houses.map((room) => {
          const life = lifeOf(room, { people, now });
          const name = roomName(room, porch.get());
          return (
            <RoomLink
              key={room.id}
              room={room.slug}
              className='lot'
              aria-label={spoken(name, room, life)}
              aria-current={current === room.slug ? 'page' : undefined}
            >
              <House house={room.house} lit={life.here} glow={life.glow} dark={life.dark} mail={life.mail} />
              <span className='lot-label'>
                <span className='lot-name'>{name}</span>
                <span className='lot-note'>{room.kind === 'private' ? `private, ${life.short}` : life.short}</span>
              </span>
            </RoomLink>
          );
        })}
      </nav>
    </div>
  );
}

/** The same information as the street, in words. */
export function RoomList({ current }: { current?: string }) {
  const { houses } = useRooms();
  const people = useState$((s) => s.people);
  const now = useState$((s) => s.now);
  const porch = usePorch();
  return (
    <nav aria-label='Rooms as a list'>
      <ul className='grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3'>
        {houses.map((room) => {
          const life = lifeOf(room, { people, now });
          return (
            <li key={room.id} className='border-b border-border'>
              <RoomLink
                room={room.slug}
                aria-current={current === room.slug ? 'page' : undefined}
                className='flex min-h-11 flex-wrap items-baseline justify-between gap-x-3 py-2 hover:text-brick aria-[current=page]:text-brick'
              >
                <span className={`name text-[17px] ${life.dark ? 'font-normal' : ''}`}>
                  {roomName(room, porch.get())}
                </span>
                <span className='shrink-0 text-sm text-muted-foreground'>
                  {life.words.join(', ')}
                </span>
              </RoomLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
