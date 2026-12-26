import { Fragment, memo } from 'react';
import { useState$ } from '~/client/react';
import { parseBlocks, type Inline } from '~/shared/text';

function Called({ id }: { id: string }) {
  const name = useState$((s) => (s.people[id]?.gone ? undefined : s.people[id]?.name));
  const me = useState$((s) => s.me.id === id);
  return <span className='called' data-me={me || undefined}>{name ?? 'someone'}</span>;
}

const run = (list: Inline[]) =>
  list.map((x, i) => {
    if (x.t === 'text') return <Fragment key={i}>{x.v}</Fragment>;
    if (x.t === 'code') return <code key={i}>{x.v}</code>;
    if (x.t === 'strong') return <strong key={i}>{run(x.c)}</strong>;
    if (x.t === 'em') return <em key={i}>{run(x.c)}</em>;
    if (x.t === 'del') return <del key={i}>{run(x.c)}</del>;
    if (x.t === 'mention') return <Called key={i} id={x.id} />;
    if (x.t !== 'link') return null;
    return (
      <a key={i} href={x.href} target='_blank' rel='noopener noreferrer nofollow ugc'>
        {run(x.c)}
      </a>
    );
  });

/** Draws a message as elements. Its text is never treated as HTML. */
export const Words = memo(function Words({ body }: { body: string }) {
  return parseBlocks(body).map((b, i) => {
    if (b.t === 'pre') return <pre key={i} tabIndex={0}>{b.v}</pre>;
    if (b.t === 'quote') return <blockquote key={i}>{run(b.c)}</blockquote>;
    if (b.t === 'list') {
      const Tag = b.ordered ? 'ol' : 'ul';
      return <Tag key={i}>{b.items.map((x, n) => <li key={n}>{run(x)}</li>)}</Tag>;
    }
    return <p key={i}>{run(b.c)}</p>;
  });
});
