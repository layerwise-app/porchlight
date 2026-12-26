/**
 * Messages are plain text with light Markdown. They are cleaned on the server
 * and drawn as React elements, so nothing in them is ever treated as HTML.
 */

const DANGEROUS =
  /<(script|style|iframe|object|embed|template|noscript|svg|math)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/?(script|style|iframe|object|embed|template|noscript|link|meta|base|form|svg|math|img|video|audio|source|input|button)\b[^>]*>/gi;
const HANDLER = /\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)(?=[^<]*>)/gi;
const UNSAFE_LINK =
  /\b(?:javascript|vbscript|data|file|blob)\s*:(?=\s*[^\s])/gi;
// Direction overrides and invisible characters that can disguise a link.
// oxlint-disable-next-line no-control-regex
const INVISIBLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

export function cleanLine(text: string, max: number): string {
  return text
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** Code keeps its characters. Everything else loses scripts and odd links. */
export function cleanBody(text: string): string {
  const tidy = text
    .replace(/\r\n?/g, '\n')
    .replace(INVISIBLE, '')
    .normalize('NFC');
  return tidy
    .split(/(```[\s\S]*?```|`[^`\n]+`)/)
    .map((part, i) => (i % 2 ? part : cleanMarkup(part)))
    .join('')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

function cleanMarkup(text: string): string {
  let before: string;
  let after = text;
  // Removing one tag can uncover another, so repeat until nothing changes.
  do {
    before = after;
    after = before.replace(DANGEROUS, '').replace(HANDLER, '');
  } while (after !== before);
  return after.replace(/\]\(([^)]*)\)/g, (whole, href: string) =>
    safeLink(href) ? whole : ']'
  ).replace(UNSAFE_LINK, '');
}

export function safeLink(href: string): string | null {
  const value = href.trim();
  if (!/^(https?:\/\/|mailto:)/i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    return ['http:', 'https:', 'mailto:'].includes(url.protocol)
      ? url.href
      : null;
  } catch {
    return null;
  }
}

const MENTION = /<@([\w-]{1,64})>/g;

export function mentionsIn(body: string): string[] {
  const text = body.replace(/```[\s\S]*?```|`[^`\n]+`/g, '');
  return [...new Set([...text.matchAll(MENTION)].map((m) => m[1]!))];
}

/** Stored text to what a person types and reads: `<@id>` becomes `@Name`. */
export function showNames(
  body: string,
  nameOf: (id: string) => string | undefined
): string {
  return body.replace(MENTION, (_, id: string) => `@${nameOf(id) ?? 'someone'}`);
}

/** What a person typed to stored text. Longest names win. */
export function hideNames(
  text: string,
  people: { id: string; name: string }[]
): string {
  if (!text.includes('@')) return text;
  const sorted = [...people].sort((a, b) => b.name.length - a.name.length);
  return text
    .split(/(```[\s\S]*?```|`[^`\n]+`)/)
    .map((part, i) => {
      if (i % 2) return part;
      let out = '';
      let at = 0;
      while (at < part.length) {
        const next = part.indexOf('@', at);
        if (next < 0) break;
        out += part.slice(at, next);
        const rest = part.slice(next + 1);
        const found = sorted.find(
          (p) =>
            rest.slice(0, p.name.length).toLowerCase() ===
              p.name.toLowerCase() && !/^[\p{L}\p{N}]/u.test(rest.slice(p.name.length))
        );
        out += found ? `<@${found.id}>` : '@';
        at = next + 1 + (found ? found.name.length : 0);
      }
      return out + part.slice(at);
    })
    .join('');
}

export function plain(
  body: string,
  nameOf: (id: string) => string | undefined
): string {
  return showNames(body, nameOf)
    .replace(/```\w*\n?|```/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/^>\s?/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'strong' | 'em' | 'del'; c: Inline[] }
  | { t: 'link'; href: string; c: Inline[] }
  | { t: 'mention'; id: string };

export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'quote'; c: Inline[] }
  | { t: 'list'; ordered: boolean; items: Inline[][] }
  | { t: 'pre'; v: string };

const INLINE =
  /`([^`\n]+)`|\*\*([^\n]+?)\*\*|~~([^\n]+?)~~|(?<![\w*])\*([^*\n]+?)\*(?![\w*])|(?<!\w)_([^_\n]+?)_(?!\w)|!?\[([^\]\n]+)\]\(([^()\s]+)\)|<@([\w-]{1,64})>|(https?:\/\/[^\s<>]+)/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push({ t: 'text', v: text.slice(last, m.index) });
    let end = m.index + m[0].length;
    if (m[1] !== undefined) out.push({ t: 'code', v: m[1] });
    else if (m[2] !== undefined) out.push({ t: 'strong', c: parseInline(m[2]) });
    else if (m[3] !== undefined) out.push({ t: 'del', c: parseInline(m[3]) });
    else if (m[4] !== undefined) out.push({ t: 'em', c: parseInline(m[4]) });
    else if (m[5] !== undefined) out.push({ t: 'em', c: parseInline(m[5]) });
    else if (m[6] !== undefined) {
      const href = safeLink(m[7]!);
      if (href) out.push({ t: 'link', href, c: [{ t: 'text', v: m[6] }] });
      else out.push({ t: 'text', v: m[6] });
    } else if (m[8] !== undefined) out.push({ t: 'mention', id: m[8] });
    else if (m[9] !== undefined) {
      const url = m[9].replace(/[.,;:!?'")\]]+$/, '');
      end = m.index + url.length;
      const href = safeLink(url);
      out.push(
        href
          ? { t: 'link', href, c: [{ t: 'text', v: url }] }
          : { t: 'text', v: url }
      );
    }
    last = end;
  }
  if (last < text.length) out.push({ t: 'text', v: text.slice(last) });
  return out;
}

export function parseBlocks(body: string): Block[] {
  const out: Block[] = [];
  body.split(/```(?:[\w-]*\n)?([\s\S]*?)```/).forEach((part, i) => {
    if (i % 2) {
      out.push({ t: 'pre', v: part.replace(/\n$/, '') });
      return;
    }
    let lines: string[] = [];
    let kind: 'p' | 'quote' | 'ul' | 'ol' = 'p';
    const flush = () => {
      if (!lines.length) return;
      if (kind === 'p') out.push({ t: 'p', c: parseInline(lines.join('\n')) });
      else if (kind === 'quote')
        out.push({ t: 'quote', c: parseInline(lines.join('\n')) });
      else
        out.push({
          t: 'list',
          ordered: kind === 'ol',
          items: lines.map(parseInline)
        });
      lines = [];
    };
    for (const line of part.split('\n')) {
      const quote = /^>\s?(.*)$/.exec(line);
      const ul = /^\s*[-*]\s+(.+)$/.exec(line);
      const ol = /^\s*\d{1,3}[.)]\s+(.+)$/.exec(line);
      const next = quote ? 'quote' : ul ? 'ul' : ol ? 'ol' : 'p';
      if (next !== kind || !line.trim()) flush();
      kind = next;
      if (line.trim()) lines.push((quote ?? ul ?? ol)?.[1] ?? line);
    }
    flush();
  });
  return out;
}
