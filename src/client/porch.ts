import { config } from '~/porchlight.config';
import type { Input } from '~/server/actions';
import { HOUR } from '~/shared/time';
import {
  PorchError,
  type Change,
  type Gap,
  type Me,
  type Message,
  type Notify,
  type OpenedRoom,
  type PageOfMessages,
  type Person,
  type Room,
  type SyncAnswer
} from '~/shared/types';
import type { Backend } from './backend';
import { blobs } from './blobs';
import { keep, recall } from './keep';

export type DraftPhoto = {
  id: string;
  width: number;
  height: number;
  alt: string;
  state: 'sending' | 'ready' | 'failed';
  error?: string;
};
export type Draft = { text: string; photos: DraftPhoto[]; replyTo?: string };

/** A message on its way. It keeps its ID, so trying again is always safe. */
export type Outgoing = {
  id: string;
  room: string;
  body: string;
  replyTo?: string;
  photos: DraftPhoto[];
  poll?: { question: string; options: string[]; multi: boolean };
  at: number;
  state: 'sending' | 'failed';
  error?: string;
  /** Failed because of the connection, so it goes by itself later. */
  waits?: boolean;
};

export type OpenRoom = {
  ids: string[];
  gaps: Gap[];
  older: boolean;
  newer: boolean;
  /** Where the "new" line is drawn. Fixed while the room is open. */
  line: number;
  since?: number;
  target?: string;
  /** Goes up each time the room is opened again, to place the scroll. */
  opened: number;
  /** Anything numbered after this belongs in the view, whenever it arrives. */
  end: number;
};

export type State = {
  status: 'loading' | 'ready' | 'paused' | 'removed' | 'signed-out' | 'failed';
  until?: number;
  me: Me;
  people: Record<string, Person>;
  rooms: Record<string, Room>;
  messages: Record<string, Message>;
  open: Record<string, OpenRoom>;
  problem: Record<string, string>;
  saved: ReadonlySet<string>;
  muted: ReadonlySet<string>;
  typing: Record<string, { room: string; until: number }>;
  outgoing: Outgoing[];
  drafts: Record<string, Draft>;
  online: boolean;
  reports: number;
  now: number;
};

const NOBODY: Me = {
  id: '', name: '', role: 'member', about: '', email: '',
  emailConfirmed: true, mentionEmails: true
};

const empty: State = {
  status: 'loading', me: NOBODY, people: {}, rooms: {}, messages: {}, open: {},
  problem: {}, saved: new Set(), muted: new Set(), typing: {}, outgoing: [],
  drafts: {}, online: true, reports: 0, now: 0
};

const { steps, stepAfter } = config.polling;
const RETRY = [800, 2500];

export class Porch {
  private state: State = empty;
  private listeners = new Set<() => void>();
  private cursor = '';
  /** The room this tab shows, and the room the person is in: the last one
      they walked into, in any tab. */
  private at: string | null = null;
  private here: string | null = null;
  /** The server knows about the last move. */
  private still = false;
  private lastLively = Date.now();
  private typingRoom: string | null = null;
  private typingSent = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private asking = false;
  private askAgain = false;
  private leading = false;
  private releaseLead: (() => void) | undefined;
  private waitLead: AbortController | undefined;
  private channel: BroadcastChannel | undefined;
  private catchingUp = false;
  private sendingRooms = new Set<string>();
  private readTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private keepUnread = new Set<string>();
  /** The last number heard from the log in each room, for counting unread. */
  private heardSeq = new Map<string, number>();
  private stopping: (() => void)[] = [];

  constructor(readonly backend: Backend, state?: Partial<State>) {
    if (state) this.state = { ...empty, ...state };
    for (const r of Object.values(this.state.rooms)) this.heardSeq.set(r.id, r.lastSeq);
  }

  // --- State -------------------------------------------------------------

  get = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  private set(change: Partial<State>) {
    this.state = { ...this.state, ...change };
    for (const l of this.listeners) l();
  }

  nameOf = (id: string) => this.state.people[id]?.name;
  room = (id: string) => this.state.rooms[id];

  // --- Starting and stopping ---------------------------------------------

