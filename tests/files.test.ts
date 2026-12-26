import { execFileSync } from 'node:child_process';
import { expect, test } from 'vitest';
import { photoType, stripPhoto } from '~/shared/photos';
import { gifWithLocation, jpegWithLocation, pngWithLocation, webpWithLocation } from './files';

test.each([
  ['image/jpeg', jpegWithLocation(), 'table'],
  ['image/png', pngWithLocation(), 'pixels'],
  ['image/webp', webpWithLocation(), 'pixels'],
  ['image/gif', gifWithLocation(), 'NETSCAPE2.0']
])('%s photos lose their location and keep their picture', (type, photo, kept) => {
  const clean = stripPhoto(photo);
  const text = String.fromCharCode(...clean);
  expect(photoType(clean)).toBe(type);
  expect(text).not.toMatch(/GPS|XMP|Exif|EXIF|eXIf|comment at home/);
  expect(text).toContain(kept);
});

test('the design system file matches the config', () => {
  expect(() => execFileSync('node', ['scripts/theme.mjs', '--check'], { stdio: 'pipe' })).not.toThrow();
});
