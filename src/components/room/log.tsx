import {
  memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent
} from 'react';
import { usePorch, useState$ } from '~/client/react';
import { Pane, PersonName } from '~/components/porch/person';
import { config } from '~/porchlight.config';
import { plain } from '~/shared/text';
import { count, day, MINUTE, startOfDay, when } from '~/shared/time';
import type { Gap, Message } from '~/shared/types';
import { Leaving, Notes, Said, Time, Tools } from './line';

type Item =
  | { t: 'day'; key: string; at: number }
  | { t: 'new'; key: string }
  | { t: 'gap'; key: string; gap: Gap }
  | { t: 'said'; key: string; m: Message; first: boolean; stamp: boolean; replies: Message[]; parent?: Message }
  | { t: 'aside'; key: string; parent: Message; who: string[]; last: string }
  | { t: 'muted'; key: string; ids: string[] };

/** The rows on the page at once. More are swapped in while scrolling. */
const ROWS = 260;
const STEP = 40;
/** Side talk this many lines away from its message leaves a pointer to it. */
const FAR = 6;

function layOut(
  list: Message[], replies: Map<string, Message[]>, gaps: Gap[], line: number,
  messages: Record<string, Message>, me: string, muted: ReadonlySet<string>, shown: ReadonlySet<string>
): Item[] {
  const items: Item[] = [];
  const at = new Map<string, number>();
  let lines = 0;
  let lastDay = 0;
  let before: Message | null = null;
  let drew = false;
  let stamped = 0;
  let left = [...gaps].sort((a, b) => a.after - b.after);
  const gapBefore = (seq: number) => {
    const g = left[0];
    if (!g || g.before > seq) return;
    left = left.slice(1);
    items.push({ t: 'gap', key: `gap-${g.after}`, gap: g });
    before = null;
  };
  for (const m of list) {
    if (!drew && m.seq > line && m.author !== me && line > 0) {
      items.push({ t: 'new', key: 'new' });
      drew = true;
      before = null;
    }
    const d = startOfDay(m.at);
    if (d !== lastDay) {
      items.push({ t: 'day', key: `day-${d}`, at: m.at });
      lastDay = d;
      before = null;
    }
    gapBefore(m.seq);
    const parent = m.replyTo ? messages[m.replyTo] : undefined;
    const beside = m.replyTo ? at.get(m.replyTo) : undefined;
    if (parent && beside !== undefined) {
      // It is shown in the margin. Far below its message, point back to it.
      const last = items.at(-1);
      if (last?.t === 'aside' && last.parent.id === parent.id) {
        last.last = m.id;
        if (!last.who.includes(m.author)) last.who.push(m.author);
      } else if (lines - beside >= FAR) {
        items.push({ t: 'aside', key: `aside-${m.id}`, parent, who: [m.author], last: m.id });
        before = null;
      }
      continue;
    }
    if (muted.has(m.author) && !shown.has(m.id)) {
      const last = items.at(-1);
      if (last?.t === 'muted') last.ids.push(m.id);
      else items.push({ t: 'muted', key: `muted-${m.id}`, ids: [m.id] });
      before = null;
      continue;
    }
    const first: boolean =
      !before || before.author !== m.author || m.at - before.at > 12 * MINUTE || Boolean(parent);
    // A time is shown after a pause. The others appear on hover and on focus.
    const stamp = first && (!before || m.at - stamped > 10 * MINUTE);
    if (stamp) stamped = m.at;
    items.push({ t: 'said', key: m.id, m, first, stamp, replies: replies.get(m.id) ?? NONE, parent });
    at.set(m.id, lines);
    lines += 1;
    before = parent ? null : m;
  }
  gapBefore(Infinity);
  return items;
}
const NONE: Message[] = [];

const sameItem = (a: Item, b: Item) =>
  a.t === 'said' && b.t === 'said'
    ? a.m === b.m && a.first === b.first && a.stamp === b.stamp && a.parent === b.parent &&
      a.replies.length === b.replies.length && a.replies.every((r, i) => r === b.replies[i])
    : a.t === 'day' && b.t === 'day' && a.at === b.at;

