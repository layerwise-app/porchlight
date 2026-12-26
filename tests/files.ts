const bytes = (...parts: (number[] | string)[]) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));

/** A tiny JPEG shell with EXIF GPS text, XMP, and a comment to find. */
export const jpegWithLocation = () => {
  const segment = (marker: number, body: string) => {
    const n = body.length + 2;
    return [0xff, marker, n >> 8, n & 255, ...[...body].map((c) => c.charCodeAt(0))];
  };
  return bytes(
    [0xff, 0xd8],
    segment(0xe0, 'JFIF\0\x01\x01'),
    segment(0xe1, 'Exif\0\0GPS 46.7867 N 92.1005 W'),
    segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0GPSLatitude'),
    segment(0xfe, 'comment at home'),
    segment(0xdb, 'table'),
    [0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9],
    'GPS after the end'
  );
};

const u32 = (n: number, little = false) => {
  const b = [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  return little ? b.reverse() : b;
};
const chunk = (name: string, body: string) =>
  [...u32(body.length), ...[...name + body].map((c) => c.charCodeAt(0)), 0, 0, 0, 0];

export const pngWithLocation = () =>
  bytes([0x89], 'PNG\r\n\x1a\n', chunk('IHDR', '0123456789abc'), chunk('eXIf', 'GPS here'), chunk('tEXt', 'GPS'), chunk('IDAT', 'pixels'), chunk('IEND', ''));

export const webpWithLocation = () => {
  const c = (name: string, body: string) => [
    ...[...name].map((x) => x.charCodeAt(0)),
    ...u32(body.length, true),
    ...[...body].map((x) => x.charCodeAt(0)),
    ...(body.length % 2 ? [0] : [])
  ];
  const body = [...c('VP8X', '\x0c\0\0\0\0\0\0\0\0\0'), ...c('VP8 ', 'pixels'), ...c('EXIF', 'GPS here'), ...c('XMP ', 'GPS')];
  return bytes('RIFF', u32(body.length + 4, true), 'WEBP', body);
};

export const gifWithLocation = () =>
  bytes(
    'GIF89a', [1, 0, 1, 0, 0x80, 0, 0], [0, 0, 0, 255, 255, 255],
    [0x21, 0xff, 11], 'NETSCAPE2.0', [3, 1, 0, 0, 0],
    [0x21, 0xff, 11], 'XMP DataXMP', [4], 'GPS!', [0],
    [0x21, 0xfe, 4], 'GPS?', [0],
    [0x21, 0xf9, 4, 0, 0, 0, 0, 0],
    [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0, 0x3b]
  );