  async start() {
    this.lastLively = Date.now();
    const on = (target: EventTarget, type: string, run: (e: Event) => void) => {
      target.addEventListener(type, run);
      this.stopping.push(() => target.removeEventListener(type, run));
    };
    on(document, 'visibilitychange', () => this.visible());
    on(window, 'focus', () => this.stand());
    on(window, 'online', () => this.back());
    on(window, 'offline', () => this.set({ online: false }));
    const clock = setInterval(() => this.tick(), 20_000);
    this.stopping.push(() => clearInterval(clock));
    await this.load();
  }

  stop() {
    clearTimeout(this.timer);
    this.waitLead?.abort();
    this.releaseLead?.();
    this.channel?.close();
    for (const s of this.stopping.splice(0)) s();
  }

  private async load() {
    try {
      const boot = await this.backend.ask('boot', {});
      this.cursor = boot.cursor;
      const first = !this.state.me.id;
      if (first) this.restore(boot.me.id);
      this.heardSeq = new Map(boot.rooms.map((r) => [r.id, r.lastSeq]));
      this.set({
        status: 'ready',
        me: boot.me,
        people: this.withMe(Object.fromEntries(boot.people.map((p) => [p.id, p])), boot.me.id),
        rooms: Object.fromEntries(boot.rooms.map((r) => [r.id, r])),
        saved: new Set(boot.saved),
        muted: new Set(boot.muted),
        reports: boot.reports,
        now: boot.now,
        online: true
      });
      if (first && !this.backend.sample) {
        this.channel = new BroadcastChannel(`porch:${boot.me.id}`);
        this.channel.onmessage = (e: MessageEvent<FromTab>) => this.heard(e.data);
      }
      this.visible();
      void this.flush();
    } catch (error) {
      this.stopFor(error);
    }
  }

  /** Paused, removed, and signed-out people see that instead of the street. */
  private stopFor(error: unknown): boolean {
    if (!(error instanceof PorchError)) {
      if (this.state.status === 'loading') this.set({ status: 'failed' });
      return false;
    }
    if (['paused', 'removed', 'signed-out'].includes(error.code)) {
      clearTimeout(this.timer);
      this.set({
        status: error.code as State['status'],
        until: error.until,
        rooms: {}, messages: {}, open: {}, people: {}
      });
      return true;
    }
    if (error.code === 'offline') this.set({ online: false });
    if (this.state.status === 'loading') this.set({ status: 'failed' });
    return false;
  }

  retry = () => {
    this.set({ status: 'loading' });
    void this.load();
  };

  private restore(me: string) {
    if (this.backend.sample) return;
    const outgoing = recall<Outgoing[]>(`out:${me}`) ?? [];
    this.set({
      drafts: recall<State['drafts']>(`drafts:${me}`) ?? {},
      outgoing: outgoing.map((o) => ({ ...o, state: 'sending' }))
    });
    // An upload that a reload cut off starts again.
    for (const [room, draft] of Object.entries(this.state.drafts))
      for (const p of draft.photos) if (p.state === 'sending') void this.sendPhoto(room, p.id);
  }
  private save() {
    if (this.backend.sample || !this.state.me.id) return;
    keep(`out:${this.state.me.id}`, this.state.outgoing);
    keep(`drafts:${this.state.me.id}`, this.state.drafts);
  }

  private tick() {
    const now = this.backend.now();
    const old = now - HOUR;
    const rooms = { ...this.state.rooms };
    let changed = false;
    for (const r of Object.values(rooms))
      if (r.hour.some((at) => at < old)) {
        rooms[r.id] = { ...r, hour: r.hour.filter((at) => at >= old) };
        changed = true;
      }
    this.set(changed ? { now, rooms } : { now });
  }

  // --- The loop -------------------------------------------------------------
  // 1 tab of a person asks the server, and tells the others what it heard.

  private visible() {
    if (this.state.status !== 'ready') return;
    if (document.visibilityState === 'hidden') {
      clearTimeout(this.timer);
      this.waitLead?.abort();
      this.releaseLead?.();
      return;
    }
    this.lastLively = Date.now();
    this.still = false;
    this.tick();
    if (this.backend.sample || !navigator.locks) {
      this.leading = true;
      this.askNow();
      return;
    }
    if (this.leading || this.waitLead) return;
    const wait = (this.waitLead = new AbortController());
    navigator.locks
      .request(`porch-loop:${this.state.me.id}`, { signal: wait.signal }, () => {
        this.waitLead = undefined;
        if (document.visibilityState === 'hidden') return;
        this.leading = true;
        this.askNow();
        return new Promise<void>((done) => {
          this.releaseLead = () => {
            this.leading = false;
            this.releaseLead = undefined;
            done();
          };
        });
      })
      .catch(() => {
        if (this.waitLead === wait) this.waitLead = undefined;
      });
    // Another tab may hold the loop. Ask once now, so coming back is instant.
    this.askOnce();
  }