type Win = { opened: number; from: string | null; to: string | null };

export function Log({ room, answer }: { room: string; answer?: string }) {
  const porch = usePorch();
  const view = useState$((s) => s.open[room])!;
  const messages = useState$((s) => s.messages);
  const muted = useState$((s) => s.muted);
  const me = useState$((s) => s.me.id);
  const lastSeq = useState$((s) => s.rooms[room]?.lastSeq ?? 0);
  const outgoing = useState$((s) => s.outgoing.filter((o) => o.room === room && !o.replyTo));
  const typing = useState$((s) =>
    Object.entries(s.typing).filter(([id, t]) => t.room === room && id !== s.me.id && !s.muted.has(id)).map(([id]) => id)
  );
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const [replying, setReplying] = useState<string | null>(answer ?? null);
  const [active, setActive] = useState<string | null>(null);

  const box = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  /** The line being read and where it was, so it can be kept there. */
  const anchor = useRef<{ id: string; top: number } | null>(null);
  const following = useRef(true);
  const gliding = useRef(0);
  const column = useRef<HTMLDivElement>(null);
  /** Moves the talk up in a room too short to scroll. */
  const sliding = useRef<Animation | null>(null);
  const [seen, setSeen] = useState(0);
  const [away, setAway] = useState(false);

  // Messages that arrive while the room is open settle in. Others just appear.
  const known = useRef<{ opened: number; seq: number }>({ opened: -1, seq: 0 });
  if (known.current.opened !== view.opened)
    known.current = { opened: view.opened, seq: messages[view.ids.at(-1) ?? '']?.seq ?? lastSeq };
  const animate = useCallback(
    (id: string) => {
      const m = porch.get().messages[id];
      return Boolean(m && m.author !== porch.get().me.id && m.seq > known.current.seq && Math.abs(porch.backend.now() - m.at) < 20_000);
    },
    [porch]
  );

  const drawn = useRef(new Map<string, Item>());
  const items = useMemo(() => {
    const list = view.ids.map((id) => messages[id]).filter((m): m is Message => Boolean(m));
    const replies = new Map<string, Message[]>();
    for (const m of Object.values(messages))
      if (m.replyTo && m.room === room && !m.removed) {
        const l = replies.get(m.replyTo);
        if (l) l.push(m);
        else replies.set(m.replyTo, [m]);
      }
    for (const l of replies.values()) l.sort((a, b) => a.seq - b.seq);
    // A row that says the same keeps its identity, so it is not drawn again.
    const made = layOut(list, replies, view.gaps, view.line, messages, me, muted, shown).map((item) => {
      const last = drawn.current.get(item.key);
      return last && sameItem(last, item) ? last : item;
    });
    drawn.current = new Map(made.map((item) => [item.key, item]));
    return made;
  }, [view, messages, me, muted, shown, room]);

  // --- The window of rows -------------------------------------------------
  // It is kept by message, not by number, so older lines added in front never
  // move it. `null` is the first or the last row there is.
  const [win, setWin] = useState<Win>({ opened: -1, from: null, to: null });
  const places = useMemo(() => new Map(items.map((item, i) => [item.key, i])), [items]);
  const winAt = (from: number, to: number): Win => {
    let a = from;
    while (a > 0 && items[a]?.t !== 'said') a -= 1;
    let b = to - 1;
    while (b < items.length - 1 && items[b]?.t !== 'said') b += 1;
    return {
      opened: view.opened,
      from: a > 0 ? items[a]!.key : null,
      to: b < items.length - 1 ? items[b]!.key : null
    };
  };
  let now = win;
  if (win.opened !== view.opened) {
    const at = items.findIndex((i) => (view.target ? i.key === view.target : i.t === 'new'));
    const first = Math.max(0, (at < 0 ? items.length : at) - ROWS / 2);
    now = winAt(first, Math.min(items.length, first + ROWS));
  }
  let from = now.from ? (places.get(now.from) ?? 0) : 0;
  let to = now.to ? (places.get(now.to) ?? items.length - 1) + 1 : items.length;
  if (to - from > ROWS + STEP * 3) {
    // Too many rows. Keep the ones around the line being read.
    const reading = places.get(anchor.current?.id ?? '') ?? to;
    const first = Math.max(from, Math.min(to - ROWS, reading - ROWS / 2));
    now = winAt(first, first + ROWS);
    from = now.from ? places.get(now.from)! : 0;
    to = now.to ? places.get(now.to)! + 1 : items.length;
  }
  useLayoutEffect(() => {
    if (win.opened !== now.opened || win.from !== now.from || win.to !== now.to) setWin(now);
  });
  const rows = items.slice(from, to);
  const latest = useRef({ view, from, to, items });
  latest.current = { view, from, to, items };

  const lineEl = (id: string) => box.current?.querySelector<HTMLElement>(`[data-id="${id}"]`);

  const look = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const frame = el.getBoundingClientRect();
    const lines = el.querySelectorAll<HTMLElement>('[data-seq]');
    // Rows are in order from top to bottom, so halve the list to find 1.
    let lo = 0;
    let hi = lines.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (lines[mid]!.getBoundingClientRect().bottom > frame.top + 8) hi = mid;
      else lo = mid + 1;
    }
    const top = lines[lo];
    if (top) anchor.current = { id: top.dataset.id!, top: top.getBoundingClientRect().top - frame.top };
    let bottom = -1;
    for (let i = lo; i < lines.length; i++) {
      if (lines[i]!.getBoundingClientRect().bottom <= frame.bottom + 6) bottom = i;
      else break;
    }
    const endTop = end.current!.getBoundingClientRect().top;
    const { view: v, to: last, items: all } = latest.current;
    const atEnd = endTop <= frame.bottom + 4 && !v.newer && last >= all.length;
    following.current = atEnd;
    setAway(endTop > frame.bottom + frame.height * 1.2 || v.newer);
    const read = atEnd
      ? (porch.room(room)?.lastSeq ?? 0)
      : Math.max(Number(lines[bottom]?.dataset.seq ?? 0), 0);
    setSeen((s) => Math.max(s, read));
    if (document.visibilityState === 'visible' && document.hasFocus() !== false && read) porch.seen(room, read);
  }, [porch, room]);

  // --- Placing the scroll --------------------------------------------------
  const placed = useRef(-1);
  useLayoutEffect(() => {
    const el = box.current!;
    if (placed.current === view.opened || win.opened !== view.opened) return;
    placed.current = view.opened;
    const target = view.target ? lineEl(view.target) : null;
    const fresh = el.querySelector<HTMLElement>('[data-rule="new"]');
    const topOf = (x: HTMLElement) => x.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    if (target) el.scrollTop = topOf(target) - el.clientHeight * 0.3;
    else if (fresh) el.scrollTop = topOf(fresh) - Math.min(120, el.clientHeight * 0.18);
    else el.scrollTop = el.scrollHeight;
    look();
    if (target && !answer) target.focus({ preventScroll: true });
  });

  /** After every change: the line being read stays exactly where it was. */
  useLayoutEffect(() => {
    const el = box.current!;
    if (placed.current !== view.opened) return;
    const { current: talk } = column;
    // A slide that is not finished continues from where it is.
    const offset = sliding.current ? new DOMMatrix(getComputedStyle(talk!).transform).m42 : 0;
    sliding.current?.cancel();
    sliding.current = null;
    const kept = anchor.current && lineEl(anchor.current.id);
    let moved = 0;
    if (kept && !gliding.current) {
      const was = anchor.current!.top;
      const off = () => kept.getBoundingClientRect().top - el.getBoundingClientRect().top - was;
      if (Math.abs(off()) > 0.5) el.scrollTop += off();
      moved = off();
    }
    if (!following.current) return;
    // A new line takes the place of the typing light, and the talk moves up:
    // by scrolling, or by sliding while everything still fits.
    const goal = el.scrollHeight - el.clientHeight;
    if (goal - el.scrollTop > 1) glide();
    else look();
    if (Math.abs(offset - moved) > 0.5 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const slide = talk!.animate(
        [{ transform: `translateY(${offset - moved}px)` }, { transform: 'none' }],
        { duration: 340, easing: 'cubic-bezier(0.33, 1, 0.68, 1)' }
      );
      sliding.current = slide;
      slide.onfinish = () => {
        if (sliding.current === slide) sliding.current = null;
      };
    }
  }, [items, outgoing, from, to]);

  /** To the end, wherever that is by the time it gets there. */
  const glide = () => {
    const el = box.current!;
    const goal = () => el.scrollHeight - el.clientHeight;
    cancelAnimationFrame(gliding.current);
    const start = el.scrollTop;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || goal() - start > el.clientHeight * 1.5) {
      el.scrollTop = goal();
      gliding.current = 0;
      look();
      return;
    }
    const began = performance.now();
    const step = (t: number) => {
      // A frame can be older than the call that asked for it.
      const p = Math.min(1, Math.max(0, (t - began) / 340));
      el.scrollTop = start + (goal() - start) * (1 - (1 - p) ** 3);
      if (p < 1) gliding.current = requestAnimationFrame(step);
      else {
        gliding.current = 0;
        look();
      }
    };
    gliding.current = requestAnimationFrame(step);
  };

  /** Adds rows, or asks for messages, before the reader reaches the edge. */
  const fill = () => {
    const el = box.current;
    if (!el || placed.current !== view.opened) return;
    if (el.scrollTop < 1200) {
      if (from > 0) setWin(winAt(Math.max(0, from - STEP), Math.min(to, Math.max(0, from - STEP) + ROWS)));
      else if (view.older) void porch.more(room, 'older');
    } else if (el.scrollHeight - el.scrollTop - el.clientHeight < 1200) {
      if (to < items.length) {
        const next = Math.min(items.length, to + STEP);
        setWin(winAt(Math.max(from, next - ROWS), next));
      } else if (view.newer) void porch.more(room, 'newer');
    }
  };
  const fillNow = useRef(fill);
  fillNow.current = fill;
  useEffect(() => {
    const id = requestAnimationFrame(() => fillNow.current());
    return () => cancelAnimationFrame(id);
  }, [items, win]);

  const waiting = useRef(false);
  const onScroll = () => {
    if (waiting.current || gliding.current) return;
    waiting.current = true;
    requestAnimationFrame(() => {
      waiting.current = false;
      if (!box.current) return;
      look();
      fillNow.current();
    });
  };

  useEffect(() => {
    // The phone's keyboard and the window change the height. Stay at the end.
    const watch = new ResizeObserver(() => {
      const el = box.current;
      if (el && !gliding.current && following.current && placed.current === latest.current.view.opened) el.scrollTop = el.scrollHeight;
      if (!sliding.current && !gliding.current) look();
    });
    watch.observe(box.current!);
    // A field that opens inside the talk moves lines without a new message.
    const inside = new ResizeObserver(() => {
      if (!sliding.current && !gliding.current) look();
    });
    inside.observe(column.current!);
    const again = () => look();
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    const reply = (e: Event) => setReplying((e as CustomEvent<string>).detail);
    window.addEventListener('porch:reply', reply);
    return () => {
      watch.disconnect();
      inside.disconnect();
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('porch:reply', reply);
      cancelAnimationFrame(gliding.current);
    };
  }, [look]);

  const toEnd = () => {
    if (view.newer) void porch.enter(room, undefined, true).then(() => porch.seen(room, porch.room(room)?.lastSeq ?? 0));
    else {
      setWin(winAt(Math.max(0, items.length - ROWS), items.length));
      requestAnimationFrame(() => glide());
    }
  };

  // Your own message takes you to the end, where it is.
  const leaving = useRef(outgoing.length);
  useEffect(() => {
    if (outgoing.length > leaving.current && !following.current) toEnd();
    leaving.current = outgoing.length;
  }, [outgoing.length]);

  const jump = useCallback((id: string) => {
    const el = box.current?.querySelector<HTMLElement>(`[data-id="${id}"]`);
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.focus({ preventScroll: true });
    } else void porch.enter(room, id);
  }, [porch, room]);

  // --- Keyboard -------------------------------------------------------------
  const onKeyDown = (e: KeyboardEvent) => {
    const on = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
    if (e.target !== on && e.target !== box.current) return;
    const lines = [...box.current!.querySelectorAll<HTMLElement>('[data-seq]')];
    const at = on ? lines.indexOf(on) : -1;
    const go = (el?: HTMLElement) => {
      e.preventDefault();
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: 'nearest' });
    };
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowDown') return at === lines.length - 1 ? go(document.querySelector<HTMLElement>('[data-composer] textarea') ?? undefined) : go(lines[at + 1]);
    if (e.key === 'ArrowUp') return go(at < 0 ? lines.at(-1) : lines[Math.max(0, at - 1)]);
    if (e.key === 'End') { e.preventDefault(); return toEnd(); }
    if (e.key === 'Escape') return go(document.querySelector<HTMLElement>('[data-composer] textarea') ?? undefined);
    const m = on && messages[on.dataset.id!];
    if (!m || m.removed) return;
    const key = e.key.toLowerCase();
    const emoji = config.reactions[Number(key) - 1];
    if (emoji) void porch.change('react', { id: m.id, emoji, on: !m.reactions[emoji]?.includes(me) }).catch(() => {});
    else if (key === 'r') setReplying(m.replyTo ?? m.id);
    else if (key === 'e') window.dispatchEvent(new CustomEvent('porch:edit', { detail: m.author === me ? m.id : '' }));
    else if (key === 's') void porch.setSaved(m.id, !porch.get().saved.has(m.id));
    else if (key === 'u') void porch.markUnread(m);
    else if (key === 'enter') on.querySelector<HTMLElement>(':scope > .line-tools [data-tool="more"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    else return;
    e.preventDefault();
  };

  const below = Math.max(0, lastSeq - Math.max(seen, porch.room(room)?.readSeq ?? 0));
  const lastRow = rows.at(-1);
  const lastBy = lastRow?.t === 'said' ? lastRow.m.author : '';

  return (
    <div className='relative min-h-0 flex-1'>
      <div
        ref={box}
        role='region'
        aria-label='Conversation. Use the up and down arrows to move between messages.'
        tabIndex={0}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        onWheel={() => { cancelAnimationFrame(gliding.current); gliding.current = 0; }}
        className='absolute inset-0 overflow-x-hidden overflow-y-auto overscroll-contain [overflow-anchor:none] focus-visible:-outline-offset-2'
      >
        <div className='play flex min-h-full flex-col justify-end [overflow-y:clip]'>
          <div ref={column} className='play-column w-full pt-6'>
            {view.older || from > 0 ? (
              <p className='pb-4 text-center text-sm text-muted-foreground'>Opening older messages</p>
            ) : (
              <Beginning room={room} empty={!items.length && !outgoing.length} />
            )}
            {rows.map((row) => {
              if (row.t === 'said')
                return (
                  <Row
                    key={row.key} row={row} line={view.line} animate={animate}
                    target={view.target === row.key} replying={replying === row.key}
                    active={active === row.key} setActive={setActive} setReplying={setReplying} jump={jump}
                  />
                );
              if (row.t === 'day') return <h2 key={row.key} className='rule my-4 font-sans font-normal'><Day at={row.at} /></h2>;
              if (row.t === 'new') return view.since ? <CaughtUp key='new' room={room} since={view.since} /> : <p key='new' data-rule='new' data-new className='rule my-4'>New</p>;
              if (row.t === 'gap') return <GapRow key={row.key} room={room} gap={row.gap} anchor={anchor} box={box} />;
              if (row.t === 'muted')
                return (
                  <button key={row.key} type='button' className='my-1 block min-h-8 text-sm text-muted-foreground hover:underline' onClick={() => setShown(new Set([...shown, ...row.ids]))}>
                    {count(row.ids.length, 'message')} from someone you muted
                  </button>
                );
              return <Aside key={row.key} row={row} jump={jump} />;
            })}
            {view.newer || to < items.length ? <p className='py-4 text-center text-sm text-muted-foreground'>Opening newer messages</p> : null}
            {outgoing.map((o, i) => <Leaving key={o.id} o={o} first={i === 0 && lastBy !== me} />)}
            <div ref={end} className='page-end clear-none' />
            <div className='typing' aria-hidden={!typing.length}>
              {typing.slice(0, 3).map((id) => <TypingLight key={id} id={id} />)}
            </div>
          </div>
        </div>
      </div>
      {below > 0 || away ? (
        <button
          type='button'
          onClick={toEnd}
          className='below absolute bottom-3 left-1/2 z-10 min-h-10 rounded border border-border bg-card px-4 text-[15px] font-semibold shadow-md hover:border-foreground/50'
        >
          {below > 0 ? `${below.toLocaleString('en-US')} new below` : 'Back to the latest'}
        </button>
      ) : null}
      <Speaker room={room} />
    </div>
  );
}

