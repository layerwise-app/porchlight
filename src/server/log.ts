import { and, asc, gt, isNull, lt, or, eq, sql } from 'drizzle-orm';
import { change, member, message, report, tally } from '~/db/schema';
import { HOUR } from '~/shared/time';
import type { Change, SyncAnswer } from '~/shared/types';
import { inList, openCursor, sealCursor, type Ctx } from './context';
import { isHost, needRoom, readableOf, sessionMark, type Self } from './guard';
import { messageViews, personView, roomViews, selfState } from './views';

type Entry = typeof change.$inferInsert;

export const log = (ctx: Ctx, entry: Omit<Entry, 'seq' | 'createdAt'>) =>
  ctx.db
    .insert(change)
    .values({ ...entry, createdAt: ctx.now() })
    .onConflictDoNothing();

export async function startCursor(ctx: Ctx, self: Self): Promise<string> {
  const [last] = await ctx.db
    .select({ seq: sql<number>`coalesce(max(${change.seq}), 0)` })
    .from(change);
  // The table may have been cleared, but its numbering never starts again.
  const seq = last?.seq || (await lastIssued(ctx));
  return sealFor(ctx, self, seq);
}

const sealFor = async (ctx: Ctx, self: Self, seq: number) =>
  sealCursor(ctx, {
    seq,
    at: ctx.now(),
    self: self.selfVersion,
    id: self.id,
    session: await sessionMark(ctx),
    checked: ctx.checkedAt ?? ctx.now()
  });

async function lastIssued(ctx: Ctx) {
  const [row] = await ctx.db.all<{ seq: number }>(
    sql`select seq from sqlite_sequence where name = 'change'`
  );
  return row?.seq ?? 0;
}

/**
 * Everything new since a cursor, across all rooms. When nothing is new this
 * costs the guard's query and 1 range on the log's primary key.
 */
export async function sync(
  ctx: Ctx,
  self: Self,
  input: {
    cursor: string;
    room: string | null;
    typing?: boolean;
    /** Nothing moved on this device since it last asked. */
    still?: boolean;
  }
): Promise<SyncAnswer> {
  const now = ctx.now();
  const cursor = await openCursor(ctx, input.cursor);
  const { logHours, changesPerAnswer } = ctx.config.limits;
  if (
    !cursor ||
    cursor.id !== self.id ||
    now - cursor.at > logHours * HOUR
  )
    return { cursor: '', changes: [], reset: true, now };

  // With 2 devices open, you are where you last walked in. The other device
  // must not pull you back each time it asks.
  const stays =
    input.still &&
    !input.typing &&
    self.hereAt > now - ctx.config.polling.goneAfter * 1000;
  await touch(ctx, self, stays ? self.hereRoom : input.room, Boolean(input.typing));

  const rows = await ctx.db
    .select()
    .from(change)
    .where(
      and(
        gt(change.seq, cursor.seq),
        or(isNull(change.toId), eq(change.toId, self.id))
      )
    )
    .orderBy(asc(change.seq))
    .limit(changesPerAnswer + 1);
  if (rows.length > changesPerAnswer)
    return { cursor: '', changes: [], reset: true, now };

  const changes = rows.length ? await readChanges(ctx, self, rows) : [];
  if (self.selfVersion !== cursor.self)
    changes.push({ k: 'self', s: await selfState(ctx, self) });

  return {
    cursor: await sealFor(ctx, self, rows.at(-1)?.seq ?? cursor.seq),
    changes,
    now
  };
}

