import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import {
  attachment,
  member,
  mention,
  message,
  poll,
  pollVote,
  reaction,
  read,
  report,
  room,
  roomMember,
  saved
} from '~/db/schema';
import { findable, partsOf } from '~/shared/find';
import { cleanBody, cleanLine, mentionsIn, plain } from '~/shared/text';
import { gapsBetween, whatMattered, type Counted } from '~/shared/counting';
import { DAY, HOUR, MINUTE } from '~/shared/time';
import {
  PorchError,
  type Digest,
  type Gap,
  type Message,
  type OpenedRoom,
  type PageOfMessages
} from '~/shared/types';
import { inList, type Ctx } from './context';
import {
  isHost,
  needRoom,
  peopleWhoRead,
  readableRooms,
  type RoomRow,
  type Self
} from './guard';
import { log } from './log';
import { emailMentions } from './mail';
import { bumpSelf, messageViews, type MessageRow } from './views';

const PAGE = 60;

export type SendInput = {
  id: string;
  room: string;
  body: string;
  replyTo?: string;
  photos?: { id: string; alt: string }[];
  poll?: { question: string; options: string[]; multi: boolean };
};

const one = async (ctx: Ctx, id: string) =>
  (await ctx.db.select().from(message).where(eq(message.id, id)).limit(1))[0];

const view = async (ctx: Ctx, row: MessageRow): Promise<Message> =>
  (await messageViews(ctx, [row]))[0]!;

/** A message this person may see, or the same "not here" as a missing one. */
export async function needMessage(ctx: Ctx, self: Self, id: string) {
  const row = await one(ctx, id);
  if (!row) throw new PorchError('not-found', 'That message is not here.');
  const where = await needRoom(ctx, self.id, row.roomId).catch(() => {
    throw new PorchError('not-found', 'That message is not here.');
  });
  return { row, room: where };
}

const logged = (ctx: Ctx, row: Pick<MessageRow, 'id' | 'roomId'>) =>
  log(ctx, { kind: 'message', roomId: row.roomId, refId: row.id });

async function findText(ctx: Ctx, body: string, extra: string[] = []) {
  const ids = mentionsIn(body);
  const names = ids.length
    ? await ctx.db
        .select({ id: member.id, name: member.name })
        .from(member)
        .where(inArray(member.id, ids.slice(0, 50)))
    : [];
  return findable(
    [plain(body, (id) => names.find((n) => n.id === id)?.name), ...extra].join(' ')
  );
}

