import { createFileRoute } from '@tanstack/react-router';
import { findSelf } from '~/server/guard';
import { contextFor, errorResponse, needSameSite } from '~/server/live';
import { savePhoto } from '~/server/photos';
import { PorchError } from '~/shared/types';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Receives 1 photo as the request body. The rest is in the address. */
export const Route = createFileRoute('/api/photos/')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          needSameSite(request);
          const ctx = await contextFor(request);
          const self = await findSelf(ctx);
          const query = new URL(request.url).searchParams;
          const id = query.get('id') ?? '';
          const max = ctx.config.limits.photoBytes;
          if (!UUID.test(id)) throw new PorchError('invalid', 'Add the photo again.');
          if (Number(request.headers.get('content-length') ?? 0) > max)
            throw new PorchError('invalid', 'Photos can be up to 10 MB each.');
          const saved = await savePhoto(ctx, self, {
            id,
            room: query.get('room') ?? '',
            width: Number(query.get('w')),
            height: Number(query.get('h')),
            bytes: new Uint8Array(await request.arrayBuffer())
          });
          return Response.json(saved, { headers: ctx.headers });
        } catch (error) {
          return errorResponse(error);
        }
      }
    }
  }
});
