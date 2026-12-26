import { createFileRoute } from '@tanstack/react-router';
import { run, type ActionName } from '~/server/actions';
import { contextFor, errorResponse, needSameSite } from '~/server/live';
import { PorchError } from '~/shared/types';

export const Route = createFileRoute('/api/porch/$action')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        try {
          needSameSite(request);
          if (!request.headers.get('content-type')?.startsWith('application/json'))
            throw new PorchError('invalid', 'Send JSON.');
          const input: unknown = await request.json().catch(() => null);
          const ctx = await contextFor(request);
          const answer = await run(ctx, params.action as ActionName, input);
          return Response.json(answer, { headers: ctx.headers });
        } catch (error) {
          return errorResponse(error);
        }
      }
    }
  }
});
