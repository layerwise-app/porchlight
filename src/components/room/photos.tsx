import { useState } from 'react';
import { Dialog, DialogContent, DialogTitle } from '~/components/ui/dialog';
import type { Photo } from '~/shared/types';

export function photoSources(p: Photo, invitation?: string) {
  if (!p.src) return { src: `/api/photos/${p.id}${invitation ? `?i=${invitation}` : ''}` };
  if (p.src.startsWith('blob:')) return { src: p.src };
  return {
    src: `${p.src}-960.webp`,
    srcSet: `${p.src}-480.webp 480w, ${p.src}-960.webp 960w, ${p.src}-1600.webp ${p.width}w`,
    sizes: '(max-width: 719px) calc(100vw - 32px), 480px'
  };
}

/** Photos keep their space before they load, so nothing below them moves. */
export function Photos({ photos, invitation }: { photos: Photo[]; invitation?: string }) {
  const [big, setBig] = useState<Photo | null>(null);
  const [lost, setLost] = useState<string[]>([]);
  if (!photos.length) return null;
  const one = photos.length === 1;
  return (
    <div className={`my-1.5 grid gap-1.5 ${one ? '' : 'max-w-[480px] grid-cols-2'}`}>
      {photos.map((p) => {
        const ratio = Math.max(0.72, Math.min(2.2, p.width / p.height));
        return (
          <button
            key={p.id}
            type='button'
            onClick={() => setBig(p)}
            aria-label={`See the photo larger: ${p.alt || 'no description'}`}
            className='relative block w-full overflow-hidden rounded bg-muted'
            style={{
              aspectRatio: one ? ratio : 1,
              maxWidth: one ? Math.min(480, Math.round(430 * ratio), Math.max(p.width, 160)) : undefined
            }}
          >
            {lost.includes(p.id) ? (
              <span className='absolute inset-0 grid place-items-center p-4 text-center text-[15px] text-muted-foreground'>
                This photo did not load. {p.alt}
              </span>
            ) : (
              <img
                {...photoSources(p, invitation)}
                alt={p.alt}
                width={p.width}
                height={p.height}
                loading='lazy'
                decoding='async'
                className='size-full object-cover'
                onError={() => setLost((l) => [...l, p.id])}
              />
            )}
          </button>
        );
      })}
      <Dialog open={Boolean(big)} onOpenChange={() => setBig(null)}>
        <DialogContent className='max-h-[94dvh] w-auto max-w-[94vw] gap-3 p-3 sm:max-w-[min(94vw,1100px)]'>
          <DialogTitle className='sr-only'>Photo</DialogTitle>
          {big ? (
            <figure>
              <img {...photoSources(big, invitation)} sizes='94vw' alt={big.alt} width={big.width} height={big.height} className='max-h-[80dvh] w-auto max-w-full rounded-sm object-contain' />
              {big.alt ? <figcaption className='mt-2 max-w-prose pr-10 text-[15px] text-muted-foreground'>{big.alt}</figcaption> : null}
            </figure>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
