import { and, asc, desc, eq, gt, inArray, isNull, lt } from 'drizzle-orm';
import {
  hostRecord,
  invitation,
  member,
  message,
  read,
  report,
  room,
  roomMember,
  session
} from '~/db/schema';
import type { HouseKey } from '~/porchlight.config';
import { cleanLine } from '~/shared/text';
import { DAY, HOUR } from '~/shared/time';
import {
  PorchError,
  type HostRecord,
  type Invitation,
  type PersonAdmin,
  type ReportView
} from '~/shared/types';
import { base64url, inList, sha256, type Ctx } from './context';
import { needRoom, readableOf, type Self } from './guard';
import { log } from './log';
import { removeMessage } from './messages';
import { messageViews, roomViews } from './views';

/** Every host action writes 1 line here. Private rooms are never named. */
const record = (
  ctx: Ctx,
  self: Self,
  action: string,
  targetId: string | null,
  detail = ''
) =>
  ctx.db.insert(hostRecord).values({
    id: crypto.randomUUID(),
    hostId: self.id,
    action,
    targetId,
    detail,
    createdAt: ctx.now()
  });

/** Addresses the app itself uses next to the rooms. */
const PAGES = ['you', 'saved', 'search', 'hosts'];

const slugOf = (name: string) => {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return PAGES.includes(slug) || /^[pd]-/.test(slug) ? `room-${slug}` : slug;
};

export type RoomInput = {
  name: string;
  about: string;
  house: HouseKey;
  private: boolean;
  people: string[];
};

async function activeOf(ctx: Ctx, ids: string[]) {
  const rows = await ctx.db
    .select({ id: member.id })
    .from(member)
    .where(
      and(inList(member.id, ids), isNull(member.removedAt), isNull(member.leftAt))
    );
  return rows.map((r) => r.id);
}

export async function createRoom(ctx: Ctx, self: Self, input: RoomInput) {
  const name = cleanLine(input.name, 40);
  if (name.length < 2) throw new PorchError('invalid', 'Give the room a name.');
  const id = crypto.randomUUID();
  // A private room's address says nothing, so it cannot be guessed or noticed.
  const slug = input.private ? `p-${id.slice(0, 13)}` : slugOf(name) || `room-${id.slice(0, 6)}`;
  const now = ctx.now();
  const [made] = await ctx.db
    .insert(room)
    .values({
      id,
      slug,
      kind: input.private ? 'private' : 'open',
      name,
      about: cleanLine(input.about, 160),
      house: input.house,
      position: 100,
      createdBy: self.id,
      createdAt: now
    })
    .onConflictDoNothing()
    .returning();
  if (!made) throw new PorchError('taken', 'There is already a room with that name.');
  if (input.private) {
    const inside = await activeOf(ctx, [self.id, ...input.people]);
    await ctx.db
      .insert(roomMember)
      .values(inside.map((memberId) => ({ roomId: id, memberId, addedAt: now })));
  }
  await ctx.db.batch([
    log(ctx, { kind: 'room', roomId: id, refId: id }),
    record(ctx, self, 'opened', null, input.private ? 'a private room' : name)
  ]);
  return (await roomViews(ctx, self, [made]))[0]!;
}

export async function editRoom(
  ctx: Ctx,
  self: Self,
  input: { id: string; name: string; about: string; house: HouseKey }
) {
  const where = await needRoom(ctx, self.id, input.id);
  if (where.kind === 'direct') throw new PorchError('forbidden', 'This is not a room.');
  const name = cleanLine(input.name, 40);
  if (name.length < 2) throw new PorchError('invalid', 'Give the room a name.');
  await ctx.db.batch([
    ctx.db
      .update(room)
      .set({ name, about: cleanLine(input.about, 160), house: input.house })
      .where(eq(room.id, where.id)),
    log(ctx, { kind: 'room', roomId: where.id, refId: where.id }),
    record(ctx, self, 'changed the name or house of', null, where.kind === 'private' ? 'a private room' : name)
  ]);
  const next = await needRoom(ctx, self.id, where.id);
  return (await roomViews(ctx, self, [next]))[0]!;
}

