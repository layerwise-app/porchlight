import type { State } from '~/client/porch';
import { count, startOfDay } from '~/shared/time';
import type { Room } from '~/shared/types';

export type RoomLife = {
  here: number;
  /** 0 to 1. 20 messages in the last hour is a full glow. */
  glow: number;
  dark: boolean;
  mail: boolean;
  /** The same facts in words, for the list and for screen readers. */
  words: string[];
  short: string;
};

export function roomName(room: Room, s: Pick<State, 'people' | 'me'>): string {
  if (room.kind !== 'direct') return room.name;
  const others = (room.people ?? []).filter((id) => id !== s.me.id);
  return others.map((id) => s.people[id]?.name ?? 'Someone who left').join(', ') || 'You';
}

export const isForYou = (r: Room) =>
  r.notify === 'all' ? r.unread > 0 : r.notify === 'mentions' ? r.named > 0 : false;

const many = (n: number) => (n >= 100 ? '99+' : String(n));

export function lifeOf(room: Room, s: Pick<State, 'people' | 'now'>): RoomLife {
  const here = Object.values(s.people).filter((p) => p.here && p.room === room.id).length;
  const today = room.lastAt >= startOfDay(s.now);
  const talk = room.hour.length;
  const mail = isForYou(room);
  const words = [
    here ? `${here} here` : '',
    talk ? `${talk} this hour` : '',
    room.unread ? `${many(room.unread)} new` : '',
    mail ? 'mail for you' : ''
  ].filter(Boolean);
  return {
    here,
    glow: Math.min(1, talk / 20),
    dark: !today && !here,
    mail,
    words: words.length ? words : [today ? 'nothing new' : 'quiet today'],
    short: !today && !here
      ? 'quiet today'
      : [here ? `${here} here` : '', room.unread ? `${many(room.unread)} new` : ''].filter(Boolean).join(', ') ||
        'all read'
  };
}

export const spoken = (name: string, r: Room, life: RoomLife) =>
  [
    name,
    life.here ? `${count(life.here, 'person', 'people')} here` : 'nobody here',
    r.hour.length ? `${count(r.hour.length, 'message')} in the last hour` : life.dark ? 'quiet today' : '',
    r.unread ? `${many(r.unread)} new` : 'nothing new',
    life.mail ? 'mail for you' : ''
  ]
    .filter(Boolean)
    .join(', ');
