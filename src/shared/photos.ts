/**
 * Removes location, camera, and text data from photos without decoding them.
 * The browser already redraws photos before sending. The server runs this on
 * every upload so that nothing depends on the browser having done it.
 */

export type PhotoType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';

const ascii = (b: Uint8Array, at: number, n: number) =>
  String.fromCharCode(...b.subarray(at, at + n));

export function photoType(b: Uint8Array): PhotoType | null {
  if (b.length < 16) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return 'image/png';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP')
    return 'image/webp';
  if (/^GIF8[79]a$/.test(ascii(b, 0, 6))) return 'image/gif';
  return null;
}

export function stripPhoto(b: Uint8Array): Uint8Array {
  const type = photoType(b);
  if (type === 'image/jpeg') return stripJpeg(b);
  if (type === 'image/png') return stripPng(b);
  if (type === 'image/webp') return stripWebp(b);
  if (type === 'image/gif') return stripGif(b);
  throw new Error('Not a photo');
}

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function stripJpeg(b: Uint8Array): Uint8Array {
  const keep = [b.subarray(0, 2)];
  let at = 2;
  while (at + 4 <= b.length && b[at] === 0xff) {
    const marker = b[at + 1]!;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xda) {
      // Pixels follow. Stop at the end marker so nothing can trail behind it.
      let end = b.length;
      for (let i = b.length - 2; i > at; i--)
        if (b[i] === 0xff && b[i + 1] === 0xd9) {
          end = i + 2;
          break;
        }
      keep.push(b.subarray(at, end));
      break;
    }
    const size = (b[at + 2]! << 8) | b[at + 3]!;
    const segment = b.subarray(at, at + 2 + size);
    // Keep JFIF (E0) and color data (E2 ICC, EE Adobe). Drop EXIF, XMP, IPTC,
    // other application data, and comments.
    const isApp = marker >= 0xe0 && marker <= 0xef;
    const icc = marker === 0xe2 && ascii(b, at + 4, 11) === 'ICC_PROFILE';
    if (marker !== 0xfe && (!isApp || marker === 0xe0 || marker === 0xee || icc))
      keep.push(segment);
    at += 2 + size;
  }
  return join(keep);
}

function stripPng(b: Uint8Array): Uint8Array {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const keep = [b.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= b.length) {
    const size = view.getUint32(at) + 12;
    const name = ascii(b, at + 4, 4);
    if (!['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME'].includes(name))
      keep.push(b.subarray(at, at + size));
    at += size;
    if (name === 'IEND') break;
  }
  return join(keep);
}

function stripWebp(b: Uint8Array): Uint8Array {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const keep: Uint8Array[] = [];
  let at = 12;
  while (at + 8 <= b.length) {
    const name = ascii(b, at, 4);
    const size = view.getUint32(at + 4, true);
    const chunk = b.slice(at, at + 8 + size + (size % 2));
    if (name === 'VP8X') chunk[8]! &= ~0b1100;
    if (name !== 'EXIF' && name !== 'XMP ') keep.push(chunk);
    at += 8 + size + (size % 2);
  }
  const body = join(keep);
  const head = b.slice(0, 12);
  new DataView(head.buffer).setUint32(4, body.length + 4, true);
  return join([head, body]);
}

function stripGif(b: Uint8Array): Uint8Array {
  const keep: Uint8Array[] = [];
  let at = 13 + (b[10]! & 0x80 ? 3 * 2 ** ((b[10]! & 7) + 1) : 0);
  keep.push(b.subarray(0, at));
  const afterBlocks = (from: number) => {
    let i = from;
    while (i < b.length && b[i]) i += b[i]! + 1;
    return i + 1;
  };
  while (at < b.length) {
    if (b[at] === 0x21) {
      const end = afterBlocks(at + 2);
      const label = b[at + 1];
      const loop = label === 0xff && ascii(b, at + 3, 8) === 'NETSCAPE';
      if (label === 0xf9 || loop) keep.push(b.subarray(at, end));
      at = end;
    } else if (b[at] === 0x2c) {
      const flags = b[at + 9]!;
      const pixels = at + 10 + (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
      const end = afterBlocks(pixels + 1);
      keep.push(b.subarray(at, end));
      at = end;
    } else break;
  }
  keep.push(Uint8Array.of(0x3b));
  return join(keep);
}
