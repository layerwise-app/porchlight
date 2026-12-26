import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import {
  attachment,
  member,
  message,
  mute,
  poll,
  pollVote,
  reaction,
  read,
  room,
  roomMember,
  saved
} from '~/db/schema';
import type { HouseKey } from '~/porchlight.config';
import type { Message, Notify, Person, Room, SelfState } from '~/shared/types';
import { HOUR } from '~/shared/time';
import { inList, type Ctx } from './context';
import { readableRooms, type RoomRow, type Self } from './guard';

export type MessageRow = typeof message.$inferSelect;

/** Rows to what a screen shows. Side tables are read only when needed. */
export async function messageViews(
  ctx: Ctx,
  rows: MessageRow[]
): Promise<Message[]> {
  const reacted = rows.filter((r) => r.reactCount > 0).map((r) => r.id);
  const withPhotos = rows.filter((r) => r.photoCount > 0).map((r) => r.id);
  const withPoll = rows.filter((r) => r.hasPoll).map((r) => r.id);
  const [reactions, photos, polls, votes] = await Promise.all([
    reacted.length
      ? ctx.db
          .select()
          .from(reaction)
          .where(inList(reaction.messageId, reacted))
          .orderBy(asc(reaction.createdAt), asc(reaction.memberId))
      : [],
    withPhotos.length
      ? ctx.db
          .select()
          .from(attachment)
          .where(inList(attachment.messageId, withPhotos))
          .orderBy(asc(attachment.position))
      : [],
    withPoll.length
      ? ctx.db.select().from(poll).where(inList(poll.messageId, withPoll))
      : [],
    withPoll.length
      ? ctx.db
          .select()
          .from(pollVote)
          .where(inList(pollVote.messageId, withPoll))
      : []
  ]);
  return rows.map((r) => {
    const mine = polls.find((p) => p.messageId === r.id);
    const by: Record<string, string[]> = {};
    for (const x of reactions)
      if (x.messageId === r.id) (by[x.emoji] ??= []).push(x.memberId);
    return {
      id: r.id,
      room: r.roomId,
      seq: r.seq,
      author: r.authorId,
      body: r.body,
      at: r.createdAt,
      editedAt: r.editedAt ?? undefined,
      removed: r.removed ?? undefined,
      replyTo: r.replyTo ?? undefined,
      replies: r.replyCount,
      names: r.names,
      photos: photos
        .filter((p) => p.messageId === r.id)
        .map(({ id, width, height, alt }) => ({ id, width, height, alt })),
      poll: mine && {
        question: mine.question,
        multi: mine.multi,
        options: mine.options,
        votes: mine.options.map((_, i) =>
          votes
            .filter((v) => v.messageId === r.id && v.choice === i)
            .map((v) => v.memberId)
        )
      },
      reactions: by,
      pinned: r.pinnedAt ? true : undefined
    };
  });
}

export function personView(
  ctx: Ctx,
  p: Self,
  visibleRooms: { has(id: string): boolean }
): Person {
  const gone = Boolean(p.removedAt || p.leftAt);
  const here =
    !gone && p.hereAt > ctx.now() - ctx.config.polling.goneAfter * 1000;
  return {
    id: p.id,
    name: p.name,
    role: p.role,
    about: p.about,
    joinedAt: p.joinedAt,
    here,
    room: here && p.hereRoom && visibleRooms.has(p.hereRoom) ? p.hereRoom : null,
    ...(gone ? { gone: true } : {})
  };
}

export async function people(ctx: Ctx, visible: { has(id: string): boolean }) {
  const rows = await ctx.db.select().from(member).orderBy(asc(member.name));
  return rows.map((p) => personView(ctx, p, visible));
}

const MANY = 100;

export const defaultNotify = (kind: RoomRow['kind']): Notify =>
  kind === 'direct' ? 'all' : 'mentions';

