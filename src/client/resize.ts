import { config } from '~/porchlight.config';

const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const LONGEST = 1800;

/**
 * Redraws a photo smaller, which also leaves its location and camera data
 * behind. Moving GIFs are kept as they are. The server cleans those.
 */
export async function readyPhoto(file: File) {
  if (!TYPES.includes(file.type))
    throw new Error('Use a JPEG, PNG, WebP, or GIF photo.');
  const max = config.limits.photoBytes;
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error('This photo could not be opened.');
  });
  if (file.type === 'image/gif') {
    if (file.size > max) throw new Error('Photos can be up to 10 MB each.');
    return { file: file as Blob, width: picture.width, height: picture.height };
  }
  const scale = Math.min(1, LONGEST / Math.max(picture.width, picture.height));
  const width = Math.max(1, Math.round(picture.width * scale));
  const height = Math.max(1, Math.round(picture.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(picture, 0, 0, width, height);
  picture.close();
  const as = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.84));
  // Safari cannot write WebP and answers with PNG instead.
  const webp = await as('image/webp');
  const blob = webp?.type === 'image/webp' ? webp : await as('image/jpeg');
  if (!blob) throw new Error('This photo could not be opened.');
  if (blob.size > max) throw new Error('Photos can be up to 10 MB each.');
  return { file: blob, width, height };
}