const Day = ({ at }: { at: number }) => {
  const now = useState$((s) => s.now);
  return day(at, now);
};

const Row = memo(function Row({ row, line, animate, target, replying, active, setActive, setReplying, jump }: {
  row: Extract<Item, { t: 'said' }>; line: number; animate(id: string): boolean; target: boolean;
  replying: boolean; active: boolean; setActive(id: string | null): void; setReplying(id: string | null): void; jump(id: string): void;
}) {
  const { m, first, stamp, replies, parent } = row;
  const porch = usePorch();
  const [fresh] = useState(() => animate(m.id));
  // Tools are made when the row is first pointed at or focused.
  const [near, setNear] = useState(false);
  return (
    <article
      id={`m-${m.id}`}
      data-id={m.id}
      data-seq={m.seq}
      data-first={first || undefined}
      data-stamp={stamp || undefined}
      data-new={fresh || undefined}
      data-target={target || undefined}
      data-active={active || undefined}
      tabIndex={-1}
      aria-label={`${porch.nameOf(m.author) ?? 'Someone who left'}, ${new Date(m.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`}
      className='line'
      onPointerEnter={() => setNear(true)}
      onFocus={() => setNear(true)}
      onClick={(e) => {
        const el = e.target as Element;
        if (el.closest('a,button,textarea,input,label,.notes,[role=dialog]') || !e.currentTarget.contains(el) || window.getSelection()?.toString()) return;
        setActive(active ? null : m.id);
      }}
    >
      <div className='line-who'>
        {first ? <PersonName id={m.author} /> : null}
        <Time at={m.at} />
      </div>
      <Notes m={m} replies={replies} line={line} replying={replying} animate={animate} onDone={() => setReplying(null)} />
      {parent ? (
        <button type='button' onClick={() => jump(parent.id)} className='mb-0.5 block max-w-full truncate border-l-2 border-border pl-2.5 text-left text-[15px] text-muted-foreground hover:border-brick'>
          answering {porch.nameOf(parent.author) ?? 'someone'}: {plain(parent.body, porch.nameOf) || 'a photo'}
        </button>
      ) : null}
      <Said m={m} />
      {m.pinned ? <p className='text-sm text-brick'>Pinned</p> : null}
      {near || active ? <Tools m={m} onReply={() => { setReplying(m.id); setActive(null); }} /> : null}
    </article>
  );
});

