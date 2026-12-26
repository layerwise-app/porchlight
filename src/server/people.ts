import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import {
  attachment,
  invitation,
  member,
  mention,
  message,
  mute,
  pollVote,
  reaction,
  read,
  report,
  room,
  roomMember,
  saved,
  session,
  user,
  verification
} from '~/db/schema';
import { cleanLine } from '~/shared/text';
import { HOUR } from '~/shared/time';
import { PorchError, type Boot, type Me } from '~/shared/types';
import { sha256, type Ctx } from './context';
import { isHost, readableRooms, take, type Self } from './guard';
import { log, openReports, startCursor } from './log';
import { bumpSelf, messageViews, people, roomViews } from './views';

export async function meView(ctx: Ctx, self: Self): Promise<Me> {
  const [account] = await ctx.db
    .select({ email: user.email, ok: user.emailVerified })
    .from(user)
    .where(eq(user.id, self.id));
  return {
    id: self.id,
    name: self.name,
    role: self.role,
    about: self.about,
    email: account?.email ?? '',
    emailConfirmed: account?.ok ?? false,
    mentionEmails: self.mentionEmails
  };
}

export async function boot(
  ctx: Ctx,
  self: Self
): Promise<Boot & { reports: number }> {
  // The cursor comes first, so nothing sent while loading is missed.
  const cursor = await startCursor(ctx, self);
  if (self.role !== 'owner' && (await isOwnerAddress(ctx, self.id))) {
    await claimOwner(ctx);
    self = { ...self, role: 'owner' };
  }
  const rows = await readableRooms(ctx, self.id);
  const visible = new Set(rows.map((r) => r.id));
  const [me, everyone, rooms, savedRows, mutedRows, reports] = await Promise.all([
    meView(ctx, self),
    people(ctx, visible),
    roomViews(ctx, self, rows),
    ctx.db
      .select({ id: saved.messageId })
      .from(saved)
      .where(eq(saved.memberId, self.id)),
    ctx.db.select({ id: mute.mutedId }).from(mute).where(eq(mute.memberId, self.id)),
    isHost(self) ? openReports(ctx) : 0
  ]);
  return {
    me,
    people: everyone,
    rooms,
    saved: savedRows.map((r) => r.id),
    muted: mutedRows.map((r) => r.id),
    cursor,
    now: ctx.now(),
    reports
  };
}

const nameKey = (name: string) => name.toLowerCase();