/** Unread counts for each room, stopping at 100, with 2 index ranges each. */
async function unreadFor(
  ctx: Ctx,
  me: string,
  list: { r: string; s: number }[]
) {
  if (!list.length) return new Map<string, { unread: number; named: number }>();
  const rows = await ctx.db.all<{ r: string; unread: number; named: number }>(sql`
    select j.value ->> 'r' as r,
      (select count(*) from (
        select 1 from message m
        where m.room_id = j.value ->> 'r' and m.seq > j.value ->> 's'
          and m.author_id <> ${me} and m.removed is null
        limit ${MANY})) as unread,
      (select count(*) from (
        select 1 from mention x
        where x.member_id = ${me} and x.room_id = j.value ->> 'r'
          and x.seq > j.value ->> 's'
        limit ${MANY})) as named
    from json_each(${JSON.stringify(list)}) j`);
  return new Map(rows.map((x) => [x.r, x]));
}

export async function roomViews(
  ctx: Ctx,
  self: Self,
  rows: RoomRow[]
): Promise<Room[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const closed = rows.filter((r) => r.kind !== 'open').map((r) => r.id);
  const [reads, inside, hour] = await Promise.all([
    ctx.db.select().from(read).where(eq(read.memberId, self.id)),
    closed.length
      ? ctx.db.select().from(roomMember).where(inList(roomMember.roomId, closed))
      : [],
    ctx.db
      .select({ roomId: message.roomId, at: message.createdAt })
      .from(message)
      .where(
        and(
          inList(message.roomId, ids),
          gt(message.createdAt, ctx.now() - HOUR),
          isNull(message.removed)
        )
      )
  ]);
  const readOf = new Map(reads.map((r) => [r.roomId, r]));
  const counts = await unreadFor(
    ctx,
    self.id,
    rows.map((r) => ({ r: r.id, s: readOf.get(r.id)?.seq ?? 0 }))
  );
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    kind: r.kind,
    name: r.name,
    about: r.about,
    house: r.house as HouseKey,
    position: r.position,
    ...(r.kind === 'open'
      ? {}
      : {
          people: inside.filter((x) => x.roomId === r.id).map((x) => x.memberId)
        }),
    lastSeq: r.lastSeq,
    lastAt: r.lastAt,
    hour: hour.filter((h) => h.roomId === r.id).map((h) => h.at),
    readSeq: readOf.get(r.id)?.seq ?? 0,
    readAt: readOf.get(r.id)?.at ?? 0,
    unread: counts.get(r.id)?.unread ?? 0,
    named: counts.get(r.id)?.named ?? 0,
    notify: readOf.get(r.id)?.notify ?? defaultNotify(r.kind)
  }));
}

export async function selfState(ctx: Ctx, self: Self): Promise<SelfState> {
  const rooms = await readableRooms(ctx, self.id);
  const [reads, savedRows, mutedRows] = await Promise.all([
    ctx.db.select().from(read).where(eq(read.memberId, self.id)),
    ctx.db
      .select({ id: saved.messageId })
      .from(saved)
      .where(eq(saved.memberId, self.id)),
    ctx.db.select({ id: mute.mutedId }).from(mute).where(eq(mute.memberId, self.id))
  ]);
  const readOf = new Map(reads.map((r) => [r.roomId, r]));
  const counts = await unreadFor(
    ctx,
    self.id,
    rooms.map((r) => ({ r: r.id, s: readOf.get(r.id)?.seq ?? 0 }))
  );
  return {
    reads: Object.fromEntries(
      rooms.map((r) => [
        r.id,
        {
          seq: readOf.get(r.id)?.seq ?? 0,
          at: readOf.get(r.id)?.at ?? 0,
          unread: counts.get(r.id)?.unread ?? 0,
          named: counts.get(r.id)?.named ?? 0,
          notify: readOf.get(r.id)?.notify ?? defaultNotify(r.kind)
        }
      ])
    ),
    saved: savedRows.map((r) => r.id),
    muted: mutedRows.map((r) => r.id)
  };
}

export const bumpSelf = (ctx: Ctx, id: string) =>
  ctx.db
    .update(member)
    .set({ selfVersion: sql`${member.selfVersion} + 1` })
    .where(eq(member.id, id));

export { room };
