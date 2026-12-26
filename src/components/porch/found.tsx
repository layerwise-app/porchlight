import { usePorch, useState$ } from '~/client/react';
import { photoSources } from '~/components/room/photos';
import { Marked, Words } from '~/components/room/words';
import { roomName } from '~/components/street/life';
import { finder } from '~/shared/find';
import { plain } from '~/shared/text';
import { when } from '~/shared/time';
import type { Message } from '~/shared/types';
import type { ReactNode } from 'react';
import { PersonName } from './person';
import { RoomLink } from './places';

/** 1 message outside its room: in the digest, in search, and in saved. */
export function Found({ m, why, answer, words, children }: { m: Message; words?: string; why?: string[]; answer?: boolean; children?: ReactNode }) {
  const porch = usePorch();
  const room = useState$((s) => s.rooms[m.room]);
  const now = useState$((s) => s.now);
  const name = room ? roomName(room, porch.get()) : '';
  const find = words ? finder(words) : undefined;
  // A long message is cut short, unless that would hide the word.
  const deep = find ? plain(m.body, porch.nameOf).search(find) > 240 : false;
  const choices = find ? m.poll?.options.filter((o) => o.search(find) >= 0) : undefined;
  return (
    <li className='line' data-first>
      <div className='line-who'>
        <PersonName id={m.author} />
        <span className='line-time !opacity-100 truncate'>{name}</span>
      </div>
      <div className={`words ${deep ? '' : 'line-clamp-6'}`}>
        {m.body ? <Words body={m.body} words={words} /> : null}
        {m.poll ? <p>Poll: <Marked text={m.poll.question} find={find} /></p> : null}
        {choices?.length ? <p>Choice: <Marked text={choices.join(', ')} find={find} /></p> : null}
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
