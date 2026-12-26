import { and, eq, isNull, lt } from 'drizzle-orm';
import { attachment } from '~/db/schema';
import { getStorageErrorCode } from '~/lib/storage';
import { photoType, stripPhoto } from '~/shared/photos';
import { DAY, HOUR } from '~/shared/time';
import { PorchError } from '~/shared/types';
import type { Ctx } from './context';
import { findSelf, needRoom, take, type Self } from './guard';
import { guestMaySee } from './people';

const ENDING = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif'
} as const;

/** Keeps a photo that is not in a message yet. The browser makes its ID. */
export async function savePhoto(
  ctx: Ctx,
  self: Self,
  input: { id: string; room: string; width: number; height: number; bytes: Uint8Array }
) {
  const where = await needRoom(ctx, self.id, input.room);
  const [before] = await ctx.db
    .select({ memberId: attachment.memberId })
    .from(attachment)
    .where(eq(attachment.id, input.id));
  if (before) {
    if (before.memberId !== self.id) throw new PorchError('invalid', 'Add the photo again.');
    return { id: input.id };
  }
  if (input.bytes.length > ctx.config.limits.photoBytes)
    throw new PorchError('invalid', 'Photos can be up to 10 MB each.');
  if (!(await take(ctx, `photo:${self.id}`, 120, HOUR)))
    throw new PorchError('slow-down', 'That is a lot of photos. Wait a while and try again.');
  const type = photoType(input.bytes);
  if (!type) throw new PorchError('invalid', 'Use a JPEG, PNG, WebP, or GIF photo.');

  const clean = stripPhoto(input.bytes);
  const key = `photos/${input.id}.${ENDING[type]}`;
  try {
    await ctx.storage.put(key, clean.slice().buffer, { contentType: type });
  } catch (error) {
    if (getStorageErrorCode(error) === 'StorageQuotaExceeded')
      throw new PorchError('full', 'There is no room for more photos. Tell a host.');
    throw error;
  }
  const size = (n: number) => Math.max(1, Math.min(10_000, Math.round(n) || 1));
  await ctx.db.insert(attachment).values({
    id: input.id,
    roomId: where.id,
    memberId: self.id,
    key,
    type,
    bytes: clean.length,
    width: size(input.width),
    height: size(input.height),
    createdAt: ctx.now()
    // The same photo sent twice at once is still 1 photo.
  }).onConflictDoNothing();
  ctx.later(dropUnused(ctx, self));
  return { id: input.id };
}

/** Photos this person added and never sent, after a day. */
async function dropUnused(ctx: Ctx, self: Self) {
  const old = await ctx.db
    .delete(attachment)
    .where(
      and(
        eq(attachment.memberId, self.id),
        isNull(attachment.messageId),
        lt(attachment.createdAt, ctx.now() - DAY)
      )
    )
    .returning({ key: attachment.key });
  if (old.length) await ctx.storage.delete(old.map((o) => o.key));
}

/**
 * Finds a photo for whoever is asking. Members need to be able to read its
 * room. A guest needs a working invitation and a photo in Welcome.
 */
export async function findPhoto(ctx: Ctx, id: string, invitation: string | null) {
  const missing = () => new PorchError('not-found', 'That photo is not here.');
  const self = invitation && !ctx.sessionToken ? null : await findSelf(ctx);
  const [row] = await ctx.db.select().from(attachment).where(eq(attachment.id, id));
  if (!row) throw missing();
  if (self) {
    if (!row.messageId && row.memberId !== self.id) throw missing();
    await needRoom(ctx, self.id, row.roomId).catch(() => {
      throw missing();
    });
  } else if (!row.messageId || !(await guestMaySee(ctx, invitation!, row.roomId)))
    throw missing();
  return row;
}
