import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import { member, mute, read, room, user } from '~/db/schema';
import { plain } from '~/shared/text';
import { DAY } from '~/shared/time';
import { PorchError } from '~/shared/types';
import { inList, sign, type Ctx } from './context';
import { take, type RoomRow, type Self } from './guard';
import type { MessageRow } from './views';

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Sent because of 1 message, to someone it names who has been away for more
 * than a day. At most 1 a day for each person and 100 a day in total.
 */
export async function emailMentions(
  ctx: Ctx,
  from: Self,
  where: RoomRow,
  row: MessageRow,
  named: string[]
) {
  const now = ctx.now();
  const due = await ctx.db
    .select({ id: member.id, name: member.name, email: user.email })
    .from(member)
    .innerJoin(user, eq(user.id, member.id))
    .where(
      and(
        inList(member.id, named),
        eq(user.emailVerified, true),
        eq(member.mentionEmails, true),
        lt(member.seenAt, now - DAY),
        lt(member.emailedAt, now - DAY),
        lt(member.pausedUntil, now),
        isNull(member.removedAt),
        sql`not exists (select 1 from ${mute} where ${mute.memberId} = ${member.id} and ${mute.mutedId} = ${from.id})`,
        sql`not exists (select 1 from ${read} where ${read.memberId} = ${member.id} and ${read.roomId} = ${where.id} and ${read.notify} = 'nothing')`
      )
    );
  for (const to of due) {
    // Claim the day first, so 2 messages at once send 1 email.
    const [claimed] = await ctx.db
      .update(member)
      .set({ emailedAt: now })
      .where(and(eq(member.id, to.id), lt(member.emailedAt, now - DAY)))
      .returning({ id: member.id });
    if (!claimed) continue;
    const today = new Date(now).toISOString().slice(0, 10);
    if (!(await take(ctx, `email:${today}`, ctx.config.limits.emailsPerDay, DAY)))
      return;
    const { error } = await ctx.sendEmail(
      await mentionEmail(ctx, from, where, row, to)
    );
    if (error) console.warn(`[email] mention: ${error.code}`);
  }
}

async function mentionEmail(
  ctx: Ctx,
  from: Self,
  where: RoomRow,
  row: MessageRow,
  to: { id: string; name: string; email: string }
) {
  const names = await ctx.db
    .select({ id: member.id, name: member.name })
    .from(member)
    .where(inList(member.id, row.names));
  const full = plain(row.body, (id) => names.find((n) => n.id === id)?.name);
  const words = full.length > 280 ? `${full.slice(0, 280).trimEnd()}…` : full;
  const place = where.kind === 'direct' ? 'a direct conversation' : where.name;
  const link = `${ctx.origin}/dashboard/${where.slug}?m=${row.id}`;
  const off = `${ctx.origin}/email-off?t=${await emailOffToken(ctx, to.id)}`;
  const { community, colors } = ctx.config;
  const c = colors.day;
  return {
    to: to.email,
    subject: `${from.name} named you in ${place}`,
    text: `Hi ${to.name},

${from.name} named you in ${place}:

"${words}"

Read it and answer: ${link}

You get at most 1 of these a day, and only when you have been away for more than a day.
Turn them off: ${off}

${community.name}`,
    html: `<!doctype html><html lang="en"><body style="margin:0;background:${c.background};color:${c.text};font-family:Verdana,Arial,sans-serif;font-size:16px;line-height:1.5">
<div style="max-width:520px;margin:0 auto;padding:32px 20px">
<p style="margin:0 0 20px;font-family:Georgia,serif;font-size:20px;font-weight:bold;color:${c.action}">${escapeHtml(community.name)}</p>
<p style="margin:0 0 16px">Hi ${escapeHtml(to.name)},</p>
<p style="margin:0 0 12px"><b style="font-family:Georgia,serif">${escapeHtml(from.name)}</b> named you in ${escapeHtml(place)}:</p>
<p style="margin:0 0 24px;padding:14px 16px;background:${c.surface};border:1px solid ${c.line};border-radius:4px;white-space:pre-line">${escapeHtml(words)}</p>
<p style="margin:0 0 28px"><a href="${escapeHtml(link)}" style="display:inline-block;padding:11px 18px;background:${c.action};color:${c.actionText};text-decoration:none;border-radius:4px;font-weight:bold">Read it and answer</a></p>
<p style="margin:0;color:${c.quiet};font-size:14px">You get at most 1 of these a day, and only when you have been away for more than a day. <a href="${escapeHtml(off)}" style="color:${c.quiet}">Turn them off</a>.</p>
</div></body></html>`
  };
}

export const emailOffToken = async (ctx: Ctx, id: string) =>
  `${id}.${await sign(ctx, `email-off:${id}`)}`;

export async function emailOff(ctx: Ctx, input: { token: string }) {
  const at = input.token.lastIndexOf('.');
  const id = input.token.slice(0, at);
  if (at < 1 || input.token !== (await emailOffToken(ctx, id)))
    throw new PorchError('not-found', 'This link does not work any more.');
  await ctx.db
    .update(member)
    .set({ mentionEmails: false })
    .where(eq(member.id, id));
  return { ok: true };
}

export { room };