async function readChanges(
  ctx: Ctx,
  self: Self,
  rows: (typeof change.$inferSelect)[]
): Promise<Change[]> {
  const others = rows.filter(
    (r) => !((r.kind === 'here' || r.kind === 'typing') && r.refId === self.id)
  );
  const visible = await readableOf(
    ctx,
    self.id,
    others.flatMap((r) => (r.roomId ? [r.roomId] : []))
  );
  const out: Change[] = [];

  const messageIds = new Set(
    others
      .filter((r) => r.kind === 'message' && r.roomId && visible.has(r.roomId))
      .map((r) => r.refId)
  );
  const personIds = new Set(
    others.filter((r) => r.kind === 'person').map((r) => r.refId)
  );
  const roomIds = new Set(
    others
      .filter((r) => r.kind === 'room' && visible.has(r.refId))
      .map((r) => r.refId)
  );

  if (personIds.size) {
    const found = await ctx.db
      .select()
      .from(member)
      .where(inList(member.id, personIds));
    for (const p of found)
      out.push({ k: 'person', p: personView(ctx, p, visible) });
  }
  if (roomIds.size)
    for (const r of await roomViews(
      ctx,
      self,
      [...roomIds].map((id) => visible.get(id)!)
    ))
      out.push({ k: 'room', r });

  // The newest state per person is enough.
  const here = new Map<string, Change>();
  const typing = new Map<string, Change>();
  for (const r of others) {
    if (r.kind === 'here')
      here.set(r.refId, {
        k: 'here',
        id: r.refId,
        here: !r.once?.startsWith('gone:'),
        room: r.roomId && visible.has(r.roomId) ? r.roomId : null
      });
    if (r.kind === 'typing' && visible.has(r.roomId!))
      if (r.createdAt > ctx.now() - 8000)
        typing.set(r.refId, { k: 'typing', id: r.refId, room: r.roomId! });
    if (r.kind === 'room-gone') out.push({ k: 'room-gone', id: r.refId });
  }
  out.push(...here.values(), ...typing.values());

  if (messageIds.size) {
    const found = await ctx.db
      .select()
      .from(message)
      .where(inList(message.id, messageIds));
    // A new reply also changes the count on the message it answers.
    const parents = new Set(
      found.flatMap((m) =>
        m.replyTo && !messageIds.has(m.replyTo) ? [m.replyTo] : []
      )
    );
    if (parents.size)
      found.push(
        ...(await ctx.db
          .select()
          .from(message)
          .where(inList(message.id, parents)))
      );
    const views = await messageViews(ctx, found);
    views.sort((a, b) => (a.room < b.room ? -1 : a.room > b.room ? 1 : a.seq - b.seq));
    for (const m of views) out.push({ k: 'message', m });
  }

  if (isHost(self) && others.some((r) => r.kind === 'report'))
    out.push({ k: 'reports', open: await openReports(ctx) });
  return out;
}

export async function openReports(ctx: Ctx) {
  const rows = await ctx.db
    .select({ id: report.id })
    .from(report)
    .where(isNull(report.closedAt))
    .limit(100);
  return rows.length;
}

/** Says a person is here. Writes only on arrival, a move, or a heartbeat. */
export async function touch(
  ctx: Ctx,
  self: Self,
  roomId: string | null,
  typing: boolean
) {
  const now = ctx.now();
  const { heartbeat, goneAfter } = ctx.config.polling;
  const wasHere = self.hereAt > now - goneAfter * 1000;
  let to = roomId;
  if (roomId !== self.hereRoom || typing) {
    if (roomId)
      to = await needRoom(ctx, self.id, roomId).then(
        (r) => r.id,
        () => null
      );
  }
  const moved = !wasHere || to !== self.hereRoom;
  if (typing && to)
    await log(ctx, {
      kind: 'typing',
      roomId: to,
      refId: self.id,
      once: `typing:${self.id}:${to}:${Math.floor(now / 1000)}`
    });
  if (!moved && now - self.hereAt < heartbeat * 1000) return;

  await ctx.db
    .update(member)
    .set({ hereAt: now, hereRoom: to, seenAt: now })
    .where(eq(member.id, self.id));
  if (moved) await log(ctx, { kind: 'here', roomId: to, refId: self.id });
  await tidy(ctx);
}

/** Work a scheduled task would do, done during normal requests instead. */
export async function tidy(ctx: Ctx) {
  const now = ctx.now();
  const left = await ctx.db
    .update(member)
    .set({ hereAt: 0, hereRoom: null })
    .where(
      and(
        gt(member.hereAt, 0),
        lt(member.hereAt, now - ctx.config.polling.goneAfter * 1000)
      )
    )
    .returning({ id: member.id });
  for (const p of left)
    await log(ctx, { kind: 'here', refId: p.id, once: `gone:${p.id}:${now}` });
  await ctx.db
    .delete(change)
    .where(lt(change.createdAt, now - ctx.config.limits.logHours * HOUR));
  await ctx.db.delete(tally).where(lt(tally.expiresAt, now));
}