export async function setRoomPeople(
  ctx: Ctx,
  self: Self,
  input: { id: string; people: string[] }
) {
  const where = await needRoom(ctx, self.id, input.id);
  if (where.kind !== 'private')
    throw new PorchError('invalid', 'Only private rooms have chosen people.');
  const want = new Set(await activeOf(ctx, [self.id, ...input.people]));
  const now = ctx.now();
  const before = (
    await ctx.db
      .select({ id: roomMember.memberId })
      .from(roomMember)
      .where(eq(roomMember.roomId, where.id))
  ).map((r) => r.id);
  const added = [...want].filter((id) => !before.includes(id));
  const dropped = before.filter((id) => !want.has(id));
  if (added.length)
    await ctx.db.batch([
      ctx.db
        .insert(roomMember)
        .values(added.map((memberId) => ({ roomId: where.id, memberId, addedAt: now })))
        .onConflictDoNothing(),
      ctx.db
        .insert(read)
        .values(added.map((memberId) => ({ roomId: where.id, memberId, seq: where.lastSeq, at: now })))
        .onConflictDoNothing()
    ]);
  if (dropped.length) {
    await ctx.db
      .delete(roomMember)
      .where(and(eq(roomMember.roomId, where.id), inList(roomMember.memberId, dropped)));
    for (const toId of dropped)
      await log(ctx, { kind: 'room-gone', toId, refId: where.id });
  }
  await ctx.db.batch([
    log(ctx, { kind: 'room', roomId: where.id, refId: where.id }),
    record(ctx, self, 'changed who is in', null, 'a private room')
  ]);
  return (await roomViews(ctx, self, [where]))[0]!;
}

export async function closeRoom(ctx: Ctx, self: Self, input: { id: string }) {
  const where = await needRoom(ctx, self.id, input.id);
  if (where.kind === 'direct' || where.slug === ctx.config.rooms[0]!.slug)
    throw new PorchError('forbidden', 'This room stays open.');
  const inside =
    where.kind === 'private'
      ? await ctx.db
          .select({ id: roomMember.memberId })
          .from(roomMember)
          .where(eq(roomMember.roomId, where.id))
      : [];
  await ctx.db
    .update(room)
    .set({ closedAt: ctx.now(), slug: `closed-${where.id}` })
    .where(eq(room.id, where.id));
  if (where.kind === 'open')
    await log(ctx, { kind: 'room-gone', refId: where.id });
  for (const p of inside)
    await log(ctx, { kind: 'room-gone', toId: p.id, refId: where.id });
  await record(ctx, self, 'closed', null, where.kind === 'private' ? 'a private room' : where.name);
  return { ok: true };
}

const invitationView = (
  row: typeof invitation.$inferSelect
): Invitation => ({
  id: row.id,
  label: row.label,
  expiresAt: row.expiresAt,
  maxUses: row.maxUses,
  uses: row.uses,
  revoked: Boolean(row.revokedAt),
  by: row.createdBy,
  createdAt: row.createdAt
});

export async function invite(
  ctx: Ctx,
  self: Self,
  input: { label: string; days: number; uses: number }
) {
  const token = base64url(crypto.getRandomValues(new Uint8Array(16)));
  const [row] = await ctx.db
    .insert(invitation)
    .values({
      id: crypto.randomUUID(),
      tokenHash: await sha256(token),
      label: cleanLine(input.label, 60),
      createdBy: self.id,
      createdAt: ctx.now(),
      expiresAt: ctx.now() + input.days * DAY,
      maxUses: input.uses
    })
    .returning();
  await record(ctx, self, 'made an invitation', null, input.label ? `for ${cleanLine(input.label, 60)}` : '');
  return { link: `${ctx.origin}/join/${token}`, invitation: invitationView(row!) };
}