  private back() {
    this.set({ online: true });
    this.lastLively = Date.now();
    this.askNow();
    void this.flush();
  }

  /** Something happened, so ask quickly again for a while. */
  lively() {
    this.lastLively = Date.now();
    if (this.leading) this.schedule();
    else this.tell({ t: 'lively' });
  }

  private delay() {
    const quiet = (Date.now() - this.lastLively) / 1000;
    const step = Math.min(steps.length - 1, Math.floor(quiet / stepAfter));
    return (this.state.online ? steps[step]! : 5) * 1000;
  }

  private schedule() {
    clearTimeout(this.timer);
    if (this.leading && this.state.status === 'ready')
      this.timer = setTimeout(() => this.askNow(), this.delay());
  }

  askNow() {
    clearTimeout(this.timer);
    if (this.leading) void this.askOnce().finally(() => this.schedule());
    else this.tell({ t: 'ask' });
  }

  private async askOnce(): Promise<void> {
    if (this.asking) {
      this.askAgain = true;
      return;
    }
    if (this.state.status !== 'ready') return;
    this.asking = true;
    const from = this.cursor;
    const typing = this.typingRoom !== null && this.typingRoom === this.here;
    const { still } = this;
    this.typingRoom = null;
    this.still = true;
    try {
      const answer = await this.backend.ask('sync', {
        cursor: from,
        room: this.here,
        ...(typing ? { typing } : {}),
        ...(still ? { still } : {})
      });
      const wasOffline = !this.state.online;
      if (wasOffline) this.set({ online: true });
      if (answer.reset) {
        await this.reload();
        this.tell({ t: 'reset' });
        return;
      }
      this.cursor = answer.cursor;
      this.apply(answer, true);
      this.tell({ t: 'heard', from, answer, catchUp: this.catchingUp });
      this.catchingUp = false;
      if (wasOffline) void this.flush();
    } catch (error) {
      if (!still) this.still = false;
      this.stopFor(error);
    } finally {
      this.asking = false;
      if (this.askAgain) {
        this.askAgain = false;
        void this.askOnce();
      }
    }
  }

  private tell(message: FromTab) {
    this.channel?.postMessage(message);
  }

  private heard(message: FromTab) {
    if (this.state.status !== 'ready') return;
    if (message.t === 'heard') {
      this.apply(message.answer, true);
      if (message.from === this.cursor || message.catchUp) {
        if (!this.catchingUp) this.cursor = message.answer.cursor;
      } else if (!this.catchingUp) {
        // This tab missed something in between. Fill the gap itself, once.
        this.catchingUp = true;
        void this.askOnce();
      }
    } else if (message.t === 'reset') void this.reload();
    else if (message.t === 'message') this.apply({ changes: [{ k: 'message', m: message.m }] });
    else if (message.t === 'here') {
      this.here = message.room;
      this.still = false;
      this.set({ people: this.withMe(this.state.people) });
    }
    else if (message.t === 'typing') {
      this.typingRoom = message.room;
      if (this.leading) this.askNow();
    } else if (this.leading) {
      this.lastLively = Date.now();
      if (message.t === 'ask') this.askNow();
      else this.schedule();
    }
  }

  private async reload() {
    const open = Object.keys(this.state.open);
    await this.load();
    if (this.at && open.includes(this.at)) await this.enter(this.at);
    else this.set({ open: {} });
  }

  // --- Changes -------------------------------------------------------------

