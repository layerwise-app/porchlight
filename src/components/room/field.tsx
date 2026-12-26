import { useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { usePorch, useState$ } from '~/client/react';
import { Pane } from '~/components/porch/person';
import { hideNames } from '~/shared/text';

export type FieldHandle = { focus(): void; send(): void };

type Props = {
  value: string;
  onChange(text: string): void;
  /** Gets the text as it is stored, with names turned into mentions. */
  onSend(body: string): void;
  onEscape?(): void;
  onUpWhenEmpty?(): void;
  onPasteFiles?(files: File[]): void;
  label: string;
  placeholder?: string;
  room: string;
  autoFocus?: boolean;
  rows?: number;
  ref?: Ref<FieldHandle>;
};

const touch = () => window.matchMedia('(pointer: coarse)').matches;

/** A text field that grows, and offers names after an @. */
export function Field({ value, onChange, onSend, onEscape, onUpWhenEmpty, onPasteFiles, label, placeholder, room, autoFocus, rows = 1, ref }: Props) {
  const porch = usePorch();
  const box = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const people = useState$((s) => s.people);
  const inside = useState$((s) => s.rooms[room]?.people);
  const me = useState$((s) => s.me.id);
  const [asked, setAsked] = useState<{ at: number; text: string } | null>(null);
  const [pick, setPick] = useState(0);

  useEffect(() => {
    if (autoFocus) box.current?.focus({ preventScroll: true });
  }, [autoFocus]);
  /** Where the caret goes after a name was put in. */
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    if (caret.current !== null) el.setSelectionRange(caret.current, caret.current);
    caret.current = null;
    // The box around it keeps its size while this is measured, so the talk
    // above does not move.
    const around = el.parentElement!;
    around.style.minHeight = `${around.offsetHeight}px`;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, window.innerHeight * 0.32)}px`;
    around.style.minHeight = '';
  }, [value]);

  const found = asked
    ? Object.values(people)
        .filter((p) => p.id !== me && !p.gone && (!inside || inside.includes(p.id)))
        .filter((p) => p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(asked.text)) || p.name.toLowerCase().startsWith(asked.text))
        .sort((a, b) => Number(b.here) - Number(a.here) || a.name.localeCompare(b.name))
        .slice(0, 6)
    : [];
  const open = found.length > 0;

  const look = (el: HTMLTextAreaElement) => {
    const before = el.value.slice(0, el.selectionStart);
    const m = /(?:^|[\s(])@([\p{L}\p{N}'. -]{0,24})$/u.exec(before);
    setAsked(m ? { at: before.length - m[1]!.length - 1, text: m[1]!.toLowerCase() } : null);
    setPick(0);
  };
  const choose = (name: string) => {
    const el = box.current!;
    const text = `${value.slice(0, asked!.at)}@${name} `;
    const rest = value.slice(el.selectionStart).replace(/^ /, '');
    caret.current = text.length;
    onChange(text + rest);
    setAsked(null);
    el.focus();
  };
  const send = () => {
    const all = Object.values(porch.get().people).filter((p) => !p.gone);
    setAsked(null);
    onSend(hideNames(value, all));
  };
  useImperativeHandle(ref, () => ({ focus: () => box.current?.focus(), send }));

  return (
    <div className='relative min-w-0 flex-1'>
      {open ? (
        <ul id={listId} role='listbox' aria-label='People to name' className='absolute bottom-full left-0 z-30 mb-2 w-72 max-w-full rounded border border-border bg-popover py-1 shadow-lg'>
          {found.map((p, i) => (
            <li
              key={p.id}
              id={`${listId}-${i}`}
              role='option'
              aria-selected={i === pick}
              className='flex min-h-10 cursor-pointer items-center gap-3 px-3 aria-selected:bg-muted'
              onPointerDown={(e) => { e.preventDefault(); choose(p.name); }}
            >
              <Pane lit={p.here} /> <span className='name text-base'>{p.name}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <textarea
        ref={box}
        rows={rows}
        value={value}
        aria-label={label}
        placeholder={placeholder}
        role='combobox'
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${pick}` : undefined}
        aria-autocomplete='list'
        enterKeyHint='enter'
        className='block w-full resize-none bg-transparent px-3 py-2.5 text-[17px] leading-[1.45] outline-none placeholder:text-muted-foreground'
        onChange={(e) => { onChange(e.target.value); look(e.target); }}
        onSelect={(e) => { if (asked) look(e.currentTarget); }}
        onBlur={() => setAsked(null)}
        onPaste={(e) => {
          const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
          if (files.length && onPasteFiles) { e.preventDefault(); onPasteFiles(files); }
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (open && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault();
            setPick((n) => (n + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length);
          } else if (open && (e.key === 'Enter' || e.key === 'Tab')) {
            e.preventDefault();
            choose(found[pick]!.name);
          } else if (e.key === 'Escape') {
            if (open) setAsked(null);
            else onEscape?.();
          } else if (e.key === 'Enter' && !e.shiftKey && !touch()) {
            e.preventDefault();
            send();
          } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            send();
          } else if (e.key === 'ArrowUp' && !value && onUpWhenEmpty) {
            e.preventDefault();
            onUpWhenEmpty();
          }
        }}
      />
    </div>
  );
}
