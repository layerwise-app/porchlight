import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex
} from 'drizzle-orm/sqlite-core';

// Better Auth tables. After adding an auth plugin, run
// `pnpm run auth:generate --yes`, copy only its new tables and columns from the
// generated `auth-schema.ts` into this section, then delete that file.

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' })
    .notNull()
    .default(false),
  image: text('image'),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .notNull()
    .$defaultFn(() => new Date()),
  role: text('role'),
  banned: integer('banned', { mode: 'boolean' }).default(false),
  banReason: text('ban_reason'),
  banExpires: integer('ban_expires', { mode: 'timestamp' })
});

export const session = sqliteTable('session', {
  id: text('id').primaryKey(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  impersonatedBy: text('impersonated_by')
});

export const account = sqliteTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: integer('access_token_expires_at', {
    mode: 'timestamp'
  }),
  refreshTokenExpiresAt: integer('refresh_token_expires_at', {
    mode: 'timestamp'
  }),
  scope: text('scope'),
  password: text('password'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull()
});

export const verification = sqliteTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(
    () => new Date()
  ),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(
    () => new Date()
  )
});

// Porchlight tables. Times are milliseconds. A person's `id` in every table
// below is their Better Auth user id. Rows that messages point to are kept
// (and emptied) when a person leaves, so conversations stay in order.

export const member = sqliteTable(
  'member',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    /** Lowercase name. Names are unique so that mentions are clear. */
    nameKey: text('name_key').notNull(),
    role: text('role').$type<'owner' | 'host' | 'member'>().notNull(),
    about: text('about').notNull().default(''),
    joinedAt: integer('joined_at').notNull(),
    invitationId: text('invitation_id'),
    pausedUntil: integer('paused_until').notNull().default(0),
    removedAt: integer('removed_at'),
    leftAt: integer('left_at'),
    /** Last request while here, or 0 when away. */
    hereAt: integer('here_at').notNull().default(0),
    hereRoom: text('here_room'),
    seenAt: integer('seen_at').notNull().default(0),
    /** Goes up when their own reads, saves, or choices change. */
    selfVersion: integer('self_version').notNull().default(0),
    mentionEmails: integer('mention_emails', { mode: 'boolean' })
      .notNull()
      .default(true),
    emailedAt: integer('emailed_at').notNull().default(0)
  },
  (t) => [
    uniqueIndex('member_name_key_idx').on(t.nameKey),
    index('member_here_at_idx').on(t.hereAt)
  ]
);

export const room = sqliteTable(
  'room',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    kind: text('kind').$type<'open' | 'private' | 'direct'>().notNull(),
    name: text('name').notNull(),
    about: text('about').notNull().default(''),
    house: text('house').notNull(),
    position: integer('position').notNull().default(0),
    /** The people in a direct conversation, sorted, so it is found again. */
    directKey: text('direct_key'),
    lastSeq: integer('last_seq').notNull().default(0),
    lastAt: integer('last_at').notNull().default(0),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    closedAt: integer('closed_at')
  },
  (t) => [
    uniqueIndex('room_slug_idx').on(t.slug),
    uniqueIndex('room_direct_key_idx').on(t.directKey)
  ]
);

/** People in private rooms and direct conversations. */
export const roomMember = sqliteTable(
  'room_member',
  {
    roomId: text('room_id').notNull(),
    memberId: text('member_id').notNull(),
    addedAt: integer('added_at').notNull()
  },
  (t) => [
    primaryKey({ columns: [t.roomId, t.memberId] }),
    index('room_member_member_idx').on(t.memberId)
  ]
);

export const message = sqliteTable(
  'message',
  {
    /** Made in the browser, so sending again never posts twice. */
    id: text('id').primaryKey(),
    roomId: text('room_id').notNull(),
    /** Position in the room, given when the row is written. */
    seq: integer('seq').notNull(),
    authorId: text('author_id').notNull(),
    body: text('body').notNull(),
    /** Lowercase words with names filled in, for search. See shared/find.ts. */
    find: text('find').notNull().default(''),
    createdAt: integer('created_at').notNull(),
    editedAt: integer('edited_at'),
    removed: text('removed').$type<'author' | 'host'>(),
    replyTo: text('reply_to'),
    replyCount: integer('reply_count').notNull().default(0),
    reactCount: integer('react_count').notNull().default(0),
    photoCount: integer('photo_count').notNull().default(0),
    hasPoll: integer('has_poll', { mode: 'boolean' }).notNull().default(false),
    names: text('names', { mode: 'json' }).$type<string[]>().notNull(),
    pinnedAt: integer('pinned_at')
  },
  (t) => [
    uniqueIndex('message_room_seq_idx').on(t.roomId, t.seq),
    index('message_room_created_idx').on(t.roomId, t.createdAt),
    index('message_author_created_idx').on(t.authorId, t.createdAt),
    index('message_reply_to_idx').on(t.replyTo, t.seq)
  ]
);

/** Who a message names or answers, for counts and catching up. */
export const mention = sqliteTable(
  'mention',
  {
    memberId: text('member_id').notNull(),
    roomId: text('room_id').notNull(),
    seq: integer('seq').notNull(),
    messageId: text('message_id').notNull()
  },
  (t) => [
    primaryKey({ columns: [t.memberId, t.roomId, t.seq] }),
    index('mention_message_idx').on(t.messageId)
  ]
);