  private apply({ changes }: Pick<SyncAnswer, 'changes'>, fromLog?: boolean) {
    if (!changes.length) {
      this.dropOldTyping();
      return;
    }
    const s = this.state;
    const next: Partial<State> = {};
    const people = { ...s.people };
    const rooms = { ...s.rooms };
    const messages = { ...s.messages };
    const open = { ...s.open };
    const typing = { ...s.typing };
    let outgoing = s.outgoing;
    let lively = false;

    for (const c of changes as Change[]) {
      if (c.k === 'person') people[c.p.id] = c.p;
      else if (c.k === 'here') {
        const p = people[c.id];
        if (p) people[c.id] = { ...p, here: c.here, room: c.room };
        if (typing[c.id]?.room !== c.room) delete typing[c.id];
      } else if (c.k === 'typing') {
        typing[c.id] = { room: c.room, until: Date.now() + 6000 };
        lively = true;
      } else if (c.k === 'room') {
        const mine = rooms[c.r.id];
        if (!this.heardSeq.has(c.r.id)) this.heardSeq.set(c.r.id, c.r.lastSeq);
        rooms[c.r.id] = mine ? { ...c.r, unread: mine.unread, named: mine.named, readSeq: mine.readSeq } : c.r;
      } else if (c.k === 'room-gone') {
        delete rooms[c.id];
        delete open[c.id];
        for (const m of Object.values(messages))
          if (m.room === c.id) delete messages[m.id];
      } else if (c.k === 'reports') next.reports = c.open;
      else if (c.k === 'self') {
        for (const [id, r] of Object.entries(c.s.reads)) {
          const room = rooms[id];
          if (room)
            rooms[id] = {
              ...room, readSeq: r.seq, readAt: r.at, unread: r.unread,
              named: r.named, notify: r.notify
            };
        }
        next.saved = new Set(c.s.saved);
        next.muted = new Set(c.s.muted);
      } else {
        const { m } = c;
        const before = messages[m.id];
        messages[m.id] = m;
        outgoing = outgoing.filter((o) => o.id !== m.id);
        const room = rooms[m.room];
        if (!room) continue;
        const mine = m.author === s.me.id;
        // My own message can come back before one with a lower number, so what
        // is new is decided by the log, not by the highest number on screen.
        const isNew = m.seq > (this.heardSeq.get(room.id) ?? room.lastSeq);
        if (isNew && fromLog) this.heardSeq.set(room.id, m.seq);
        if (isNew) {
          lively = true;
          delete typing[m.author];
          const counts = !mine && !m.removed && m.seq > room.readSeq;
          const talk = !before && m.at > this.backend.now() - HOUR;
          rooms[m.room] = {
            ...room,
            lastSeq: Math.max(room.lastSeq, m.seq),
            lastAt: Math.max(room.lastAt, m.at),
            hour: talk ? [...room.hour, m.at] : room.hour,
            unread: room.unread + (counts ? 1 : 0),
            named: room.named + (counts && m.names.includes(s.me.id) ? 1 : 0)
          };
        } else if (before && !before.removed && m.removed && !mine && m.seq > room.readSeq) {
          rooms[m.room] = {
            ...room,
            unread: Math.max(0, room.unread - 1),
            named: Math.max(0, room.named - (before.names.includes(s.me.id) ? 1 : 0))
          };
        }
        const view = open[m.room];
        if (view && !view.newer && m.seq > view.end && !view.ids.includes(m.id)) {
          const covered = view.gaps.some((g) => m.seq > g.after && m.seq < g.before);
          if (!covered) {
            let at = view.ids.length;
            while (at > 0 && (messages[view.ids[at - 1]!]?.seq ?? 0) > m.seq) at -= 1;
            open[m.room] = { ...view, ids: [...view.ids.slice(0, at), m.id, ...view.ids.slice(at)] };
          }
        }
      }
    }
    if (lively) this.lastLively = Date.now();
    this.set({ ...next, people: this.withMe(people), rooms, messages, open, typing, outgoing });
    if (outgoing !== s.outgoing) this.save();
    this.dropOldTyping();
  }

  private dropOldTyping() {
    const now = Date.now();
    const live = Object.entries(this.state.typing).filter(([, t]) => t.until > now);
    if (live.length !== Object.keys(this.state.typing).length)
      this.set({ typing: Object.fromEntries(live) });
    if (live.length) setTimeout(() => this.dropOldTyping(), 1500);
  }

  // --- Being in a room -----------------------------------------------------

  goTo(room: string | null) {
    this.at = room;
    if (room) this.keepUnread.delete(room);
    this.stand();
    this.lively();
    if (this.leading) this.askNow();
  }
  /** You are in the room you look at, before the server has heard of it. */
  private stand() {
    this.here = this.at;
    this.still = false;
    this.set({ people: this.withMe(this.state.people) });
    this.tell({ t: 'here', room: this.here });
  }
  private withMe(people: State['people'], id = this.state.me.id) {
    const me = people[id];
    if (!me || (me.here && me.room === this.here)) return people;
    return { ...people, [id]: { ...me, here: true, room: this.here } };
  }