export async function send(ctx: Ctx, self: Self, input: SendInput) {
  const { limits } = ctx.config;
  const target = await needRoom(ctx, self.id, input.room);

  const before = await one(ctx, input.id);
  if (before) {
    // The same message arriving again, after its answer was lost.
    if (before.authorId !== self.id || before.roomId !== target.id)
      throw new PorchError('invalid', 'That message ID is taken.');
    return view(ctx, before);
  }

  const body = cleanBody(input.body);
  if (body.length > limits.messageLength)
    throw new PorchError(
      'invalid',
      `Messages can be up to ${limits.messageLength.toLocaleString('en-US')} characters.`
    );
  const photos = input.photos ?? [];
  const question = input.poll && cleanLine(input.poll.question, 200);
  const options = (input.poll?.options ?? [])
    .map((o) => cleanLine(o, 100))
    .filter(Boolean);
  if (input.poll && (!question || new Set(options).size < 2))
    throw new PorchError('invalid', 'A poll needs a question and 2 choices.');
  if (options.length > limits.pollChoices)
    throw new PorchError('invalid', `A poll has up to ${limits.pollChoices} choices.`);
  if (!body && !photos.length && !input.poll)
    throw new PorchError('invalid', 'Write something first.');
  if (photos.length > limits.photosPerMessage)
    throw new PorchError('invalid', `Add up to ${limits.photosPerMessage} photos.`);

  if (photos.length) {
    const mine = await ctx.db
      .select({ id: attachment.id })
      .from(attachment)
      .where(
        and(
          inArray(attachment.id, photos.map((p) => p.id)),
          eq(attachment.memberId, self.id),
          eq(attachment.roomId, target.id),
          isNull(attachment.messageId)
        )
      );
    if (mine.length !== new Set(photos.map((p) => p.id)).size)
      throw new PorchError('invalid', 'Add the photos again.');
  }

  let parent: MessageRow | undefined;
  if (input.replyTo) {
    parent = await one(ctx, input.replyTo);
    // Side talk is 1 level deep. An answer to an answer joins the same margin.
    if (parent?.replyTo) parent = await one(ctx, parent.replyTo);
    if (!parent || parent.roomId !== target.id)
      throw new PorchError('not-found', 'That message is not here.');
  }

  const named = await peopleWhoRead(ctx, target, mentionsIn(body));
  const names = new Set(named);
  if (parent) names.add(parent.authorId);
  names.delete(self.id);

  const now = ctx.now();
  const { id } = input;
  const mine = sql`select 1 from message where id = ${id} and author_id = ${self.id}`;
  const find = await findText(ctx, body, question ? [question, ...options] : []);
  const list = JSON.stringify([...names]);

  const writes: BatchItem<'sqlite'>[] = [
    // 1 statement gives the next position and checks the limit, so 2 people
    // sending at once can never share a position.
    ctx.db.run(sql`
      insert or ignore into message
        (id, room_id, seq, author_id, body, find, created_at, reply_to, photo_count, has_poll, names)
      select ${id}, ${target.id},
        (select coalesce(max(seq), 0) + 1 from message where room_id = ${target.id}),
        ${self.id}, ${body}, ${find}, ${now}, ${parent?.id ?? null},
        ${photos.length}, ${input.poll ? 1 : 0}, ${list}
      where (select count(*) from message
        where author_id = ${self.id} and created_at > ${now - MINUTE}) < ${limits.messagesPerMinute}`),
    ctx.db.run(sql`
      insert or ignore into change (kind, room_id, ref_id, once, created_at)
      select 'message', room_id, id, 'new:' || id, ${now} from message
      where id = ${id} and author_id = ${self.id}`),
    ctx.db.run(sql`
      update room set last_at = ${now},
        last_seq = (select max(seq) from message where room_id = ${target.id})
      where id = ${target.id} and exists (${mine})`),
    ctx.db.run(sql`
      insert or ignore into mention (member_id, room_id, seq, message_id)
      select j.value, m.room_id, m.seq, m.id from message m, json_each(m.names) j
      where m.id = ${id} and m.author_id = ${self.id}`)
  ];
  photos.forEach((p, i) =>
    writes.push(
      ctx.db.run(sql`
        update attachment set message_id = ${id}, position = ${i}, alt = ${cleanLine(p.alt, 300)}
        where id = ${p.id} and member_id = ${self.id} and message_id is null and exists (${mine})`)
    )
  );
  if (question)
    writes.push(
      ctx.db.run(sql`
        insert or ignore into poll (message_id, question, options, multi)
        select ${id}, ${question}, ${JSON.stringify(options)}, ${input.poll!.multi ? 1 : 0}
        where exists (${mine})`)
    );
  if (parent) writes.push(recountReplies(ctx, parent.id));
  await ctx.db.batch(writes as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);

  const row = await one(ctx, id);
  if (!row)
    throw new PorchError(
      'slow-down',
      `That is ${limits.messagesPerMinute} messages in 1 minute. Wait a moment and try again.`
    );
  if (named.length) ctx.later(emailMentions(ctx, self, target, row, named));
  return view(ctx, row);
}

const recountReplies = (ctx: Ctx, id: string) =>
  ctx.db.run(sql`
    update message set reply_count =
      (select count(*) from message r where r.reply_to = ${id} and r.removed is null)
    where id = ${id}`);