export async function invitations(ctx: Ctx) {
  const rows = await ctx.db
    .select()
    .from(invitation)
    .orderBy(desc(invitation.createdAt))
    .limit(100);
  return rows.map(invitationView);
}

export async function revoke(ctx: Ctx, self: Self, input: { id: string }) {
  await ctx.db.batch([
    ctx.db
      .update(invitation)
      .set({ revokedAt: ctx.now() })
      .where(and(eq(invitation.id, input.id), isNull(invitation.revokedAt))),
    record(ctx, self, 'ended an invitation', null)
  ]);
  return { ok: true };
}

export async function reports(ctx: Ctx, self: Self): Promise<ReportView[]> {
  const rows = await ctx.db
    .select({ r: report, m: message })
    .from(report)
    .innerJoin(message, eq(message.id, report.messageId))
    .orderBy(desc(isNull(report.closedAt)), desc(report.createdAt))
    .limit(50);
  const visible = await readableOf(ctx, self.id, rows.map((x) => x.m.roomId));
  const views = await messageViews(ctx, rows.map((x) => x.m));
  return Promise.all(
    rows.map(async ({ r, m }, i) => {
      const where = visible.get(m.roomId);
      let around: ReportView['around'] = [];
      if (where) {
        const [above, below] = await Promise.all([
          ctx.db
            .select()
            .from(message)
            .where(and(eq(message.roomId, m.roomId), lt(message.seq, m.seq)))
            .orderBy(desc(message.seq))
            .limit(4),
          ctx.db
            .select()
            .from(message)
            .where(and(eq(message.roomId, m.roomId), gt(message.seq, m.seq)))
            .orderBy(asc(message.seq))
            .limit(3)
        ]);
        around = await messageViews(ctx, [...above.reverse(), ...below]);
      }
      const shown = views[i]!;
      return {
        id: r.id,
        reason: r.reason,
        note: r.note,
        reporter: r.reporterId,
        createdAt: r.createdAt,
        status: r.closedAt ? 'closed' : 'open',
        // From a private conversation a host sees this 1 message and nothing
        // that would say where it was written.
        message: {
          ...shown,
          body: shown.body || r.body,
          ...(where
            ? {}
            : { room: '', seq: 0, replyTo: undefined, replies: 0, reactions: {} })
        },
        around,
        roomName: where ? where.name || 'A direct conversation' : ''
      };
    })
  );
}

export async function closeReport(
  ctx: Ctx,
  self: Self,
  input: { id: string; removeMessage: boolean }
) {
  const [row] = await ctx.db.select().from(report).where(eq(report.id, input.id));
  if (!row) throw new PorchError('not-found', 'That report is not here.');
  const [m] = await ctx.db.select().from(message).where(eq(message.id, row.messageId));
  if (input.removeMessage && m && !m.removed) await removeMessage(ctx, m, 'host');
  await ctx.db.batch([
    // Everyone who reported this message is answered by the same decision.
    ctx.db
      .update(report)
      .set({ closedAt: ctx.now(), closedBy: self.id, body: '' })
      .where(and(eq(report.messageId, row.messageId), isNull(report.closedAt))),
    record(
      ctx,
      self,
      input.removeMessage ? 'removed a message by' : 'closed a report about',
      m?.authorId ?? null,
      `(reported: ${row.reason.toLowerCase()})`
    ),
    log(ctx, { kind: 'report', refId: row.messageId })
  ]);
  return { ok: true };
}

/** Hosts look after members. Only the owner can act on a host. */
async function needTarget(ctx: Ctx, self: Self, id: string) {
  const [row] = await ctx.db.select().from(member).where(eq(member.id, id));
  if (!row || row.leftAt) throw new PorchError('not-found', 'That person is not here.');
  if (row.id === self.id || row.role === 'owner')
    throw new PorchError('forbidden', 'That is not possible for this person.');
  if (row.role === 'host' && self.role !== 'owner')
    throw new PorchError('forbidden', 'Only the owner can do this to a host.');
  return row;
}