  async enter(room: string, message?: string, whole?: boolean) {
    this.set({ problem: { ...this.state.problem, [room]: '' } });
    try {
      const opened = await this.backend.ask('open', { room, message, whole });
      this.show(room, opened, whole);
    } catch (error) {
      if (this.stopFor(error)) return;
      const text = error instanceof PorchError ? error.message : 'This room did not open.';
      this.set({ problem: { ...this.state.problem, [room]: text } });
    }
  }

  private add(page: PageOfMessages) {
    const messages = { ...this.state.messages };
    for (const m of [...page.messages, ...page.margin]) messages[m.id] = m;
    return messages;
  }

  private show(room: string, page: OpenedRoom, whole?: boolean) {
    const before = this.state.open[room];
    this.set({
      messages: this.add(page),
      open: {
        ...this.state.open,
        [room]: {
          ids: page.messages.map((m) => m.id),
          gaps: page.gaps,
          older: page.older,
          newer: page.newer,
          // Unfolding a room keeps the line where it was.
          line: whole && before ? before.line : page.readSeq,
          since: page.since,
          target: page.target,
          opened: (before?.opened ?? 0) + 1,
          end: page.messages.at(-1)?.seq ?? 0
        }
      }
    });
  }

  private busy = new Set<string>();
  async more(room: string, way: 'older' | 'newer' | Gap) {
    const view = this.state.open[room];
    const key = `${room}:${typeof way === 'string' ? way : way.after}`;
    if (!view || this.busy.has(key)) return;
    this.busy.add(key);
    try {
      const { messages } = this.state;
      const first = messages[view.ids[0] ?? '']?.seq ?? 1;
      const last = messages[view.ids.at(-1) ?? '']?.seq ?? 0;
      const page = await this.backend.ask(
        'more',
        way === 'older'
          ? { room, before: first }
          : way === 'newer'
            ? { room, after: last }
            : { room, after: way.after, before: way.before }
      );
      const now = this.state.open[room];
      if (!now) return;
      const all = this.add(page);
      const ids = [...new Set([...now.ids, ...page.messages.map((m) => m.id)])].sort(
        (a, b) => all[a]!.seq - all[b]!.seq
      );
      this.set({
        messages: all,
        open: {
          ...this.state.open,
          [room]: {
            ...now,
            ids,
            older: way === 'older' ? page.older : now.older,
            newer: way === 'newer' ? page.newer : now.newer,
            end: way === 'newer' ? (all[ids.at(-1) ?? '']?.seq ?? now.end) : now.end,
            gaps:
              typeof way === 'string'
                ? now.gaps
                : [...now.gaps.filter((g) => g.after !== way.after), ...page.gaps]
          }
        }
      });
    } catch (error) {
      this.stopFor(error);
    } finally {
      this.busy.delete(key);
    }
  }

  async thread(id: string) {
    const list = await this.backend.ask('thread', { id });
    const messages = { ...this.state.messages };
    for (const m of list) messages[m.id] = m;
    this.set({ messages });
  }

  /** The reader has seen everything up to `seq`. Sent at most once a second. */
  seen(roomId: string, seq: number) {
    const room = this.state.rooms[roomId];
    if (!room || seq <= room.readSeq || this.keepUnread.has(roomId)) return;
    const left = Object.values(this.state.messages).filter(
      (m) => m.room === roomId && m.seq > seq && m.author !== this.state.me.id && !m.removed
    );
    const atEnd = seq >= room.lastSeq;
    this.setRoom(roomId, {
      readSeq: seq,
      readAt: this.backend.now(),
      unread: atEnd ? 0 : Math.max(left.length, Math.min(room.unread, room.lastSeq - seq)),
      named: atEnd ? 0 : left.filter((m) => m.names.includes(this.state.me.id)).length
    });
    clearTimeout(this.readTimers.get(roomId));
    this.readTimers.set(
      roomId,
      setTimeout(() => {
        const now = this.state.rooms[roomId]?.readSeq;
        if (now && !this.keepUnread.has(roomId))
          void this.backend.ask('markRead', { room: roomId, seq: now }).catch(() => {});
      }, 1000)
    );
  }

  private setRoom(id: string, change: Partial<Room>) {
    const room = this.state.rooms[id];
    if (room)
      this.set({ rooms: { ...this.state.rooms, [id]: { ...room, ...change } } });
  }