export async function edit(
  ctx: Ctx,
  self: Self,
  input: { id: string; body: string }
) {
  const { row, room: where } = await needMessage(ctx, self, input.id);
  const { editMinutes, messageLength } = ctx.config.limits;
  if (row.authorId !== self.id || row.removed)
    throw new PorchError('forbidden', 'You can only edit your own messages.');
  if (ctx.now() - row.createdAt > editMinutes * MINUTE)
    throw new PorchError(
      'forbidden',
      `Messages can be edited for ${editMinutes} minutes.`
    );
  const body = cleanBody(input.body);
  if (!body && !row.photoCount && !row.hasPoll)
    throw new PorchError('invalid', 'Write something, or delete the message.');
  if (body.length > messageLength)
    throw new PorchError('invalid', 'That message is too long.');
  const names = new Set(await peopleWhoRead(ctx, where, mentionsIn(body)));
  if (row.replyTo) {
    const parent = await one(ctx, row.replyTo);
    if (parent) names.add(parent.authorId);
  }
  names.delete(self.id);
  await ctx.db.batch([
    ctx.db
      .update(message)
      .set({
        body,
        find: await findText(ctx, body),
        editedAt: ctx.now(),
        names: [...names]
      })
      .where(and(eq(message.id, row.id), isNull(message.removed))),
    ctx.db.delete(mention).where(eq(mention.messageId, row.id)),
    ctx.db.run(sql`
      insert or ignore into mention (member_id, room_id, seq, message_id)
      select j.value, m.room_id, m.seq, m.id from message m, json_each(m.names) j
      where m.id = ${row.id} and m.removed is null`),
    logged(ctx, row)
  ]);
  return view(ctx, (await one(ctx, row.id))!);
}

/** Empties a message and everything attached to it. Its place stays. */
export async function removeMessage(
  ctx: Ctx,
  row: MessageRow,
  by: 'author' | 'host'
) {
  const photos = row.photoCount
    ? await ctx.db
        .select({ key: attachment.key })
        .from(attachment)
        .where(eq(attachment.messageId, row.id))
    : [];
  await ctx.db.batch([
    ctx.db
      .update(message)
      .set({
        body: '',
        find: '',
        removed: by,
        names: [],
        photoCount: 0,
        hasPoll: false,
        reactCount: 0,
        pinnedAt: null
      })
      .where(eq(message.id, row.id)),
    ctx.db.delete(attachment).where(eq(attachment.messageId, row.id)),
    ctx.db.delete(mention).where(eq(mention.messageId, row.id)),
    ctx.db.delete(reaction).where(eq(reaction.messageId, row.id)),
    ctx.db.delete(poll).where(eq(poll.messageId, row.id)),
    ctx.db.delete(pollVote).where(eq(pollVote.messageId, row.id)),
    recountReplies(ctx, row.replyTo ?? row.id),
    logged(ctx, row)
  ]);
  if (photos.length) await ctx.storage.delete(photos.map((p) => p.key));
}

export async function remove(ctx: Ctx, self: Self, input: { id: string }) {
  const { row } = await needMessage(ctx, self, input.id);
  if (row.authorId !== self.id)
    throw new PorchError('forbidden', 'You can only delete your own messages.');
  if (!row.removed) await removeMessage(ctx, row, 'author');
  return view(ctx, (await one(ctx, row.id))!);
}

export async function react(
  ctx: Ctx,
  self: Self,
  input: { id: string; emoji: string; on: boolean }
) {
  const { row } = await needMessage(ctx, self, input.id);
  if (row.removed) throw new PorchError('not-found', 'That message was deleted.');
  if (!ctx.config.reactions.includes(input.emoji))
    throw new PorchError('invalid', 'Pick one of the reactions here.');
  const key = and(
    eq(reaction.messageId, row.id),
    eq(reaction.emoji, input.emoji),
    eq(reaction.memberId, self.id)
  );
  await ctx.db.batch([
    input.on
      ? ctx.db
          .insert(reaction)
          .values({
            messageId: row.id,
            emoji: input.emoji,
            memberId: self.id,
            createdAt: ctx.now()
          })
          .onConflictDoNothing()
      : ctx.db.delete(reaction).where(key),
    ctx.db.run(sql`
      update message set react_count =
        (select count(*) from reaction where message_id = ${row.id})
      where id = ${row.id}`),
    logged(ctx, row)
  ]);
  return view(ctx, (await one(ctx, row.id))!);
}