function goodName(input: string) {
  const name = cleanLine(input, 41);
  if (name.length < 2 || name.length > 40)
    throw new PorchError('invalid', 'Pick a name with 2 to 40 characters.');
  if (/[<>@`*[\]]/.test(name))
    throw new PorchError('invalid', 'Names use letters, numbers, spaces, and simple marks.');
  return name;
}

async function nameTaken(ctx: Ctx, name: string, except = '') {
  const [row] = await ctx.db
    .select({ id: member.id })
    .from(member)
    .where(eq(member.nameKey, nameKey(name)));
  return Boolean(row && row.id !== except);
}

const GONE = 'This invitation does not work any more. Ask for a new link.';

/** A usable invitation, or an error that does not say why. */
async function goodInvitation(ctx: Ctx, token: string) {
  if (!(await take(ctx, `invite:${ctx.ip}`, ctx.config.limits.invitationTriesPerHour, HOUR)))
    throw new PorchError('slow-down', 'Too many tries. Wait an hour and try again.');
  const [row] = await ctx.db
    .select()
    .from(invitation)
    .where(eq(invitation.tokenHash, await sha256(token)));
  if (
    !row ||
    row.revokedAt ||
    row.expiresAt <= ctx.now() ||
    row.uses >= row.maxUses
  )
    throw new PorchError('not-found', GONE);
  return row;
}

/** What a guest with a good link sees before joining: the Welcome room only. */
export async function peek(ctx: Ctx, input: { token: string }) {
  const open = ctx.config.join.openToAnyone && !input.token;
  if (!open) await goodInvitation(ctx, input.token);
  const [where] = await ctx.db
    .select()
    .from(room)
    .where(
      and(
        eq(room.slug, ctx.config.rooms[0]!.slug),
        eq(room.kind, 'open'),
        isNull(room.closedAt)
      )
    );
  if (!where) return { room: null, messages: [], names: {} };
  const rows = await ctx.db
    .select()
    .from(message)
    .where(and(eq(message.roomId, where.id), isNull(message.removed)))
    .orderBy(sql`${message.seq} desc`)
    .limit(30);
  const messages = await messageViews(ctx, rows.reverse());
  const ids = [...new Set(messages.flatMap((m) => [m.author, ...m.names]))];
  const names = ids.length
    ? await ctx.db
        .select({ id: member.id, name: member.name })
        .from(member)
        .where(inArray(member.id, ids.slice(0, 90)))
    : [];
  return {
    room: { name: where.name, about: where.about, house: where.house },
    // A guest reads words and photos, not who reacted or voted.
    messages: messages.map((m) => ({ ...m, reactions: {}, poll: undefined })),
    names: Object.fromEntries(names.map((n) => [n.id, n.name]))
  };
}

/** Whether a guest's link lets them see this photo: only in Welcome. */
export async function guestMaySee(ctx: Ctx, token: string, roomId: string) {
  const [row] = await ctx.db
    .select({ id: room.id })
    .from(room)
    .where(
      and(
        eq(room.id, roomId),
        eq(room.slug, ctx.config.rooms[0]!.slug),
        eq(room.kind, 'open')
      )
    );
  if (!row) return false;
  const [link] = await ctx.db
    .select()
    .from(invitation)
    .where(eq(invitation.tokenHash, await sha256(token)));
  return Boolean(
    link &&
      !link.revokedAt &&
      link.expiresAt > ctx.now() &&
      link.uses < link.maxUses
  );
}

export type JoinInput = {
  token: string;
  name: string;
  email: string;
  password: string;
};

export async function join(ctx: Ctx, input: JoinInput) {
  const { limits } = ctx.config;
  const email = input.email.trim().toLowerCase();
  if (!(await take(ctx, `join:${ctx.ip}`, limits.signUpsPerHour, HOUR)))
    throw new PorchError('slow-down', 'Too many new accounts from here. Wait an hour and try again.');
  const name = goodName(input.name);
  // The owner signs up without an invitation, but gets nothing until the
  // address is confirmed with a code.
  const owner = !input.token && email === ctx.config.ownerEmail.toLowerCase();
  const invited = input.token ? await goodInvitation(ctx, input.token) : null;
  if (!invited && !owner && !ctx.config.join.openToAnyone)
    throw new PorchError('forbidden', 'You need an invitation link to join.');
  if (await nameTaken(ctx, name))
    throw new PorchError('taken', 'Someone here already uses that name. Try adding a last name.');

  if (invited) {
    // Taking the place and checking that 1 is left happen in 1 statement.
    const [place] = await ctx.db
      .update(invitation)
      .set({ uses: sql`${invitation.uses} + 1` })
      .where(
        and(
          eq(invitation.id, invited.id),
          isNull(invitation.revokedAt),
          sql`${invitation.expiresAt} > ${ctx.now()}`,
          sql`${invitation.uses} < ${invitation.maxUses}`
        )
      )
      .returning({ id: invitation.id });
    if (!place) throw new PorchError('not-found', GONE);
  }
  const giveBack = async () => {
    if (invited)
      await ctx.db
        .update(invitation)
        .set({ uses: sql`${invitation.uses} - 1` })
        .where(eq(invitation.id, invited.id));
  };

  let created: { userId: string; cookies: string[] };
  try {
    created = await ctx.accounts.create({ name, email, password: input.password });
  } catch (error) {
    await giveBack();
    throw error;
  }
  for (const cookie of created.cookies) ctx.headers.append('set-cookie', cookie);
  if (owner) return { confirmFirst: true as const };

  const added = await addMember(ctx, {
    id: created.userId,
    name,
    role: 'member',
    invitationId: invited?.id ?? null
  });
  if (!added) {
    await ctx.db.delete(user).where(eq(user.id, created.userId));
    await giveBack();
    ctx.headers.delete('set-cookie');
    throw (await nameTaken(ctx, name))
      ? new PorchError('taken', 'Someone here already uses that name. Try adding a last name.')
      : new PorchError('full', `This community is full. It has room for ${limits.people} people.`);
  }
  return { confirmFirst: false as const };
}

async function addMember(
  ctx: Ctx,
  input: {
    id: string;
    name: string;
    role: 'owner' | 'member';
    invitationId: string | null;
  }
) {
  const now = ctx.now();
  await ctx.db.run(sql`
    insert or ignore into member (id, name, name_key, role, joined_at, invitation_id, seen_at)
    select ${input.id}, ${input.name}, ${nameKey(input.name)}, ${input.role}, ${now}, ${input.invitationId}, ${now}
    where (select count(*) from member where removed_at is null and left_at is null) < ${ctx.config.limits.people}`);
  const [row] = await ctx.db.select().from(member).where(eq(member.id, input.id));
  if (!row) return false;
  await ctx.db.batch([
    // What was said before someone arrived is not unread for them.
    ctx.db.run(sql`
      insert or ignore into read (member_id, room_id, seq, at)
      select ${input.id}, id, last_seq, ${now} from room where kind = 'open'`),
    log(ctx, { kind: 'person', refId: input.id })
  ]);
  return true;
}

/** Whether this person has the confirmed address from the config file. */
async function isOwnerAddress(ctx: Ctx, id: string) {
  const [account] = await ctx.db
    .select({ email: user.email, ok: user.emailVerified })
    .from(user)
    .where(eq(user.id, id));
  return Boolean(account?.ok) && account!.email.toLowerCase() === ctx.config.ownerEmail.toLowerCase();
}

/** Gives the owner's place to the confirmed owner address, and opens the street. */
export async function claimOwner(ctx: Ctx) {
  if (!ctx.sessionToken) throw new PorchError('signed-out', 'Sign in first.');
  const [account] = await ctx.db
    .select({ id: user.id, name: user.name, email: user.email, ok: user.emailVerified, expiresAt: session.expiresAt })
    .from(session)
    .innerJoin(user, eq(user.id, session.userId))
    .where(eq(session.token, ctx.sessionToken));
  if (!account || account.expiresAt.getTime() <= ctx.now())
    throw new PorchError('signed-out', 'Sign in first.');
  if (account.email.toLowerCase() !== ctx.config.ownerEmail.toLowerCase())
    throw new PorchError('forbidden', 'This address is not the owner in the config file.');
  if (!account.ok) throw new PorchError('forbidden', 'Confirm your address first.');

  const now = ctx.now();
  const [first] = await ctx.db.select({ id: room.id }).from(room).limit(1);
  if (!first)
    await ctx.db
      .insert(room)
      .values(
        ctx.config.rooms.map((r, i) => ({
          id: crypto.randomUUID(),
          ...r,
          kind: 'open' as const,
          position: i,
          createdBy: account.id,
          createdAt: now
        }))
      )
      .onConflictDoNothing();
  // There is 1 owner. The one before stays on as a host.
  const before = await ctx.db
    .update(member)
    .set({ role: 'host' })
    .where(and(eq(member.role, 'owner'), ne(member.id, account.id)))
    .returning({ id: member.id });
  for (const { id } of before) await log(ctx, { kind: 'person', refId: id });
  const [already] = await ctx.db.select().from(member).where(eq(member.id, account.id));
  if (already) {
    await ctx.db.batch([
      ctx.db.update(member).set({ role: 'owner' }).where(eq(member.id, account.id)),
      log(ctx, { kind: 'person', refId: account.id })
    ]);
  } else {
    let { name } = account;
    if (await nameTaken(ctx, name)) name = `${name} (owner)`;
    await addMember(ctx, { id: account.id, name, role: 'owner', invitationId: null });
  }
  return { ok: true };
}

export async function profile(
  ctx: Ctx,
  self: Self,
  input: { name: string; about: string; mentionEmails: boolean }
) {
  const name = goodName(input.name);
  if (await nameTaken(ctx, name, self.id))
    throw new PorchError('taken', 'Someone here already uses that name.');
  await ctx.db.batch([
    ctx.db
      .update(member)
      .set({
        name,
        nameKey: nameKey(name),
        about: cleanLine(input.about, 160),
        mentionEmails: input.mentionEmails
      })
      .where(eq(member.id, self.id)),
    ctx.db.update(user).set({ name }).where(eq(user.id, self.id)),
    log(ctx, { kind: 'person', refId: self.id })
  ]);
  const [row] = await ctx.db.select().from(member).where(eq(member.id, self.id));
  return meView(ctx, row!);
}

export async function muteSomeone(
  ctx: Ctx,
  self: Self,
  input: { id: string; on: boolean }
) {
  if (input.id === self.id) throw new PorchError('invalid', 'That is you.');
  await ctx.db.batch([
    input.on
      ? ctx.db
          .insert(mute)
          .values({ memberId: self.id, mutedId: input.id })
          .onConflictDoNothing()
      : ctx.db
          .delete(mute)
          .where(and(eq(mute.memberId, self.id), eq(mute.mutedId, input.id))),
    bumpSelf(ctx, self.id)
  ]);
  return { ok: true };
}

/** Finds or starts a direct conversation with 1 person, or a group. */
export async function direct(ctx: Ctx, self: Self, input: { people: string[] }) {
  const others = [...new Set(input.people)].filter((id) => id !== self.id);
  const { groupSize } = ctx.config.limits;
  if (!others.length) throw new PorchError('invalid', 'Pick someone to write to.');
  if (others.length + 1 > groupSize)
    throw new PorchError('invalid', `A group has up to ${groupSize} people, with you.`);
  const found = await ctx.db
    .select({ id: member.id })
    .from(member)
    .where(
      and(
        inArray(member.id, others),
        isNull(member.removedAt),
        isNull(member.leftAt)
      )
    );
  if (found.length !== others.length)
    throw new PorchError('not-found', 'That person is not here any more.');
  const everyone = [self.id, ...others].sort();
  const directKey = everyone.join(',');
  const now = ctx.now();
  const id = crypto.randomUUID();
  const [made] = await ctx.db
    .insert(room)
    .values({
      id,
      slug: `d-${id.slice(0, 13)}`,
      kind: 'direct',
      name: '',
      house: 'porch',
      position: 1000,
      directKey,
      createdBy: self.id,
      createdAt: now
    })
    .onConflictDoNothing()
    .returning({ id: room.id });
  const [row] = await ctx.db.select().from(room).where(eq(room.directKey, directKey));
  if (made)
    await ctx.db.batch([
      ctx.db.insert(roomMember).values(
        everyone.map((memberId) => ({ roomId: id, memberId, addedAt: now }))
      ),
      log(ctx, { kind: 'room', roomId: id, refId: id })
    ]);
  return (await roomViews(ctx, self, [row!]))[0]!;
}

/** Deletes the account. The person chooses whether their messages go too. */
export async function leave(
  ctx: Ctx,
  self: Self,
  input: { password: string; messages: 'keep' | 'delete' }
) {
  if (self.role === 'owner')
    throw new PorchError('forbidden', 'The owner cannot leave. Change the owner in the config file first.');
  if (!(await ctx.accounts.checkPassword(self.id, input.password)))
    throw new PorchError('invalid', 'That password is not right.');
  const now = ctx.now();
  const gone = input.messages === 'delete';
  const photos = await ctx.db
    .select({ key: attachment.key })
    .from(attachment)
    .where(
      and(
        eq(attachment.memberId, self.id),
        gone ? undefined : isNull(attachment.messageId)
      )
    );
  const [account] = await ctx.db
    .select({ email: user.email })
    .from(user)
    .where(eq(user.id, self.id));

  if (gone) {
    const mine = sql`(select id from message where author_id = ${self.id})`;
    await ctx.db.batch([
      ctx.db.run(sql`
        insert into change (kind, room_id, ref_id, created_at)
        select 'message', room_id, id, ${now} from message
        where author_id = ${self.id} and removed is null order by created_at desc limit 1000`),
      ctx.db.run(sql`delete from mention where message_id in ${mine}`),
      ctx.db.run(sql`delete from reaction where message_id in ${mine}`),
      ctx.db.run(sql`delete from poll where message_id in ${mine}`),
      ctx.db.run(sql`delete from poll_vote where message_id in ${mine}`),
      ctx.db.run(sql`update report set body = '' where message_id in ${mine}`),
      ctx.db.delete(attachment).where(eq(attachment.memberId, self.id)),
      ctx.db
        .update(message)
        .set({
          body: '',
          find: '',
          removed: 'author',
          names: [],
          photoCount: 0,
          hasPoll: false,
          reactCount: 0,
          pinnedAt: null
        })
        .where(eq(message.authorId, self.id)),
      ctx.db.run(sql`
        update message set reply_count = (select count(*) from message r where r.reply_to = message.id and r.removed is null)
        where id in (select distinct reply_to from message where author_id = ${self.id} and reply_to is not null)`)
    ]);
  }
  await ctx.db.batch([
    ctx.db.run(sql`
      update message set react_count = react_count - (select count(*) from reaction r where r.message_id = message.id and r.member_id = ${self.id})
      where id in (select message_id from reaction where member_id = ${self.id})`),
    ctx.db.delete(reaction).where(eq(reaction.memberId, self.id)),
    ctx.db.delete(pollVote).where(eq(pollVote.memberId, self.id)),
    ctx.db.delete(mention).where(eq(mention.memberId, self.id)),
    ctx.db.delete(read).where(eq(read.memberId, self.id)),
    ctx.db.delete(saved).where(eq(saved.memberId, self.id)),
    ctx.db.run(sql`delete from mute where member_id = ${self.id} or muted_id = ${self.id}`),
    ctx.db.delete(roomMember).where(eq(roomMember.memberId, self.id)),
    ctx.db.delete(attachment).where(and(eq(attachment.memberId, self.id), isNull(attachment.messageId))),
    ctx.db.delete(report).where(eq(report.reporterId, self.id)),
    ctx.db
      .update(member)
      .set({
        name: 'Someone who left',
        nameKey: `left:${self.id}`,
        about: '',
        role: 'member',
        leftAt: now,
        hereAt: 0,
        hereRoom: null,
        seenAt: 0
      })
      .where(eq(member.id, self.id)),
    ctx.db.delete(verification).where(sql`${verification.identifier} like ${`%${account?.email ?? '\u0000'}`}`),
    ctx.db.delete(session).where(eq(session.userId, self.id)),
    ctx.db.delete(user).where(eq(user.id, self.id)),
    log(ctx, { kind: 'person', refId: self.id })
  ]);
  if (photos.length)
    ctx.later(ctx.storage.delete(photos.map((p) => p.key)));
  return { ok: true };
}