function Aside({ row, jump }: { row: Extract<Item, { t: 'aside' }>; jump(id: string): void }) {
  const porch = usePorch();
  const names = row.who.map((id) => porch.nameOf(id)?.split(' ')[0] ?? 'Someone');
  const who = names.length > 2 ? `${names.slice(0, 2).join(', ')}, and ${names.length - 2} more` : names.join(' and ');
  return (
    <button type='button' onClick={() => jump(row.parent.id)} className='my-1.5 block max-w-full truncate text-left text-[15px] text-muted-foreground hover:text-foreground'>
      <span className='name'>{who}</span> answered {porch.nameOf(row.parent.author)?.split(' ')[0] ?? 'someone'} in the margin:{' '}
      <span className='underline decoration-border underline-offset-3'>{plain(row.parent.body, porch.nameOf).slice(0, 60) || 'a photo'}</span>
    </button>
  );
}

function GapRow({ room, gap, anchor, box }: {
  room: string; gap: Gap; anchor: React.RefObject<{ id: string; top: number } | null>; box: React.RefObject<HTMLDivElement | null>;
}) {
  const porch = usePorch();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type='button'
      disabled={busy}
      className='rule my-3 w-full hover:text-foreground'
      onClick={(e) => {
        // Hold the line above this one still, so the talk opens downward.
        const above = e.currentTarget.previousElementSibling?.closest<HTMLElement>('[data-id]') ?? null;
        if (above && box.current)
          anchor.current = { id: above.dataset.id!, top: above.getBoundingClientRect().top - box.current.getBoundingClientRect().top };
        setBusy(true);
        void porch.more(room, gap).finally(() => setBusy(false));
      }}
    >
      {busy ? 'Opening' : `and ${gap.count} more`}
    </button>
  );
}

