import { z } from 'zod';
import { config } from '~/porchlight.config';
import { PorchError } from '~/shared/types';
import type { Ctx } from './context';
import { findSelf, findSelfByCursor, isHost, type Self } from './guard';
import * as hosts from './hosts';
import { sync } from './log';
import { emailOff } from './mail';
import * as messages from './messages';
import * as people from './people';

/**
 * Every action the browser can ask for, and who may ask. `run` is the only way
 * in, so an action cannot be reached without its check.
 */
type Access = 'anyone' | 'member' | 'host' | 'owner';

type Action<A extends Access, I, O> = {
  access: A;
  input: z.ZodType<I>;
  run: (
    ctx: Ctx,
    self: A extends 'anyone' ? null : Self,
    input: I
  ) => Promise<O>;
};

const action = <A extends Access, I, O>(
  access: A,
  input: z.ZodType<I>,
  handler: Action<A, I, O>['run']
): Action<A, I, O> => ({ access, input, run: handler });

const id = z.string().regex(/^[\w-]{1,64}$/);
const uuid = z.uuid();
const seq = z.number().int().min(0).max(1e12);
const nothing = z.object({}).optional().transform(() => ({}));
const house = z.enum(Object.keys(config.houses) as [keyof typeof config.houses]);
const notify = z.enum(['all', 'mentions', 'nothing']);
const list = z.array(id).max(300);