export async function vote(
  ctx: Ctx,
  self: Self,
  input: { id: string; choices: number[] }
) {
  const { row } = await needMessage(ctx, self, input.id);
  const [found] = await ctx.db
    .select()
    .from(poll)
    .where(eq(poll.messageId, row.id));
  if (!found) throw new PorchError('not-found', 'That poll is not here.');
  const choices = [...new Set(input.choices)].filter(
    (c) => c >= 0 && c < found.options.length
  );
  if (!found.multi && choices.length > 1)
    throw new PorchError('invalid', 'Pick 1 choice in this poll.');
  await ctx.db.batch([
    ctx.db
      .delete(pollVote)
      .where(
        and(eq(pollVote.messageId, row.id), eq(pollVote.memberId, self.id))
      ),
    ctx.db.run(sql`
      insert or ignore into poll_vote (message_id, member_id, choice)
      select ${row.id}, ${self.id}, value from json_each(${JSON.stringify(choices)})`),
    logged(ctx, row)
  ]);
  return view(ctx, (await one(ctx, row.id))!);
}

export async function pin(
  ctx: Ctx,
  self: Self,
  input: { id: string; on: boolean }
) {
  const { row, room: where } = await needMessage(ctx, self, input.id);
  if (where.kind === 'open' && !isHost(self))
    throw new PorchError('forbidden', 'Hosts pin messages in open rooms.');
  if (row.removed) throw new PorchError('not-found', 'That message was deleted.');
  await ctx.db.batch([
    ctx.db
      .update(message)
      .set({ pinnedAt: input.on ? ctx.now() : null })
      .where(eq(message.id, row.id)),
    logged(ctx, row)
  ]);
  return view(ctx, (await one(ctx, row.id))!);
}

export async function pinned(ctx: Ctx, self: Self, input: { room: string }) {
  const where = await needRoom(ctx, self.id, input.room);
  const rows = await ctx.db
    .select()
    .from(message)
    .where(and(eq(message.roomId, where.id), gt(message.pinnedAt, 0)))
    .orderBy(desc(message.pinnedAt))
    .limit(50);
  return messageViews(ctx, rows);
}

export async function save(
  ctx: Ctx,
  self: Self,
  input: { id: string; on: boolean }
) {
  const { row } = await needMessage(ctx, self, input.id);
  await ctx.db.batch([
    input.on
      ? ctx.db
          .insert(saved)
          .values({ memberId: self.id, messageId: row.id, createdAt: ctx.now() })
          .onConflictDoNothing()
      : ctx.db
          .delete(saved)
          .where(and(eq(saved.memberId, self.id), eq(saved.messageId, row.id))),
    bumpSelf(ctx, self.id)
  ]);
  return { ok: true };
}

export async function savedMessages(ctx: Ctx, self: Self) {
  const rooms = await readableRooms(ctx, self.id);
  const rows = await ctx.db
    .select({ m: message })
    .from(saved)
    .innerJoin(message, eq(message.id, saved.messageId))
    .where(
      and(
        eq(saved.memberId, self.id),
        inList(message.roomId, rooms.map((r) => r.id)),
        isNull(message.removed)
      )
    )
    .orderBy(desc(saved.createdAt))
    .limit(200);
  return messageViews(ctx, rows.map((r) => r.m));
}

const between = (
  ctx: Ctx,
  roomId: string,
  after: number,
  before: number,
  limit: number,
  fromEnd = false
) =>
  ctx.db
    .select()
    .from(message)
    .where(
      and(
        eq(message.roomId, roomId),
        gt(message.seq, after),
        lt(message.seq, before)
      )
    )
    .orderBy(fromEnd ? desc(message.seq) : asc(message.seq))
    .limit(limit)
    .then((rows) => (fromEnd ? rows.reverse() : rows));