const PAUSES = { hour: HOUR, day: DAY, week: 7 * DAY } as const;
const PAUSE_WORDS = { hour: '1 hour', day: '1 day', week: '1 week' } as const;

export async function pause(
  ctx: Ctx,
  self: Self,
  input: { id: string; for: keyof typeof PAUSES | 'end' }
) {
  const target = await needTarget(ctx, self, input.id);
  const ended = input.for === 'end';
  await ctx.db.batch([
    ctx.db
      .update(member)
      .set({
        pausedUntil: input.for === 'end' ? 0 : ctx.now() + PAUSES[input.for],
        hereAt: 0,
        hereRoom: null
      })
      .where(eq(member.id, target.id)),
    record(
      ctx,
      self,
      ended ? 'ended the pause of' : 'paused',
      target.id,
      input.for === 'end' ? '' : `for ${PAUSE_WORDS[input.for]}`
    ),
    log(ctx, { kind: 'here', refId: target.id, once: `gone:${target.id}:${ctx.now()}` })
  ]);
  return { ok: true };
}

export async function removePerson(
  ctx: Ctx,
  self: Self,
  input: { id: string; undo?: boolean }
) {
  const target = await needTarget(ctx, self, input.id);
  if (input.undo) {
    await ctx.db.batch([
      ctx.db.update(member).set({ removedAt: null }).where(eq(member.id, target.id)),
      record(ctx, self, 'let back in', target.id),
      log(ctx, { kind: 'person', refId: target.id })
    ]);
    return { ok: true };
  }
  await ctx.db.batch([
    ctx.db
      .update(member)
      .set({ removedAt: ctx.now(), hereAt: 0, hereRoom: null, role: 'member' })
      .where(eq(member.id, target.id)),
    ctx.db.delete(session).where(eq(session.userId, target.id)),
    ctx.db.delete(roomMember).where(eq(roomMember.memberId, target.id)),
    record(ctx, self, 'removed', target.id),
    log(ctx, { kind: 'person', refId: target.id })
  ]);
  return { ok: true };
}

export async function setRole(
  ctx: Ctx,
  self: Self,
  input: { id: string; role: 'host' | 'member' }
) {
  const target = await needTarget(ctx, self, input.id);
  if (target.removedAt) throw new PorchError('not-found', 'That person is not here.');
  await ctx.db.batch([
    ctx.db.update(member).set({ role: input.role }).where(eq(member.id, target.id)),
    record(ctx, self, input.role === 'host' ? 'made a host of' : 'ended the host role of', target.id),
    log(ctx, { kind: 'person', refId: target.id })
  ]);
  return { ok: true };
}

export async function roster(ctx: Ctx): Promise<PersonAdmin[]> {
  const rows = await ctx.db
    .select()
    .from(member)
    .where(isNull(member.leftAt))
    .orderBy(asc(member.nameKey));
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    role: p.role,
    pausedUntil: p.pausedUntil > ctx.now() ? p.pausedUntil : null,
    removed: Boolean(p.removedAt),
    joinedAt: p.joinedAt
  }));
}

export async function records(ctx: Ctx): Promise<HostRecord[]> {
  const rows = await ctx.db
    .select()
    .from(hostRecord)
    .orderBy(desc(hostRecord.createdAt))
    .limit(200);
  const ids = [...new Set(rows.flatMap((r) => [r.hostId, r.targetId ?? r.hostId]))];
  const names = ids.length
    ? await ctx.db
        .select({ id: member.id, name: member.name })
        .from(member)
        .where(inArray(member.id, ids.slice(0, 90)))
    : [];
  const nameOf = (id: string | null) =>
    id ? (names.find((n) => n.id === id)?.name ?? 'Someone') : null;
  return rows.map((r) => ({
    id: r.id,
    host: nameOf(r.hostId)!,
    action: r.action,
    target: nameOf(r.targetId),
    detail: r.detail,
    at: r.createdAt
  }));
}
