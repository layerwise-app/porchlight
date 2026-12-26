import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { member, room, roomMember, session } from '~/db/schema';
import { PorchError } from '~/shared/types';
import { inList, openCursor, sha256, sign, type Ctx } from './context';
import { tally } from '~/db/schema';

export type Self = typeof member.$inferSelect;
export type RoomRow = typeof room.$inferSelect;

/**
 * Who is asking. Runs before every action, on every request, so a person who
 * was paused or removed is stopped by their next request. 1 query, 2 rows.
 */
export async function findSelf(ctx: Ctx): Promise<Self> {
  if (!ctx.sessionToken) throw new PorchError('signed-out', 'Sign in first.');
  const [row] = await ctx.db
    .select({ expiresAt: session.expiresAt, self: member })
    .from(session)
    .innerJoin(member, eq(member.id, session.userId))
    .where(eq(session.token, ctx.sessionToken))
    .limit(1);
  if (!row || row.expiresAt.getTime() <= ctx.now())
    throw new PorchError('signed-out', 'Sign in first.');
  return allowed(ctx, row.self);
}

/** Seconds a sealed cursor may stand in for the session row. */
const TRUST_CURSOR = 45;

export const sessionMark = async (ctx: Ctx) =>
  (await sha256(ctx.sessionToken ?? '')).slice(0, 16);

/**
 * The same check for the request that repeats all day. The cursor is encrypted
 * by this server for 1 person and 1 session, so within 45 seconds of a full
 * check it saves reading the session row. Membership is still read every time.
 */
export async function findSelfByCursor(ctx: Ctx, text: string): Promise<Self> {
  const cursor = ctx.sessionToken ? await openCursor(ctx, text) : null;
  if (
    !cursor ||
    ctx.now() - cursor.checked > TRUST_CURSOR * 1000 ||
    cursor.session !== (await sessionMark(ctx))
  )
    return findSelf(ctx);
  const [self] = await ctx.db
    .select()
    .from(member)
    .where(eq(member.id, cursor.id));
  if (!self) throw new PorchError('signed-out', 'Sign in first.');
  ctx.checkedAt = cursor.checked;
  return allowed(ctx, self);
}

function allowed(ctx: Ctx, self: Self): Self {
  if (self.removedAt || self.leftAt)
    throw new PorchError('removed', 'You are no longer a member here.');
  if (self.pausedUntil > ctx.now())
    throw new PorchError(
      'paused',
      'A host paused you for now.',
      self.pausedUntil
    );
  return self;
}

/** Open rooms, plus private ones this person is in. */
export const mayRead = (memberId: string) =>
  and(
    isNull(room.closedAt),
    or(
      eq(room.kind, 'open'),
      sql`exists (select 1 from ${roomMember} where ${roomMember.roomId} = ${room.id} and ${roomMember.memberId} = ${memberId})`
    )
  );

export async function readableRooms(ctx: Ctx, memberId: string) {
  return ctx.db
    .select()
    .from(room)
    .where(mayRead(memberId))
    .orderBy(room.position, room.createdAt);
}

/** The ids in `ids` this person may read. */
export async function readableOf(
  ctx: Ctx,
  memberId: string,
  ids: Iterable<string>
): Promise<Map<string, RoomRow>> {
  const list = [...new Set(ids)];
  if (!list.length) return new Map();
  const rows = await ctx.db
    .select()
    .from(room)
    .where(and(inList(room.id, list), mayRead(memberId)));
  return new Map(rows.map((r) => [r.id, r]));
}

/** A room outside your reach and a room that does not exist look the same. */
export async function needRoom(
  ctx: Ctx,
  memberId: string,
  roomId: string
): Promise<RoomRow> {
  const [row] = await ctx.db
    .select()
    .from(room)
    .where(and(eq(room.id, roomId), mayRead(memberId)))
    .limit(1);
  if (!row) throw new PorchError('not-found', 'That room is not here.');
  return row;
}

export const isHost = (self: Pick<Self, 'role'>) => self.role !== 'member';

/** Counts 1 use of a limit and says whether it was allowed. */
export async function take(
  ctx: Ctx,
  what: string,
  limit: number,
  windowMs: number
): Promise<boolean> {
  const now = ctx.now();
  const key = await sign(ctx, `limit:${what}`);
  const [row] = await ctx.db
    .insert(tally)
    .values({ key, count: 1, expiresAt: now + windowMs })
    .onConflictDoUpdate({
      target: tally.key,
      set: {
        count: sql`case when ${tally.expiresAt} <= ${now} then 1 else ${tally.count} + 1 end`,
        expiresAt: sql`case when ${tally.expiresAt} <= ${now} then ${now + windowMs} else ${tally.expiresAt} end`
      }
    })
    .returning({ count: tally.count });
  return (row?.count ?? 1) <= limit;
}

/** Active members among `ids` who can read this room. */
export async function peopleWhoRead(
  ctx: Ctx,
  target: RoomRow,
  ids: string[]
): Promise<string[]> {
  if (!ids.length) return [];
  const rows = await ctx.db
    .select({ id: member.id })
    .from(member)
    .where(
      and(
        inArray(member.id, ids.slice(0, 50)),
        isNull(member.removedAt),
        isNull(member.leftAt),
        target.kind === 'open'
          ? undefined
          : sql`exists (select 1 from ${roomMember} where ${roomMember.roomId} = ${target.id} and ${roomMember.memberId} = ${member.id})`
      )
    );
  return rows.map((r) => r.id);
}
