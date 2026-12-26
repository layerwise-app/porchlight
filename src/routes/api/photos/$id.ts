import { createFileRoute } from '@tanstack/react-router';
import { contextFor, errorResponse } from '~/server/live';
import { findPhoto } from '~/server/photos';
import { PorchError } from '~/shared/types';

/**
 * Photos have no public address. This checks membership on every view, and
 * `no-cache` makes the browser ask again before it shows a kept copy.
 */
export const Route = createFileRoute('/api/photos/$id')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const ctx = await contextFor(request);
          const invitation = new URL(request.url).searchParams.get('i');
          const photo = await findPhoto(ctx, params.id, invitation);
          const headers = {
            'cache-control': 'private, no-cache',
            etag: `"${photo.id}"`,
            'content-type': photo.type,
            'x-content-type-options': 'nosniff',
            'content-security-policy': "default-src 'none'; sandbox",
            'cross-origin-resource-policy': 'same-origin'
          };
          if (request.headers.get('if-none-match') === headers.etag)
            return new Response(null, { status: 304, headers });
          const file = await ctx.storage.get(photo.key);
          if (!file) throw new PorchError('not-found', 'That photo is not here.');
          return new Response(file.body, { headers });
        } catch (error) {
          return errorResponse(error);
        }
      }
    }
  }
});
