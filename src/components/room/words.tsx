import { memo, type ReactNode } from 'react';
import { useState$ } from '~/client/react';
import { finder, pieces } from '~/shared/find';
import { parseBlocks, type Inline } from '~/shared/text';

/** Text with the words someone searched for marked. */
export const Marked = ({ text, find }: { text: string; find?: RegExp }) =>
  find ? pieces(text, find).map((v, i) => (i % 2 ? <mark key={i}>{v}</mark> : v)) : text;

function Called({ id, find }: { id: string; find?: RegExp }) {
  const name = useState$((s) => (s.people[id]?.gone ? undefined : s.people[id]?.name));
  const me = useState$((s) => s.me.id === id);
  return <span className='called' data-me={me || undefined}><Marked text={name ?? 'someone'} find={find} /></span>;
}

const run = (list: Inline[], find?: RegExp): ReactNode[] =>
  list.map((x, i) => {
    if (x.t === 'text') return <Marked key={i} text={x.v} find={find} />;
    if (x.t === 'code') return <code key={i}><Marked text={x.v} find={find} /></code>;
    if (x.t === 'strong') return <strong key={i}>{run(x.c, find)}</strong>;
    if (x.t === 'em') return <em key={i}>{run(x.c, find)}</em>;
    if (x.t === 'del') return <del key={i}>{run(x.c, find)}</del>;
    if (x.t === 'mention') return <Called key={i} id={x.id} find={find} />;
    if (x.t !== 'link') return null;
    return (
      <a key={i} href={x.href} target='_blank' rel='noopener noreferrer nofollow ugc'>
        {run(x.c, find)}
      </a>
    );
  });

/** Draws a message as elements. Its text is never treated as HTML. */
export const Words = memo(function Words({ body, words }: { body: string; words?: string }) {
  const find = words ? finder(words) : undefined;
  return parseBlocks(body).map((b, i) => {
    if (b.t === 'pre') return <pre key={i} tabIndex={0}><Marked text={b.v} find={find} /></pre>;
    if (b.t === 'quote') return <blockquote key={i}>{run(b.c, find)}</blockquote>;
    if (b.t === 'list') {
      const Tag = b.ordered ? 'ol' : 'ul';
      return <Tag key={i}>{b.items.map((x, n) => <li key={n}>{run(x, find)}</li>)}</Tag>;
    }
    return <p key={i}>{run(b.c, find)}</p>;
  });
});
