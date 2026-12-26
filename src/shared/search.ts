/** What a room's address can say: a message to open at, and to answer it. */
export const roomSearch = (s: Record<string, unknown>): { m?: string; answer?: boolean } => ({
  ...(typeof s.m === 'string' ? { m: s.m } : {}),
  ...(s.answer ? { answer: true } : {})
});