  async markUnread(m: Message) {
    this.keepUnread.add(m.room);
    clearTimeout(this.readTimers.get(m.room));
    const view = this.state.open[m.room];
    if (view)
      this.set({ open: { ...this.state.open, [m.room]: { ...view, line: m.seq - 1 } } });
    await this.backend.ask('markRead', { room: m.room, seq: m.seq - 1, unread: true });
    this.askNow();
  }

  // --- Writing -------------------------------------------------------------

  draft = (room: string): Draft => this.state.drafts[room] ?? { text: '', photos: [] };

  setDraft(room: string, change: Partial<Draft>) {
    const draft = { ...this.draft(room), ...change };
    const drafts = { ...this.state.drafts };
    if (draft.text || draft.photos.length || draft.replyTo) drafts[room] = draft;
    else delete drafts[room];
    this.set({ drafts });
    this.save();
    if (change.text && Date.now() - this.typingSent > 3500) {
      this.typingSent = Date.now();
      this.typingRoom = room;
      this.lastLively = Date.now();
      if (this.leading) this.askNow();
      else this.tell({ t: 'typing', room });
    }
  }

  private setPhoto(room: string, id: string, change: Partial<DraftPhoto>) {
    const draft = this.state.drafts[room];
    if (draft?.photos.some((p) => p.id === id))
      this.setDraft(room, {
        photos: draft.photos.map((p) => (p.id === id ? { ...p, ...change } : p))
      });
  }

  async addPhoto(room: string, photo: { file: Blob; width: number; height: number }) {
    const id = crypto.randomUUID();
    await blobs.put(id, photo.file);
    const { width, height } = photo;
    this.setDraft(room, {
      photos: [...this.draft(room).photos, { id, width, height, alt: '', state: 'sending' }]
    });
    await this.sendPhoto(room, id);
  }

  /** 1 upload for each photo, however many places ask for it. */
  private uploads = new Map<string, Promise<unknown>>();
  private upload(room: string, { id, width, height }: DraftPhoto, file: Blob) {
    const going = this.uploads.get(id);
    if (going) return going;
    const started = this.backend
      .sendPhoto({ id, room, width, height, file })
      .finally(() => this.uploads.delete(id));
    this.uploads.set(id, started);
    return started;
  }

  async sendPhoto(room: string, id: string) {
    const photo = this.draft(room).photos.find((p) => p.id === id);
    const file = photo && (await blobs.get(id));
    if (!photo || !file) return;
    this.setPhoto(room, id, { state: 'sending', error: undefined });
    try {
      await this.upload(room, photo, file);
      this.setPhoto(room, id, { state: 'ready' });
    } catch (error) {
      this.setPhoto(room, id, { state: 'failed', error: (error as Error).message });
    }
  }

  dropPhoto(room: string, id: string) {
    this.setDraft(room, { photos: this.draft(room).photos.filter((p) => p.id !== id) });
    void blobs.drop(id);
  }

  describePhoto(room: string, id: string, alt: string) {
    this.setPhoto(room, id, { alt });
  }

  send(input: Pick<Outgoing, 'room' | 'body' | 'replyTo' | 'photos' | 'poll'>) {
    const one: Outgoing = {
      ...input,
      id: crypto.randomUUID(),
      at: this.backend.now(),
      state: 'sending'
    };
    this.set({ outgoing: [...this.state.outgoing, one] });
    this.typingSent = 0;
    this.typingRoom = null;
    this.save();
    this.lively();
    void this.flush();
    return one.id;
  }

  again(id: string) {
    this.setOutgoing(id, { state: 'sending', error: undefined, waits: undefined });
    void this.flush();
  }
  discard(id: string) {
    this.set({ outgoing: this.state.outgoing.filter((o) => o.id !== id) });
    this.save();
  }
  private setOutgoing(id: string, change: Partial<Outgoing>) {
    this.set({
      outgoing: this.state.outgoing.map((o) => (o.id === id ? { ...o, ...change } : o))
    });
    this.save();
  }

  /** Sends what waits, 1 at a time in each room, in the order it was written. */
  private async flush() {
    for (const o of this.state.outgoing)
      if (o.waits) this.setOutgoing(o.id, { state: 'sending', waits: undefined, error: undefined });
    const rooms = new Set(this.state.outgoing.map((o) => o.room));
    await Promise.all([...rooms].map((r) => this.flushRoom(r)));
  }

