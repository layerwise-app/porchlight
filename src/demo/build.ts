import { config } from '~/porchlight.config';
import type { Message, Person, Photo, Room } from '~/shared/types';
import { DAY, HOUR, MINUTE } from '~/shared/time';
import { mentionsIn } from '~/shared/text';
import { sampleRooms, samplePhotos, samplePolls, sampleName } from './sample';
import people from './people.txt?raw';

/**
 * Turns the scripts in src/demo/script into a community. The format is
 * described in the README under "Sample data".
 */

const scripts = import.meta.glob<string>('./script/*.txt', {
  query: '?raw',
  import: 'default',
  eager: true
});

/** It is always Thursday, May 14, 2026, 12:20 PM when the sample opens. */
export const SAMPLE_NOW = new Date(2026, 4, 14, 12, 20).getTime();
/** The visitor last looked yesterday, a little after noon. */
const LAST_LOOK = SAMPLE_NOW - DAY - 15 * MINUTE;

export type Sample = {
  me: string;
  people: Person[];
  rooms: Room[];
  messages: Message[];
};

/** The same small steps every time, so the sample never changes by itself. */
function steps(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

const LINE = /^([a-z]+)(?:#([a-z]+))?(?:>([a-z]+))?: (.*)$/;

export function buildSample(): Sample {
  const cast: Person[] = people
    .trim()
    .split('\n')
    .map((line) => {
      const [id, name, about, role] = line.split('|') as [string, string, string, Person['role']];
      return {
        id, name, about, role,
        joinedAt: SAMPLE_NOW - 400 * DAY,
        here: false,
        room: null
      };
    });
  const known = new Set(cast.map((p) => p.id));
  const rooms: Room[] = sampleRooms.map((r, i) => ({
    ...r,
    id: r.slug,
    kind: 'open',
    position: i,
    lastSeq: 0, lastAt: 0, hour: [], readSeq: 0, readAt: LAST_LOOK,
    unread: 0, named: 0, notify: 'mentions'
  }));
  const messages: Message[] = [];
  const next = steps(2026);

  for (const [path, text] of Object.entries(scripts)) {
    let room = /([\w-]+)\.txt$/.exec(path)![1]!;
    let at = 0;
    let recent = false;
    const labels = new Map<string, string>();
    for (const line of text.split('\n')) {
      if (!line.trim()) {
        at += (recent ? 1 : 14 + next() * 30) * MINUTE;
        continue;
      }
      if (line.startsWith('~')) {
        const who = line.slice(1);
        room = who;
        if (!rooms.some((r) => r.id === who))
          rooms.push(directRoom(who.split(','), rooms.length));
        continue;
      }
      const day = /^@(\d+) (\d+):(\d+)$/.exec(line);
      if (day) {
        at = new Date(2026, 4, 14 - Number(day[1]), Number(day[2]), Number(day[3])).getTime();
        recent = false;
        continue;
      }
      const ago = /^!-(\d+)$/.exec(line);
      if (ago) {
        at = SAMPLE_NOW - Number(ago[1]) * MINUTE;
        recent = true;
        continue;
      }
      const said = LINE.exec(line);
      if (!said) {
        // A line without a name continues the message above it.
        const last = messages.at(-1);
        if (last) last.body += `\n${line}`;
        continue;
      }
      const [, author, label, answers, rest] = said as unknown as string[];
      if (!known.has(author!)) throw new Error(`Nobody is called "${author}": ${line}`);
      const id = `sample-${messages.length}`;
      if (label) labels.set(label, id);
      const { body, photo, poll, reactions } = readExtras(rest!, author!, cast, next);
      const mentions = mentionsIn(body);
      const parent = answers ? labels.get(answers) : undefined;
      if (answers && !parent) throw new Error(`No message is labeled "${answers}": ${line}`);
      messages.push({
        id, room, seq: 0, author: author!, body, at,
        replyTo: parent,
        replies: 0,
        names: mentions,
        photos: photo ? [photo] : [],
        poll,
        reactions
      });
      at += recent ? (20 + next() * 60) * 1000 : (0.4 + next() * 2.6) * MINUTE;
    }
  }

  messages.sort((a, b) => a.at - b.at);
  const byId = new Map(messages.map((m) => [m.id, m]));
  for (const room of rooms) {
    const inside = messages.filter((m) => m.room === room.id);
    inside.forEach((m, i) => {
      m.seq = i + 1;
      if (m.at > SAMPLE_NOW - 20_000) m.at = SAMPLE_NOW - 20_000;
      const parent = m.replyTo ? byId.get(m.replyTo) : undefined;
      if (parent) {
        parent.replies += 1;
        if (parent.author !== m.author && !m.names.includes(parent.author))
          m.names = [...m.names, parent.author];
      }
    });
    const waiting = inside.filter((m) => m.at > LAST_LOOK && m.author !== 'you');
    room.lastSeq = inside.length;
    room.lastAt = inside.at(-1)?.at ?? 0;
    room.hour = inside.filter((m) => m.at > SAMPLE_NOW - HOUR).map((m) => m.at);
    room.readSeq = inside.filter((m) => m.at <= LAST_LOOK).length;
    room.unread = waiting.length;
    room.named = waiting.filter((m) => m.names.includes('you')).length;
  }
  placePeople(cast, messages);
  // 2 messages that a host has pinned.
  for (const m of messages)
    if (m.poll || m.body.startsWith('Bike day is next')) m.pinned = true;
  return { me: 'you', people: cast, rooms, messages };
}

function directRoom(others: string[], position: number): Room {
  return {
    id: others.join(','),
    slug: `with-${others.join('-')}`,
    kind: 'direct',
    name: '', about: '', house: 'porch',
    position: 100 + position,
    people: ['you', ...others],
    lastSeq: 0, lastAt: 0, hour: [], readSeq: 0, readAt: LAST_LOOK,
    unread: 0, named: 0, notify: 'all'
  };
}

function readExtras(rest: string, author: string, cast: Person[], next: () => number) {
  let body = rest;
  const reactions: Record<string, string[]> = {};
  const marks = / ?::(.+)$/.exec(body);
  if (marks) {
    body = body.slice(0, marks.index);
    for (const mark of marks[1]!.split(' ')) {
      const found = /^(\D+)(\d+)$/.exec(mark);
      if (!found || !config.reactions.includes(found[1]!)) continue;
      const crowd = cast.filter((p) => p.id !== author && p.id !== 'you');
      const start = Math.floor(next() * crowd.length);
      const who = Array.from({ length: Math.min(Number(found[2]), crowd.length) },
        (_, i) => crowd[(start + i * 7) % crowd.length]!.id);
      if (who.length) reactions[found[1]!] = [...new Set(who)];
    }
  }
  let photo: Photo | undefined;
  body = body.replace(/ ?\[\[([\w-]+)\]\]/, (_, name: string) => {
    photo = samplePhotos[name];
    if (!photo) throw new Error(`No photo is called "${name}"`);
    return '';
  });
  let poll: Message['poll'];
  body = body.replace(/ ?\{poll:(\w+)\}/, (_, name: string) => {
    const found = samplePolls[name]!;
    const crowd = cast.filter((p) => p.id !== 'you');
    poll = {
      question: found.question,
      multi: true,
      options: found.options.map((o) => o.text),
      votes: found.options.map((o, i) =>
        [...new Set(Array.from({ length: o.votes }, (_vote, n) => crowd[(n * 5 + i * 11) % crowd.length]!.id))]
      )
    };
    return '';
  });
  body = body.replace(/@([a-z]{2,4})\b/g, (whole, id: string) =>
    cast.some((p) => p.id === id) ? `<@${id}>` : whole
  );
  return { body, photo, poll, reactions };
}

/** People who spoke in the last hour are around, in the room they spoke in. */
function placePeople(cast: Person[], messages: Message[]) {
  for (const m of messages)
    if (m.at > SAMPLE_NOW - 45 * MINUTE) {
      const person = cast.find((p) => p.id === m.author)!;
      person.here = true;
      person.room = m.room;
    }
  // A few more are reading, not talking.
  for (const [id, room] of [['cat', 'front-porch'], ['ing', 'front-porch'], ['lou', 'front-porch'], ['hel', 'kitchen'], ['sof', 'lost-and-found'], ['ola', null], ['jo', null]] as const) {
    const person = cast.find((p) => p.id === id)!;
    person.here = true;
    person.room = room;
  }
  const you = cast.find((p) => p.id === 'you')!;
  you.here = true;
}

export { sampleName };