function CaughtUp({ room, since }: { room: string; since: number }) {
  const porch = usePorch();
  const now = useState$((s) => s.now);
  const view = useState$((s) => s.open[room])!;
  const folded = view.gaps.reduce((n, g) => n + g.count, 0);
  return (
    <section data-rule='new' className='my-5 border-y border-brick py-3'>
      <h2 className='text-xl'>What mattered since {when(since, now)}</h2>
      <p className='mt-1 text-[15px] text-muted-foreground'>
        Picked by counting, not by AI: the most replies and reactions, everything that names you, and the photos.
        {folded ? (
          <>
            {' '}{count(folded, 'other message is', 'other messages are')} folded in place.{' '}
            <button type='button' className='text-link text-foreground' onClick={() => void porch.enter(room, undefined, true)}>Show everything</button>
          </>
        ) : null}
      </p>
    </section>
  );
}

function Beginning({ room, empty }: { room: string; empty: boolean }) {
  const r = useState$((s) => s.rooms[room]);
  if (!r) return null;
  if (!empty) return <p className='pb-4 text-sm text-muted-foreground'>This is where the talk begins.</p>;
  return (
    <div className='pt-[8vh] pb-6'>
      <h2 className='text-2xl'>{r.kind === 'direct' ? 'Nothing said yet' : 'The lights are off in here'}</h2>
      <p className='mt-2 max-w-md text-muted-foreground'>
        {r.kind === 'direct'
          ? 'Only the people in this conversation can read it.'
          : 'Nobody has said anything yet. Write the first line, and a window lights up on the street.'}
      </p>
    </div>
  );
}

