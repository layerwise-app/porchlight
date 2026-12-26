import type { Backend } from '~/client/backend';
import { config } from '~/porchlight.config';
import type { ActionName, Input, Output } from '~/server/actions';
import { countMessage, gapsBetween, whatMattered } from '~/shared/counting';
import { findable, partsOf, rank } from '~/shared/find';
import { cleanBody, mentionsIn, plain } from '~/shared/text';
import { MINUTE } from '~/shared/time';
import {
  PorchError,
  type Change,
  type Digest,
  type Message,
  type Notify,
  type PageOfMessages,
  type Photo,
  type SelfState
} from '~/shared/types';
import { buildSample, SAMPLE_NOW } from './build';
import { arrivals, repliesTo } from './replies';

/**
 * The sample community, kept in this page and nowhere else. It answers the same
 * questions as the server, makes no requests, and forgets everything when the
 * page closes.
 */
export function createSample(): Backend {
  const started = Date.now();
  const now = () => SAMPLE_NOW + (Date.now() - started);
  const data = buildSample();
  const me = data.people.find((p) => p.id === data.me)!;
  const messages = new Map(data.messages.map((m) => [m.id, m]));
  const saved = new Set<string>();
  const muted = new Set<string>();
  const photos = new Map<string, Photo>();
  let mentionEmails = true;
  let queue: Change[] = [];
  let asked = 0;

  const need = (id: string) => {
    const room = data.rooms.find((r) => r.id === id || r.slug === id);
    if (!room) throw new PorchError('not-found', 'That room is not here.');
    return room;
  };
  const needMessage = (id: string) => {
    const m = messages.get(id);
    if (!m) throw new PorchError('not-found', 'That message is not here.');
    return m;
  };
  const inRoom = (id: string) =>
    [...messages.values()].filter((m) => m.room === id).sort((a, b) => a.seq - b.seq);

  const put = (m: Message) => {
    messages.set(m.id, m);
    return m;
  };
  const update = (id: string, change: Partial<Message>) =>
    put({ ...needMessage(id), ...change });

  function post(input: Partial<Message> & Pick<Message, 'id' | 'room' | 'author' | 'body'>) {
    const room = need(input.room);
    const parent = input.replyTo ? needMessage(input.replyTo) : undefined;
    const root = parent?.replyTo ? needMessage(parent.replyTo) : parent;
    const names = new Set(mentionsIn(input.body));
    if (root) names.add(root.author);
    names.delete(input.author);
    room.lastSeq += 1;
    room.lastAt = now();
    room.hour = [...room.hour, room.lastAt];
    const m = put({
      photos: [], reactions: {}, replies: 0,
      ...input,
      replyTo: root?.id,
      seq: room.lastSeq,
      at: room.lastAt,
      names: [...names]
    });
    if (root) queue.push({ k: 'message', m: update(root.id, { replies: root.replies + 1 }) });
    if (input.author !== me.id && m.seq > room.readSeq) {
      room.unread += 1;
      if (names.has(me.id)) room.named += 1;
    }
    return m;
  }

  // --- Neighbors ---------------------------------------------------------

  const move = (id: string, room: string | null) => {
    const p = data.people.find((x) => x.id === id)!;
    if (p.here && p.room === room) return;
    p.here = true;
    p.room = room;
    queue.push({ k: 'here', id, here: true, room });
  };
  const neighborSays = (room: string, who: string, text: string, after: number) => {
    const direct = need(room).kind === 'direct';
    setTimeout(() => {
      if (!direct) move(who, room);
      queue.push({ k: 'typing', id: who, room });
    }, after);
    setTimeout(
      () =>
        queue.push({
          k: 'message',
          m: post({ id: crypto.randomUUID(), room, author: who, body: text })
        }),
      after + 1600 + Math.min(3000, text.length * 45)
    );
  };
  const answer = (m: Message) => {
    const room = need(m.room);
    const others = (room.people ?? []).filter((id) => id !== me.id);
    repliesTo(room.id, plain(m.body, () => undefined), others).forEach((line, i) =>
      neighborSays(room.id, line.who, line.text, 1400 + i * 4200)
    );
    asked += 1;
    if (asked % 2 === 1 && room.kind === 'open')
      setTimeout(() => {
        if (needMessage(m.id).removed) return;
        const who = ['hel', 'wil', 'ola'][asked % 3]!;
        const { reactions } = needMessage(m.id);
        queue.push({
          k: 'message',
          m: update(m.id, { reactions: { ...reactions, '❤️': [...(reactions['❤️'] ?? []), who] } })
        });
      }, 5200);
  };
  for (const a of arrivals) neighborSays(a.room, a.who, a.text, a.at * 1000);

  // --- Reading -------------------------------------------------------------

  const count = (id: string) => {
    const room = need(id);
    const left = inRoom(id).filter((m) => m.seq > room.readSeq && m.author !== me.id && !m.removed);
    room.unread = left.length;
    room.named = left.filter((m) => m.names.includes(me.id)).length;
  };
  const selfState = (): SelfState => ({
    reads: Object.fromEntries(
      data.rooms.map((r) => [
        r.id,
        { seq: r.readSeq, at: r.readAt, unread: r.unread, named: r.named, notify: r.notify }
      ])
    ),
    saved: [...saved],
    muted: [...muted]
  });
  const page = (all: Message[], shown: Message[], gaps: PageOfMessages['gaps'] = []): PageOfMessages => {
    const here = new Set(shown.map((m) => m.id));
    const margin = shown.flatMap((m) => {
      const parent = m.replyTo && !here.has(m.replyTo) ? [needMessage(m.replyTo)] : [];
      const replies = m.replies
        ? all.filter((x) => x.replyTo === m.id && !x.removed).slice(-3).filter((x) => !here.has(x.id))
        : [];
      return [...parent, ...replies];
    });
    return {
      messages: shown,
      margin,
      gaps,
      older: (shown[0]?.seq ?? 1) > 1,
      newer: (shown.at(-1)?.seq ?? 0) < (all.at(-1)?.seq ?? 0) && !gaps.some((g) => g.before > all.at(-1)!.seq)
    };
  };
  const { top, minScore, minMessages, hoursAway } = config.catchUp;

  const answers: { [K in ActionName]?: (input: Input<K>) => Output<K> } = {
    boot: () => ({
      me: { id: me.id, name: me.name, role: me.role, about: me.about, email: 'robin@example.com', emailConfirmed: true, mentionEmails },
      people: data.people,
      rooms: data.rooms.map((r) => ({ ...r })),
      saved: [...saved],
      muted: [...muted],
      cursor: 'sample',
      now: now(),
      reports: 0
    }),
    sync: ({ room }) => {
      const p = data.people.find((x) => x.id === me.id)!;
      if (p.room !== room) {
        p.room = room;
        queue.push({ k: 'here', id: me.id, here: true, room });
      }
      const changes = queue;
      queue = [];
      return { cursor: 'sample', changes, now: now() };
    },
    open: ({ room: id, message, whole }) => {
      const room = need(id);
      const all = inRoom(room.id);
      const { readSeq } = room;
      if (message) {
        const at = all.findIndex((m) => m.id === message);
        if (at < 0) throw new PorchError('not-found', 'That message is not here.');
        return { ...page(all, all.slice(Math.max(0, at - 30), at + 40)), readSeq, target: message };
      }
      const fresh = all.filter((m) => m.seq > readSeq);
      if (!whole && fresh.length >= minMessages && now() - room.readAt > hoursAway * 60 * MINUTE) {
        const kept = new Set(
          whatMattered(fresh.map((m) => countMessage(m, me.id)), me.id, { top, minScore }).map((m) => m.seq)
        );
        for (const m of fresh.slice(-2)) kept.add(m.seq);
        return {
          ...page(
            all,
            [...all.filter((m) => m.seq <= readSeq).slice(-6), ...fresh.filter((m) => kept.has(m.seq))],
            gapsBetween(fresh, kept, readSeq)
          ),
          readSeq,
          since: room.readAt
        };
      }
      const from = fresh.length ? Math.max(0, readSeq - 20) : Math.max(0, all.length - 60);
      return { ...page(all, all.slice(from, from + 80)), readSeq };
    },
    more: ({ room, after, before }) => {
      const all = inRoom(need(room).id);
      const list = all.filter((m) => m.seq > (after ?? 0) && m.seq < (before ?? Infinity));
      if (after !== undefined && before !== undefined) return page(all, list);
      return page(all, after === undefined ? list.slice(-60) : list.slice(0, 60));
    },
    thread: ({ id }) => {
      const m = needMessage(id);
      const root = m.replyTo ? needMessage(m.replyTo) : m;
      return [root, ...inRoom(root.room).filter((x) => x.replyTo === root.id)];
    },
    digest: (): Digest => {
      const all = data.rooms
        .filter((r) => r.notify !== 'nothing')
        .flatMap((r) => inRoom(r.id).filter((m) => m.seq > r.readSeq));
      const picked = whatMattered(all.map((m) => countMessage(m, me.id)), me.id, { top, minScore }).slice(0, 12);
      return {
        since: Math.max(...data.rooms.map((r) => r.readAt)),
        items: picked
          .map((p) => ({ m: needMessage(p.id), why: p.why }))
          .sort((a, b) => b.m.at - a.m.at),
        rest: all.filter((m) => m.author !== me.id).length - picked.length
      };
    },
    send: (input) => {
      const body = cleanBody(input.body);
      if (!body && !input.photos?.length && !input.poll) throw new PorchError('invalid', 'Write something first.');
      const m = post({
        id: input.id,
        room: need(input.room).id,
        author: me.id,
        body,
        replyTo: input.replyTo,
        photos: (input.photos ?? []).flatMap((p) => {
          const found = photos.get(p.id);
          return found ? [{ ...found, alt: p.alt }] : [];
        }),
        poll: input.poll && { ...input.poll, votes: input.poll.options.map(() => []) }
      });
      answer(m);
      return m;
    },
    edit: ({ id, body }) => update(id, { body: cleanBody(body), editedAt: now() }),
    remove: ({ id }) =>
      update(id, { body: '', removed: 'author', photos: [], poll: undefined, reactions: {}, names: [], pinned: undefined }),
    react: ({ id, emoji, on }) => {
      const reactions = { ...needMessage(id).reactions };
      const who = (reactions[emoji] ?? []).filter((x) => x !== me.id);
      if (on) who.push(me.id);
      if (who.length) reactions[emoji] = who;
      else delete reactions[emoji];
      return update(id, { reactions });
    },
    vote: ({ id, choices }) => {
      const { poll } = needMessage(id);
      if (!poll) throw new PorchError('not-found', 'That poll is not here.');
      return update(id, {
        poll: {
          ...poll,
          votes: poll.votes.map((who, i) => [
            ...who.filter((x) => x !== me.id),
            ...(choices.includes(i) ? [me.id] : [])
          ])
        }
      });
    },
    pin: ({ id, on }) => {
      if (need(needMessage(id).room).kind === 'open')
        throw new PorchError('forbidden', 'Hosts pin messages in open rooms.');
      return update(id, { pinned: on || undefined });
    },
    pinned: ({ room }) => inRoom(need(room).id).filter((m) => m.pinned).reverse(),
    save: ({ id, on }) => {
      if (on) saved.add(id);
      else saved.delete(id);
      return { ok: true };
    },
    saved: () => [...saved].reverse().flatMap((id) => messages.get(id) ?? []),
    markRead: ({ room: id, seq, unread }) => {
      const room = need(id);
      room.readSeq = unread ? seq : Math.max(room.readSeq, seq);
      room.readAt = now();
      count(room.id);
      if (unread) queue.push({ k: 'self', s: selfState() });
      return { ok: true };
    },
    notify: ({ room, notify }) => {
      need(room).notify = notify as Notify;
      return { ok: true };
    },
    search: ({ words, from, room, since, until, skip = 0 }) => {
      const parts = partsOf(words);
      if (!parts.length && (words.trim() || (!from && !since && !until))) return { messages: [], more: false };
      const nameOf = (id: string) => data.people.find((p) => p.id === id)?.name;
      const found = [...messages.values()]
        .flatMap((m) => {
          if (m.removed || (from && m.author !== from) || (room && m.room !== room)) return [];
          if ((since && m.at < since) || (until && m.at > until)) return [];
          const text = [plain(m.body, nameOf), m.poll?.question, ...(m.poll?.options ?? [])].join(' ');
          const place = rank(findable(text), parts);
          return place ? [{ m, place }] : [];
        })
        .sort((a, b) => b.place - a.place || b.m.at - a.m.at)
        .map(({ m }) => m);
      return { messages: found.slice(skip, skip + 30), more: found.length > skip + 30 };
    },
    report: () => ({ ok: true }),
    mute: ({ id, on }) => {
      if (on) muted.add(id);
      else muted.delete(id);
      return { ok: true };
    },
    direct: ({ people }) => {
      const key = [me.id, ...people].sort().join(',');
      const found = data.rooms.find((r) => r.kind === 'direct' && [...r.people!].sort().join(',') === key);
      if (found) return { ...found };
      const id = people.join(',');
      const room = {
        ...need('front-porch'),
        id, slug: `with-${people.join('-')}`, kind: 'direct' as const, name: '', about: '',
        people: [me.id, ...people], position: 200, lastSeq: 0, lastAt: 0, hour: [],
        readSeq: 0, readAt: now(), unread: 0, named: 0, notify: 'all' as const
      };
      data.rooms.push(room);
      return { ...room };
    },
    profile: (input) => {
      me.name = input.name.trim() || me.name;
      me.about = input.about;
      ({ mentionEmails } = input);
      queue.push({ k: 'person', p: { ...me } });
      return { id: me.id, name: me.name, role: me.role, about: me.about, email: 'robin@example.com', emailConfirmed: true, mentionEmails };
    }
  };

  return {
    sample: true,
    now,
    async ask(name, input) {
      const run = answers[name] as ((i: unknown) => unknown) | undefined;
      if (!run) throw new PorchError('forbidden', 'This part is not in the sample.');
      // A copy, so the page can never change the sample by accident.
      return structuredClone(run(input)) as Output<typeof name>;
    },
    async sendPhoto({ id, width, height, file }) {
      photos.set(id, { id, width, height, alt: '', src: URL.createObjectURL(file) });
    }
  };
}
