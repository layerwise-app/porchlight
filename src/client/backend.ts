import type { ActionName, Input, Output } from '~/server/actions';
import { PorchError } from '~/shared/types';

/** Where the app gets its answers: the server, or the sample in the browser. */
export interface Backend {
  readonly sample: boolean;
  now(): number;
  ask<K extends ActionName>(name: K, input: Input<K>): Promise<Output<K>>;
  sendPhoto(input: {
    id: string;
    room: string;
    width: number;
    height: number;
    file: Blob;
  }): Promise<unknown>;
}

async function answer(response: Response): Promise<unknown> {
  const body = (await response.json().catch(() => null)) as {
    error?: { code: PorchError['code']; message: string; until?: number };
  } | null;
  if (response.ok) return body;
  const error = body?.error;
  throw new PorchError(
    error?.code ?? 'failed',
    error?.message ?? 'Something went wrong. Try again.',
    error?.until
  );
}

const OFFLINE = () =>
  new PorchError('offline', 'You are offline. This will go when you are back.');

export async function ask<K extends ActionName>(
  name: K,
  input: Input<K>
): Promise<Output<K>> {
  const response = await fetch(`/api/porch/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input ?? {}),
    signal: AbortSignal.timeout(20_000)
  }).catch(() => {
    throw OFFLINE();
  });
  return (await answer(response)) as Output<K>;
}

export const remote: Backend = {
  sample: false,
  now: Date.now,
  ask,
  async sendPhoto({ id, room, width, height, file }) {
    const query = new URLSearchParams({ id, room, w: String(width), h: String(height) });
    const response = await fetch(`/api/photos?${query}`, {
      method: 'POST',
      headers: { 'content-type': file.type || 'application/octet-stream' },
      body: file,
      signal: AbortSignal.timeout(60_000)
    }).catch(() => {
      throw OFFLINE();
    });
    return answer(response);
  }
};