const TypingLight = ({ id }: { id: string }) => {
  const name = useState$((s) => s.people[id]?.name);
  return (
    <div className='typing-one'>
      <span className='name truncate text-muted-foreground'>{name}</span>
      <Pane lit typing />
      <span className='sr-only'>is writing</span>
    </div>
  );
};

/** Tells screen readers about new messages, gently and in small groups. */
function Speaker({ room }: { room: string }) {
  const porch = usePorch();
  const [said, setSaid] = useState('');
  useEffect(() => {
    let last = porch.room(room)?.lastSeq ?? 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = porch.subscribe(() => {
      if ((porch.room(room)?.lastSeq ?? 0) <= last || timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        const s = porch.get();
        const fresh = Object.values(s.messages).filter((m) => m.room === room && m.seq > last && m.author !== s.me.id && !m.removed && !s.muted.has(m.author));
        last = s.rooms[room]?.lastSeq ?? last;
        if (fresh.length > 3) setSaid(`${fresh.length} new messages`);
        else if (fresh.length) setSaid(fresh.map((m) => `${porch.nameOf(m.author)}: ${plain(m.body, porch.nameOf) || 'a photo'}`).join('. '));
      }, 1200);
    });
    return () => { stop(); clearTimeout(timer); };
  }, [porch, room]);
  return <p className='sr-only' role='status' aria-live='polite'>{said}</p>;
}
