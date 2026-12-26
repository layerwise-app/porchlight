import type { Gap, Message } from './types';

/**
 * Catch up is made by counting. A message is kept when it names you or answers
 * you, when it has a photo or a poll, or when it is among the messages with the
 * most replies and reactions. Nothing here reads what a message means.
 */

export type Rules = { top: number; minScore: number };

/** Everything the rules look at, so the server can count without reading text. */
export type Counted = {
  id: string;
  seq: number;
  author: string;
  replies: number;
  reacts: number;
  namesMe: boolean;
  hasPhoto: boolean;
  isReply: boolean;
  removed: boolean;
};

export const score = (m: { replies: number; reacts: number }) =>
  m.replies + m.reacts;

export function reasons(m: Counted, me: string, ranked: Set<string>): string[] {
  if (m.removed || m.author === me) return [];
  const why: string[] = [];
  if (m.namesMe) why.push('names you');
  if (m.hasPhoto) why.push('photo');
  if (ranked.has(m.id)) {
    const parts = [];
    if (m.replies) parts.push(m.replies === 1 ? '1 reply' : `${m.replies} replies`);
    if (m.reacts)
      parts.push(m.reacts === 1 ? '1 reaction' : `${m.reacts} reactions`);
    why.push(parts.join(', '));
  }
  return why;
}

export function rank(list: Counted[], rules: Rules): Set<string> {
  return new Set(
    list
      .filter((m) => !m.removed && score(m) >= rules.minScore)
      .sort((a, b) => score(b) - score(a) || b.seq - a.seq)
      .slice(0, rules.top)
      .map((m) => m.id)
  );
}

export function whatMattered(list: Counted[], me: string, rules: Rules) {
  const ranked = rank(list, rules);
  return list.flatMap((m) => {
    const why = reasons(m, me, ranked);
    return why.length ? [{ ...m, why }] : [];
  });
}

/** The runs of messages between the ones that were kept. */
export function gapsBetween(
  all: { seq: number }[],
  kept: Set<number>,
  readSeq: number
): Gap[] {
  const gaps: Gap[] = [];
  let after = readSeq;
  let count = 0;
  for (const m of all) {
    if (kept.has(m.seq)) {
      if (count) gaps.push({ after, before: m.seq, count });
      after = m.seq;
      count = 0;
    } else count += 1;
  }
  if (count) gaps.push({ after, before: all.at(-1)!.seq + 1, count });
  return gaps;
}

export function countMessage(m: Message, me: string): Counted {
  return {
    id: m.id,
    seq: m.seq,
    author: m.author,
    replies: m.replies,
    reacts: Object.values(m.reactions).reduce((n, who) => n + who.length, 0),
    namesMe: m.names.includes(me),
    hasPhoto: m.photos.length > 0 || Boolean(m.poll),
    isReply: Boolean(m.replyTo),
    removed: Boolean(m.removed)
  };
}