export const reaction = sqliteTable(
  'reaction',
  {
    messageId: text('message_id').notNull(),
    memberId: text('member_id').notNull(),
    emoji: text('emoji').notNull(),
    createdAt: integer('created_at').notNull()
  },
  (t) => [
    primaryKey({ columns: [t.messageId, t.emoji, t.memberId] }),
    index('reaction_member_idx').on(t.memberId)
  ]
);

/** How far each person has read each room, and what they want to hear. */
export const read = sqliteTable(
  'read',
  {
    memberId: text('member_id').notNull(),
    roomId: text('room_id').notNull(),
    seq: integer('seq').notNull().default(0),
    at: integer('at').notNull().default(0),
    notify: text('notify').$type<'all' | 'mentions' | 'nothing'>()
  },
  (t) => [primaryKey({ columns: [t.memberId, t.roomId] })]
);

export const attachment = sqliteTable(
  'attachment',
  {
    id: text('id').primaryKey(),
    messageId: text('message_id'),
    roomId: text('room_id').notNull(),
    memberId: text('member_id').notNull(),
    /** Storage key. Links are never saved. */
    key: text('key').notNull(),
    type: text('type').notNull(),
    bytes: integer('bytes').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    alt: text('alt').notNull().default(''),
    position: integer('position').notNull().default(0),
    createdAt: integer('created_at').notNull()
  },
  (t) => [
    index('attachment_message_idx').on(t.messageId),
    index('attachment_member_idx').on(t.memberId, t.messageId)
  ]
);

export const poll = sqliteTable('poll', {
  messageId: text('message_id').primaryKey(),
  question: text('question').notNull(),
  options: text('options', { mode: 'json' }).$type<string[]>().notNull(),
  multi: integer('multi', { mode: 'boolean' }).notNull().default(false)
});

export const pollVote = sqliteTable(
  'poll_vote',
  {
    messageId: text('message_id').notNull(),
    memberId: text('member_id').notNull(),
    choice: integer('choice').notNull()
  },
  (t) => [
    primaryKey({ columns: [t.messageId, t.memberId, t.choice] }),
    index('poll_vote_member_idx').on(t.memberId)
  ]
);

export const saved = sqliteTable(
  'saved',
  {
    memberId: text('member_id').notNull(),
    messageId: text('message_id').notNull(),
    createdAt: integer('created_at').notNull()
  },
  (t) => [primaryKey({ columns: [t.memberId, t.messageId] })]
);

export const mute = sqliteTable(
  'mute',
  {
    memberId: text('member_id').notNull(),
    mutedId: text('muted_id').notNull()
  },
  (t) => [primaryKey({ columns: [t.memberId, t.mutedId] })]
);

export const invitation = sqliteTable(
  'invitation',
  {
    id: text('id').primaryKey(),
    /** SHA-256 of the link's 128-bit token. The token itself is not kept. */
    tokenHash: text('token_hash').notNull(),
    label: text('label').notNull().default(''),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    maxUses: integer('max_uses').notNull(),
    uses: integer('uses').notNull().default(0),
    revokedAt: integer('revoked_at')
  },
  (t) => [uniqueIndex('invitation_token_idx').on(t.tokenHash)]
);

export const report = sqliteTable(
  'report',
  {
    id: text('id').primaryKey(),
    messageId: text('message_id').notNull(),
    reporterId: text('reporter_id').notNull(),
    reason: text('reason').notNull(),
    note: text('note').notNull().default(''),
    /** The words when it was reported. Emptied when the report is closed. */
    body: text('body').notNull(),
    createdAt: integer('created_at').notNull(),
    closedAt: integer('closed_at'),
    closedBy: text('closed_by')
  },
  (t) => [
    uniqueIndex('report_once_idx').on(t.messageId, t.reporterId),
    index('report_closed_idx').on(t.closedAt, t.createdAt)
  ]
);

export const hostRecord = sqliteTable(
  'host_record',
  {
    id: text('id').primaryKey(),
    hostId: text('host_id').notNull(),
    action: text('action').notNull(),
    targetId: text('target_id'),
    detail: text('detail').notNull().default(''),
    createdAt: integer('created_at').notNull()
  },
  (t) => [index('host_record_created_idx').on(t.createdAt)]
);

/** The ordered log that every screen's cursor reads. Holds no words. */
export const change = sqliteTable(
  'change',
  {
    seq: integer('seq').primaryKey({ autoIncrement: true }),
    kind: text('kind')
      .$type<
        'message' | 'room' | 'room-gone' | 'person' | 'here' | 'typing' | 'report'
      >()
      .notNull(),
    roomId: text('room_id'),
    /** When set, only this person receives the change. */
    toId: text('to_id'),
    refId: text('ref_id').notNull(),
    /** Stops a repeated request from logging twice. */
    once: text('once'),
    createdAt: integer('created_at').notNull()
  },
  (t) => [
    uniqueIndex('change_once_idx').on(t.once),
    index('change_created_idx').on(t.createdAt)
  ]
);

/** Counters for limits. Keys are keyed hashes, never addresses. */
export const tally = sqliteTable(
  'tally',
  {
    key: text('key').primaryKey(),
    count: integer('count').notNull(),
    expiresAt: integer('expires_at').notNull()
  },
  (t) => [index('tally_expires_idx').on(t.expiresAt)]
);