/** The latest 3 replies for each message shown, and what shown replies answer. */
async function marginOf(ctx: Ctx, rows: MessageRow[]) {
  const shown = new Set(rows.map((r) => r.id));
  const answered = rows.filter((r) => r.replyCount > 0).map((r) => r.id);
  const parents = new Set(
    rows.flatMap((r) => (r.replyTo && !shown.has(r.replyTo) ? [r.replyTo] : []))
  );
  const ids = answered.length
    ? await ctx.db.all<{ id: string }>(sql`
        select id from (
          select id, row_number() over (partition by reply_to order by seq desc) as n
          from message
          where reply_to in (select value from json_each(${JSON.stringify(answered)}))
            and removed is null)
        where n <= 3`)
    : [];
  const want = [...ids.map((x) => x.id), ...parents].filter((id) => !shown.has(id));
  if (!want.length) return [];
  return ctx.db.select().from(message).where(inList(message.id, want));
}

async function page(
  ctx: Ctx,
  rows: MessageRow[],
  gaps: Gap[],
  lastSeq: number,
  floor = 1
): Promise<PageOfMessages> {
  const margin = await marginOf(ctx, rows);
  const views = await messageViews(ctx, [...rows, ...margin]);
  const first = rows[0]?.seq ?? lastSeq + 1;
  return {
    messages: views.slice(0, rows.length),
    margin: views.slice(rows.length),
    gaps,
    older: first > floor,
    newer: (rows.at(-1)?.seq ?? lastSeq) < lastSeq && !gaps.some((g) => g.before > lastSeq)
  };
}

const counted = {
  id: message.id,
  seq: message.seq,
  author: message.authorId,
  replies: message.replyCount,
  reacts: message.reactCount,
  photoCount: message.photoCount,
  hasPoll: message.hasPoll,
  names: message.names,
  replyTo: message.replyTo,
  removed: message.removed
};

async function newIn(ctx: Ctx, self: Self, roomId: string, after: number, limit: number) {
  const rows = await ctx.db
    .select(counted)
    .from(message)
    .where(and(eq(message.roomId, roomId), gt(message.seq, after)))
    .orderBy(asc(message.seq))
    .limit(limit);
  return rows.map(
    (r): Counted => ({
      id: r.id,
      seq: r.seq,
      author: r.author,
      replies: r.replies,
      reacts: r.reacts,
      namesMe: r.names.includes(self.id),
      hasPhoto: r.photoCount > 0 || r.hasPoll,
      isReply: Boolean(r.replyTo),
      removed: Boolean(r.removed)
    })
  );
}

const readRow = async (ctx: Ctx, self: Self, roomId: string) =>
  (
    await ctx.db
      .select()
      .from(read)
      .where(and(eq(read.memberId, self.id), eq(read.roomId, roomId)))
  )[0];