export const actions = {
  // Before joining
  peek: action('anyone', z.object({ token: z.string().max(64) }), (c, _, i) => people.peek(c, i)),
  join: action(
    'anyone',
    z.object({
      token: z.string().max(64),
      name: z.string().max(200),
      email: z.email('Check the email address.').max(254),
      password: z.string().min(8, 'Use at least 8 characters.').max(128)
    }),
    (c, _, i) => people.join(c, i)
  ),
  claimOwner: action('anyone', nothing, (c) => people.claimOwner(c)),
  emailOff: action('anyone', z.object({ token: z.string().max(200) }), (c, _, i) => emailOff(c, i)),

  // Everyone who has joined
  boot: action('member', nothing, (c, me) => people.boot(c, me)),
  sync: action(
    'member',
    z.object({
      cursor: z.string().max(600),
      room: id.nullable(),
      typing: z.boolean().optional(), still: z.boolean().optional()
    }),
    sync
  ),
  open: action('member', z.object({ room: id, message: id.optional(), whole: z.boolean().optional() }), messages.open),
  more: action('member', z.object({ room: id, after: seq.optional(), before: seq.optional() }), messages.more),
  thread: action('member', z.object({ id }), messages.thread),
  digest: action('member', nothing, (c, me) => messages.digest(c, me)),
  send: action(
    'member',
    z.object({
      id: uuid,
      room: id,
      body: z.string().max(20_000),
      replyTo: id.optional(),
      photos: z.array(z.object({ id: uuid, alt: z.string().max(1000) })).max(10).optional(),
      poll: z
        .object({
          question: z.string().max(1000),
          options: z.array(z.string().max(500)).max(20),
          multi: z.boolean()
        })
        .optional()
    }),
    messages.send
  ),
  edit: action('member', z.object({ id, body: z.string().max(20_000) }), messages.edit),
  remove: action('member', z.object({ id }), messages.remove),
  react: action('member', z.object({ id, emoji: z.string().max(16), on: z.boolean() }), messages.react),
  vote: action('member', z.object({ id, choices: z.array(z.number().int()).max(20) }), messages.vote),
  pin: action('member', z.object({ id, on: z.boolean() }), messages.pin),
  pinned: action('member', z.object({ room: id }), messages.pinned),
  save: action('member', z.object({ id, on: z.boolean() }), messages.save),
  saved: action('member', nothing, (c, me) => messages.savedMessages(c, me)),
  markRead: action('member', z.object({ room: id, seq, unread: z.boolean().optional() }), messages.markRead),
  notify: action('member', z.object({ room: id, notify }), messages.setNotify),
  search: action(
    'member',
    z.object({
      words: z.string().max(200),
      from: id.optional(),
      room: id.optional(),
      since: z.number().optional(),
      until: z.number().optional(),
      skip: z.number().int().min(0).optional()
    }),
    messages.search
  ),
  report: action(
    'member',
    z.object({
      id,
      reason: z.enum(['Unkind', 'Spam', 'Private information', 'Not safe', 'Something else']),
      note: z.string().max(1000)
    }),
    messages.reportMessage
  ),
  mute: action('member', z.object({ id, on: z.boolean() }), people.muteSomeone),
  direct: action('member', z.object({ people: z.array(id).max(20) }), people.direct),
  profile: action(
    'member',
    z.object({ name: z.string().max(200), about: z.string().max(500), mentionEmails: z.boolean() }),
    people.profile
  ),
  leave: action('member', z.object({ password: z.string().max(128), messages: z.enum(['keep', 'delete']) }), people.leave),

  // Hosts
  createRoom: action(
    'host',
    z.object({ name: z.string().max(200), about: z.string().max(500), house, private: z.boolean(), people: list }),
    hosts.createRoom
  ),
  editRoom: action('host', z.object({ id, name: z.string().max(200), about: z.string().max(500), house }), hosts.editRoom),
  setRoomPeople: action('host', z.object({ id, people: list }), hosts.setRoomPeople),
  closeRoom: action('host', z.object({ id }), hosts.closeRoom),
  invite: action(
    'host',
    z.object({ label: z.string().max(200), days: z.number().int().min(1).max(90), uses: z.number().int().min(1).max(300) }),
    hosts.invite
  ),
  invitations: action('host', nothing, (c) => hosts.invitations(c)),
  revoke: action('host', z.object({ id }), hosts.revoke),
  reports: action('host', nothing, (c, me) => hosts.reports(c, me)),
  closeReport: action('host', z.object({ id, removeMessage: z.boolean() }), hosts.closeReport),
  pause: action('host', z.object({ id, for: z.enum(['hour', 'day', 'week', 'end']) }), hosts.pause),
  removePerson: action('host', z.object({ id, undo: z.boolean().optional() }), hosts.removePerson),
  roster: action('host', nothing, (c) => hosts.roster(c)),
  records: action('host', nothing, (c) => hosts.records(c)),

  // The owner
  setRole: action('owner', z.object({ id, role: z.enum(['host', 'member']) }), hosts.setRole)
};

export type Actions = typeof actions;
export type ActionName = keyof Actions;
export type Input<K extends ActionName> = z.output<Actions[K]['input']>;
export type Output<K extends ActionName> = Awaited<ReturnType<Actions[K]['run']>>;

export async function run<K extends ActionName>(
  ctx: Ctx,
  name: K,
  input: unknown
): Promise<Output<K>> {
  const found = Object.hasOwn(actions, name)
    ? (actions[name] as unknown as Action<Access, unknown, unknown>)
    : null;
  if (!found) throw new PorchError('not-found', 'There is nothing here.');
  let self: Self | null = null;
  if (found.access !== 'anyone') {
    const cursor = (input as { cursor?: unknown } | null)?.cursor;
    self =
      name === 'sync' && typeof cursor === 'string'
        ? await findSelfByCursor(ctx, cursor)
        : await findSelf(ctx);
    if (
      (found.access === 'host' && !isHost(self)) ||
      (found.access === 'owner' && self.role !== 'owner')
    )
      throw new PorchError('forbidden', 'Only hosts can do this.');
  }
  const parsed = found.input.safeParse(input);
  if (!parsed.success)
    throw new PorchError('invalid', parsed.error.issues[0]?.message ?? 'Check what you entered.');
  return found.run(ctx, self as never, parsed.data) as Promise<Output<K>>;
}
