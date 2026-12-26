import { useRef, useState } from 'react';
import { readyPhoto } from '~/client/resize';
import { usePorch, useState$ } from '~/client/react';
import { roomName } from '~/components/street/life';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { config } from '~/porchlight.config';
import { useBlobUrl } from './use-blob';
import { Field, type FieldHandle } from './field';

const { limits } = config;

/** Your own line at the bottom of the play, in the same columns. */
export function Composer({ room, focus }: { room: string; focus: boolean }) {
  const porch = usePorch();
  const me = useState$((s) => s.me);
  const text = useState$((s) => s.drafts[room]?.text ?? '');
  const photos = useState$((s) => s.drafts[room]?.photos) ?? [];
  const online = useState$((s) => s.online);
  const name = useState$((s) => (s.rooms[room] ? roomName(s.rooms[room], s) : ''));
  const [problem, setProblem] = useState('');
  const [polling, setPolling] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const field = useRef<FieldHandle>(null);

  const add = async (list: File[]) => {
    setProblem('');
    const free = limits.photosPerMessage - porch.draft(room).photos.length;
    if (list.length > free) setProblem(`Up to ${limits.photosPerMessage} photos in a message.`);
    for (const file of list.slice(0, Math.max(0, free)))
      try {
        void porch.addPhoto(room, await readyPhoto(file));
      } catch (e) {
        setProblem((e as Error).message);
      }
    field.current?.focus();
  };
  const send = (body: string) => {
    if (!body.trim() && !photos.length) return;
    if (body.length > limits.messageLength) {
      setProblem(`That is ${body.length.toLocaleString('en-US')} characters. Messages can be up to ${limits.messageLength.toLocaleString('en-US')}.`);
      return;
    }
    setProblem('');
    porch.send({ room, body: body.trim(), photos });
    porch.setDraft(room, { text: '', photos: [] });
  };
  const editLast = () => {
    const s = porch.get();
    const last = Object.values(s.messages)
      .filter((m) => m.room === room && m.author === s.me.id && !m.removed)
      .sort((a, b) => b.seq - a.seq)[0];
    if (last && porch.backend.now() - last.at < limits.editMinutes * 60_000)
      window.dispatchEvent(new CustomEvent('porch:edit', { detail: last.id }));
  };
  const near = text.length > limits.messageLength * 0.9;

  return (
    <div data-composer className='shrink-0 bg-background pb-[max(12px,env(safe-area-inset-bottom))]'
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); void add([...e.dataTransfer.files]); }}>
      <div className='play'>
        <div className='relative min-[720px]:ml-[calc(var(--name)+var(--gutter))] min-[720px]:max-w-(--words)'>
          <div className='line-who !top-[11px] max-[719px]:!hidden'><span className='name'>{me.name}</span></div>
          {online ? null : <p role='status' className='pb-1.5 text-sm text-brick'>You are offline. What you write is kept, and goes when you are back.</p>}
          {polling ? <PollMaker room={room} close={() => setPolling(false)} /> : (
            <div className='rounded border border-input bg-card focus-within:border-brick'>
              {photos.length ? (
                <ul className='flex flex-wrap gap-3 p-3 pb-0'>
                  {photos.map((p) => <Waiting key={p.id} room={room} id={p.id} />)}
                </ul>
              ) : null}
              <Field
                ref={field}
                value={text}
                onChange={(t) => porch.setDraft(room, { text: t })}
                onSend={send}
                onUpWhenEmpty={editLast}
                onPasteFiles={(f) => void add(f)}
                room={room}
                autoFocus={focus}
                label={`Write in ${name}`}
                placeholder={`Write in ${name}`}
              />
              <div className='flex items-center gap-1 px-1.5 pb-1.5'>
                <Button variant='ghost' size='sm' onClick={() => files.current?.click()}>Photo</Button>
                <Button variant='ghost' size='sm' onClick={() => setPolling(true)}>Poll</Button>
                <p className='min-w-0 flex-1 truncate px-2 text-right text-sm text-muted-foreground' role={problem ? 'alert' : undefined}>
                  {problem || (near ? `${(limits.messageLength - text.length).toLocaleString('en-US')} left` : '')}
                </p>
                <Button size='sm' disabled={!text.trim() && !photos.length} onClick={() => field.current?.send()}>Send</Button>
              </div>
              <input ref={files} type='file' multiple hidden accept='image/jpeg,image/png,image/webp,image/gif' aria-label='Add photos'
                onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ''; }} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Waiting({ room, id }: { room: string; id: string }) {
  const porch = usePorch();
  const photo = useState$((s) => s.drafts[room]?.photos.find((p) => p.id === id));
  const url = useBlobUrl(id);
  if (!photo) return null;
  return (
    <li className='w-44'>
      <div className='relative h-28 overflow-hidden rounded-sm bg-muted'>
        {url ? <img src={url} alt='' className={`size-full object-cover ${photo.state === 'sending' ? 'opacity-60' : ''}`} /> : null}
        <button type='button' onClick={() => porch.dropPhoto(room, id)} className='absolute top-1 right-1 min-h-8 rounded-sm bg-card px-2 text-sm'>Remove</button>
        {photo.state === 'failed' ? (
          <button type='button' onClick={() => void porch.sendPhoto(room, id)} className='absolute inset-x-1 bottom-1 min-h-8 rounded-sm bg-destructive px-2 text-sm text-background'>Try again</button>
        ) : null}
      </div>
      {photo.error ? <p role='alert' className='mt-1 text-sm text-destructive'>{photo.error}</p> : null}
      <Input
        className='mt-1.5 h-8 text-sm'
        placeholder='Describe it'
        aria-label='Describe this photo for people who cannot see it'
        value={photo.alt}
        maxLength={300}
        onChange={(e) => porch.describePhoto(room, id, e.target.value)}
      />
    </li>
  );
}

function PollMaker({ room, close }: { room: string; close(): void }) {
  const porch = usePorch();
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [multi, setMulti] = useState(false);
  const good = question.trim() && new Set(options.map((o) => o.trim()).filter(Boolean)).size > 1;
  return (
    <form
      className='space-y-2.5 rounded border border-input bg-card p-3'
      onSubmit={(e) => {
        e.preventDefault();
        if (!good) return;
        porch.send({ room, body: '', photos: [], poll: { question: question.trim(), options: options.map((o) => o.trim()).filter(Boolean), multi } });
        close();
      }}
    >
      <Input autoFocus aria-label='Question' placeholder='What do you want to ask?' maxLength={200} value={question} onChange={(e) => setQuestion(e.target.value)} />
      <div className='grid gap-2 sm:grid-cols-2'>
        {options.map((o, i) => (
          <Input key={i} aria-label={`Choice ${i + 1}`} placeholder={`Choice ${i + 1}`} maxLength={100} value={o}
            onChange={(e) => {
              const next = options.map((x, n) => (n === i ? e.target.value : x));
              if (next.at(-1) && next.length < limits.pollChoices) next.push('');
              setOptions(next);
            }} />
        ))}
      </div>
      <div className='flex flex-wrap items-center gap-2'>
        <label className='flex min-h-9 flex-1 items-center gap-2.5 text-[15px]'>
          <input type='checkbox' className='size-4 accent-[var(--brick)]' checked={multi} onChange={(e) => setMulti(e.target.checked)} />
          People can pick more than 1
        </label>
        <Button type='button' variant='ghost' size='sm' onClick={close}>Never mind</Button>
        <Button type='submit' size='sm' disabled={!good}>Ask the room</Button>
      </div>
    </form>
  );
}