/** Opens a room at a message, at the first unread one, or folded. */
export async function open(
  ctx: Ctx,
  self: Self,
  input: { room: string; message?: string; whole?: boolean }
): Promise<OpenedRoom> {
  const where = await needRoom(ctx, self.id, input.room);
  const mark = await readRow(ctx, self, where.id);
  const readSeq = mark?.seq ?? 0;

  if (input.message) {
    const row = await one(ctx, input.message);
    if (!row || row.roomId !== where.id)
      throw new PorchError('not-found', 'That message is not here.');
    const rows = [
      ...(await between(ctx, where.id, 0, row.seq, 30, true)),
      row,
      ...(await between(ctx, where.id, row.seq, where.lastSeq + 1, 40))
    ];
    return {
      ...(await page(ctx, rows, [], where.lastSeq)),
      readSeq,
      target: row.id
    };
  }

  const waiting = where.lastSeq - readSeq;
  const { hoursAway, minMessages, top, minScore } = ctx.config.catchUp;
  if (
    !input.whole &&
    mark?.at &&
    waiting >= minMessages &&
    ctx.now() - mark.at > hoursAway * HOUR
  ) {
    const all = await newIn(ctx, self, where.id, readSeq, 1000);
    const kept = new Set(
      whatMattered(all, self.id, { top, minScore }).map((m) => m.seq)
    );
    // The last 2 lines stay, so you can join in where the talk is now.
    for (const m of all.slice(-2)) kept.add(m.seq);
    if (all.length < 1000 && kept.size < all.length) {
      const before = await between(ctx, where.id, 0, readSeq + 1, 6, true);
      const rows = await ctx.db
        .select()
        .from(message)
        .where(
          and(
            eq(message.roomId, where.id),
            sql`${message.seq} in (select value from json_each(${JSON.stringify([...kept])}))`
          )
        )
        .orderBy(asc(message.seq));
      return {
        ...(await page(
          ctx,
          [...before, ...rows],
          gapsBetween(all, kept, readSeq),
          where.lastSeq
        )),
        readSeq,
        since: mark.at
      };
    }
  }

  const rows =
    waiting > 0
      ? [
          ...(await between(ctx, where.id, 0, readSeq + 1, 20, true)),
          ...(await between(ctx, where.id, readSeq, where.lastSeq + 1, PAGE))
        ]
      : await between(ctx, where.id, 0, where.lastSeq + 1, PAGE, true);
  return { ...(await page(ctx, rows, [], where.lastSeq)), readSeq };
}

/** More of a room: before, after, or between 2 positions. */
export async function more(
  ctx: Ctx,
  self: Self,
  input: { room: string; after?: number; before?: number; end?: boolean }
): Promise<PageOfMessages> {
  const where = await needRoom(ctx, self.id, input.room);
  const backwards = input.after === undefined;
  const limit = input.after !== undefined && input.before !== undefined ? 200 : PAGE;
  const rows = await between(
    ctx,
    where.id,
    input.after ?? 0,
    input.before ?? where.lastSeq + 1,
    limit,
    backwards
  );
  const gaps: Gap[] = [];
  if (input.after !== undefined && input.before !== undefined && rows.length === limit) {
    const last = rows.at(-1)!.seq;
    const [left] = await ctx.db
      .select({ n: sql<number>`count(*)` })
      .from(message)
      .where(
        and(
          eq(message.roomId, where.id),
          gt(message.seq, last),
          lt(message.seq, input.before)
        )
      );
    if (left?.n) gaps.push({ after: last, before: input.before, count: left.n });
  }
  return page(ctx, rows, gaps, where.lastSeq);
}

export async function thread(ctx: Ctx, self: Self, input: { id: string }) {
  const { row } = await needMessage(ctx, self, input.id);
  const root = row.replyTo ? ((await one(ctx, row.replyTo)) ?? row) : row;
  const rows = await ctx.db
    .select()
    .from(message)
    .where(eq(message.replyTo, root.id))
    .orderBy(asc(message.seq))
    .limit(500);
  return messageViews(ctx, [root, ...rows]);
}

export async function markRead(
  ctx: Ctx,
  self: Self,
  input: { room: string; seq: number; unread?: boolean }
) {
  const where = await needRoom(ctx, self.id, input.room);
  const seq = Math.max(0, Math.min(input.seq, where.lastSeq));
  const at = ctx.now();
  await ctx.db.batch([
    ctx.db
      .insert(read)
      .values({ memberId: self.id, roomId: where.id, seq, at })
      .onConflictDoUpdate({
        target: [read.memberId, read.roomId],
        set: {
          // Reading on 1 device never takes back what another has read.
          seq: input.unread ? seq : sql`max(${read.seq}, ${seq})`,
          at
        }
      }),
    bumpSelf(ctx, self.id)
  ]);
  return { ok: true };
}

