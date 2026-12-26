import { usePorch, useState$ } from '~/client/react';
import { photoSources } from '~/components/room/photos';
import { Words } from '~/components/room/words';
import { roomName } from '~/components/street/life';
import { when } from '~/shared/time';
import type { Message } from '~/shared/types';
import type { ReactNode } from 'react';
import { PersonName } from './person';
import { RoomLink } from './places';

/** 1 message outside its room: in the digest, in search, and in saved. */
export function Found({ m, why, answer, children }: { m: Message; why?: string[]; answer?: boolean; children?: ReactNode }) {
  const porch = usePorch();
  const room = useState$((s) => s.rooms[m.room]);
  const now = useState$((s) => s.now);
  const name = room ? roomName(room, porch.get()) : '';
  return (
    <li className='line' data-first>
      <div className='line-who'>
        <PersonName id={m.author} />
        <span className='line-time !opacity-100 truncate'>{name}</span>
      </div>
      <div className='words line-clamp-6'>
        {m.body ? <Words body={m.body} /> : null}
        {m.poll ? <p>Poll: {m.poll.question}</p> : null}
      </div>
      {m.photos.length ? (
        <div className='mt-1.5 flex gap-1.5'>
          {m.photos.map((p) => (
            <img key={p.id} {...photoSources(p)} sizes='220px' alt={p.alt} width={p.width} height={p.height} loading='lazy' className='h-32 w-auto max-w-[220px] rounded-sm object-cover' />
          ))}
        </div>
      ) : null}
      <p className='mt-1 flex flex-wrap items-center gap-x-4 text-[15px] text-muted-foreground'>
        {room ? (
          <>
            {answer ? <RoomLink room={room.slug} m={m.replyTo ?? m.id} answer className='text-link min-h-7 font-semibold text-foreground'>Answer</RoomLink> : null}
            <RoomLink room={room.slug} m={m.id} className='text-link min-h-7 text-foreground'>See it in place</RoomLink>
          </>
        ) : null}
        {children}
        <span>{[...(why ?? []), when(m.at, now)].join(', ')}</span>
      </p>
    </li>
  );
}