  private async flushRoom(room: string) {
    if (this.sendingRooms.has(room)) return;
    this.sendingRooms.add(room);
    try {
      for (;;) {
        const next = this.state.outgoing.find((o) => o.room === room && o.state === 'sending');
        if (!next) return;
        await this.deliver(next);
      }
    } finally {
      this.sendingRooms.delete(room);
    }
  }

  private async deliver(o: Outgoing) {
    const input: Input<'send'> = {
      id: o.id,
      room: o.room,
      body: o.body,
      replyTo: o.replyTo,
      poll: o.poll,
      photos: o.photos.length ? o.photos.map(({ id, alt }) => ({ id, alt })) : undefined
    };
    for (let attempt = 0; ; attempt++) {
      try {
        for (const p of o.photos) {
          if (p.state === 'ready') continue;
          const file = await blobs.get(p.id);
          if (!file) throw new PorchError('invalid', 'A photo was lost. Add it again.');
          await this.upload(o.room, p, file);
        }
        const m = await this.backend.ask('send', input);
        this.apply({ changes: [{ k: 'message', m }] });
        this.tell({ t: 'message', m });
        for (const p of o.photos) void blobs.drop(p.id);
        this.lively();
        return;
      } catch (error) {
        if (this.stopFor(error)) return;
        const code = error instanceof PorchError ? error.code : 'failed';
        const passing = code === 'offline' || code === 'failed';
        if (passing && navigator.onLine && attempt < RETRY.length) {
          await new Promise((r) => setTimeout(r, RETRY[attempt]));
          continue;
        }
        this.setOutgoing(o.id, {
          state: 'failed',
          waits: passing || undefined,
          error: passing
            ? 'Not sent. It will go when you are back online.'
            : (error as Error).message
        });
        return;
      }
    }
  }

  // --- Everything else -----------------------------------------------------

  /** Asks for a change to 1 message and shows the result at once. */
  async change(
    ...[name, input]:
      | ['edit', Input<'edit'>]
      | ['remove', Input<'remove'>]
      | ['react', Input<'react'>]
      | ['vote', Input<'vote'>]
      | ['pin', Input<'pin'>]
  ) {
    const before = this.state.messages[input.id];
    if (before && name === 'react') {
      // Reactions appear before the server answers.
      const { emoji, on } = input as Input<'react'>;
      const who = (before.reactions[emoji] ?? []).filter((id) => id !== this.state.me.id);
      if (on) who.push(this.state.me.id);
      const reactions = { ...before.reactions, [emoji]: who };
      if (!who.length) delete reactions[emoji];
      this.set({ messages: { ...this.state.messages, [before.id]: { ...before, reactions } } });
    }
    try {
      const m = (await this.backend.ask(name, input as never)) as Message;
      this.apply({ changes: [{ k: 'message', m }] });
      this.tell({ t: 'message', m });
      this.lively();
    } catch (error) {
      if (before) this.set({ messages: { ...this.state.messages, [before.id]: before } });
      this.stopFor(error);
      throw error;
    }
  }

  async setSaved(id: string, on: boolean) {
    const saved = new Set(this.state.saved);
    if (on) saved.add(id);
    else saved.delete(id);
    this.set({ saved });
    await this.backend.ask('save', { id, on });
  }
  async setMuted(id: string, on: boolean) {
    const muted = new Set(this.state.muted);
    if (on) muted.add(id);
    else muted.delete(id);
    this.set({ muted });
    await this.backend.ask('mute', { id, on });
  }
  async setNotify(room: string, notify: Notify) {
    this.setRoom(room, { notify });
    await this.backend.ask('notify', { room, notify });
  }
  async direct(people: string[]) {
    const room = await this.backend.ask('direct', { people });
    this.putRoom(room);
    return room;
  }
  putRoom(room: Room) {
    if (!this.heardSeq.has(room.id)) this.heardSeq.set(room.id, room.lastSeq);
    this.set({ rooms: { ...this.state.rooms, [room.id]: room } });
  }
  setMe(me: Me) {
    this.set({ me });
  }
}

type FromTab =
  | { t: 'heard'; from: string; answer: SyncAnswer; catchUp: boolean }
  | { t: 'message'; m: Message }
  | { t: 'here'; room: string | null }
  | { t: 'typing'; room: string }
  | { t: 'ask' | 'lively' | 'reset' };