export async function setNotify(
  ctx: Ctx,
  self: Self,
  input: { room: string; notify: 'all' | 'mentions' | 'nothing' }
) {
  const where = await needRoom(ctx, self.id, input.room);
  await ctx.db.batch([
    ctx.db
      .insert(read)
      .values({
        memberId: self.id,
        roomId: where.id,
        seq: 0,
        notify: input.notify
      })
      .onConflictDoUpdate({
        target: [read.memberId, read.roomId],
        set: { notify: input.notify }
      }),
    bumpSelf(ctx, self.id)
  ]);
  return { ok: true };
}

/** What mattered in every room since this person last read it. */
export async function digest(ctx: Ctx, self: Self): Promise<Digest> {
  const rooms = await readableRooms(ctx, self.id);
  const marks = await ctx.db.select().from(read).where(eq(read.memberId, self.id));
  const { top, minScore } = ctx.config.catchUp;
  const since = Math.max(...marks.map((m) => m.at), self.joinedAt);
  const waiting = rooms.filter(
    (r) =>
      r.lastSeq > (marks.find((m) => m.roomId === r.id)?.seq ?? 0) &&
      marks.find((m) => m.roomId === r.id)?.notify !== 'nothing'
  );
  const lists = await Promise.all(
    waiting.map((r) =>
      newIn(ctx, self, r.id, marks.find((m) => m.roomId === r.id)?.seq ?? 0, 300)
    )
  );
  const all = lists.flat();
  const picked = whatMattered(all, self.id, { top, minScore }).slice(0, 12);
  const rows = picked.length
    ? await ctx.db
        .select()
        .from(message)
        .where(inList(message.id, picked.map((p) => p.id)))
    : [];
  const views = await messageViews(ctx, rows);
  return {
    since,
    items: views
      .sort((a, b) => b.at - a.at)
      .map((m) => ({ m, why: picked.find((p) => p.id === m.id)!.why })),
    rest:
      all.filter((m) => m.author !== self.id && !m.removed).length - views.length
  };
}

export async function search(
  ctx: Ctx,
  self: Self,
  input: {
    words: string;
    from?: string;
    room?: string;
    since?: number;
    until?: number;
    skip?: number;
  }
) {
  const rooms = input.room
    ? [await needRoom(ctx, self.id, input.room)]
    : await readableRooms(ctx, self.id);
  const parts = partsOf(input.words);
  if (
    !parts.length &&
    (input.words.trim() || (!input.from && !input.since && !input.until))
  )
    return { messages: [], more: false };
  const has = (text: string) => sql`instr(${message.find}, ${text}) > 0`;
  const rows = await ctx.db
    .select()
    .from(message)
    .where(
      and(
        inList(message.roomId, rooms.map((r) => r.id)),
        isNull(message.removed),
        input.from ? eq(message.authorId, input.from) : undefined,
        input.since ? gte(message.createdAt, input.since) : undefined,
        input.until ? lte(message.createdAt, input.until) : undefined,
        ...parts.map((p) => has(` ${p}`))
      )
    )
    .orderBy(
      // Whole words first, then words that start the same.
      ...(parts.length ? [desc(and(...parts.map((p) => has(` ${p} `)))!)] : []),
      desc(message.createdAt)
    )
    .limit(31)
    .offset(Math.min(input.skip ?? 0, 3000));
  return {
    messages: await messageViews(ctx, rows.slice(0, 30)),
    more: rows.length > 30
  };
}

export async function reportMessage(
  ctx: Ctx,
  self: Self,
  input: { id: string; reason: string; note: string }
) {
  const { row } = await needMessage(ctx, self, input.id);
  if (row.removed) throw new PorchError('not-found', 'That message was deleted.');
  if (row.authorId === self.id)
    throw new PorchError('invalid', 'You can delete your own message instead.');
  await ctx.db.batch([
    ctx.db
      .insert(report)
      .values({
        id: crypto.randomUUID(),
        messageId: row.id,
        reporterId: self.id,
        reason: input.reason,
        note: cleanLine(input.note, 500),
        body: row.body,
        createdAt: ctx.now()
      })
      .onConflictDoNothing(),
    log(ctx, { kind: 'report', refId: row.id })
  ]);
  return { ok: true };
}

export { DAY, room, roomMember, type RoomRow };
