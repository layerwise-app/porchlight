import type { HouseKey } from '~/porchlight.config';

export type Role = 'owner' | 'host' | 'member';
export type Notify = 'all' | 'mentions' | 'nothing';
export type RoomKind = 'open' | 'private' | 'direct';

export type Photo = {
  id: string;
  width: number;
  height: number;
  alt: string;
  /** Set for sample photos. Real photos are served from /api/photos/<id>. */
  src?: string;
};

export type PollView = {
  question: string;
  multi: boolean;
  options: string[];
  /** For each choice, the people who picked it. */
  votes: string[][];
};

export type Message = {
  id: string;
  room: string;
  /** Position in the room, given by the server. */
  seq: number;
  author: string;
  body: string;
  at: number;
  editedAt?: number;
  removed?: 'author' | 'host';
  /** The message this one answers in the margin. */
  replyTo?: string;
  replies: number;
  names: string[];
  photos: Photo[];
  poll?: PollView;
  reactions: Record<string, string[]>;
  pinned?: boolean;
};

export type Person = {
  id: string;
  name: string;
  role: Role;
  about: string;
  joinedAt: number;
  here: boolean;
  /** The room they are in, when you can see it. */
  room: string | null;
  gone?: boolean;
};

export type Room = {
  id: string;
  slug: string;
  kind: RoomKind;
  name: string;
  about: string;
  house: HouseKey;
  position: number;
  /** Only for private rooms and direct conversations. */
  people?: string[];
  lastSeq: number;
  lastAt: number;
  /** Times of messages in the last hour. */
  hour: number[];
  readSeq: number;
  readAt: number;
  unread: number;
  /** Unread messages that name you or answer you. */
  named: number;
  notify: Notify;
};

export type SelfState = {
  reads: Record<
    string,
    { seq: number; at: number; unread: number; named: number; notify: Notify }
  >;
  saved: string[];
  muted: string[];
};

export type Me = {
  id: string;
  name: string;
  role: Role;
  about: string;
  email: string;
  emailConfirmed: boolean;
  mentionEmails: boolean;
};

export type Boot = {
  me: Me;
  people: Person[];
  rooms: Room[];
  saved: string[];
  muted: string[];
  cursor: string;
  now: number;
};

export type Change =
  | { k: 'message'; m: Message }
  | { k: 'room'; r: Room }
  | { k: 'room-gone'; id: string }
  | { k: 'person'; p: Person }
  | { k: 'here'; id: string; here: boolean; room: string | null }
  | { k: 'typing'; id: string; room: string }
  | { k: 'self'; s: SelfState }
  | { k: 'reports'; open: number };

export type SyncAnswer = {
  cursor: string;
  changes: Change[];
  /** The cursor was too old: load everything again. */
  reset?: true;
  now: number;
};

/** Messages left out between two that are shown. */
export type Gap = { after: number; before: number; count: number };

export type PageOfMessages = {
  messages: Message[];
  /** Replies to messages on this page that fall outside it. */
  margin: Message[];
  gaps: Gap[];
  older: boolean;
  newer: boolean;
};

export type OpenedRoom = PageOfMessages & {
  readSeq: number;
  /** Set when the room was folded to what mattered. */
  since?: number;
  target?: string;
};

export type DigestItem = { m: Message; why: string[] };
export type Digest = { since: number; items: DigestItem[]; rest: number };

export type Invitation = {
  id: string;
  label: string;
  expiresAt: number;
  maxUses: number;
  uses: number;
  revoked: boolean;
  by: string;
  createdAt: number;
};

export type ReportView = {
  id: string;
  reason: string;
  note: string;
  reporter: string;
  createdAt: number;
  status: 'open' | 'closed';
  /** The message as it was when it was reported. */
  message: Message;
  around: Message[];
  roomName: string;
};

export type HostRecord = {
  id: string;
  host: string;
  action: string;
  target: string | null;
  detail: string;
  at: number;
};

export type PersonAdmin = {
  id: string;
  name: string;
  role: Role;
  pausedUntil: number | null;
  removed: boolean;
  joinedAt: number;
};

export class PorchError extends Error {
  constructor(
    readonly code:
      | 'signed-out'
      | 'paused'
      | 'removed'
      | 'forbidden'
      | 'not-found'
      | 'invalid'
      | 'slow-down'
      | 'full'
      | 'taken'
      | 'offline'
      | 'failed',
    message: string,
    readonly until?: number
  ) {
    super(message);
  }
}
