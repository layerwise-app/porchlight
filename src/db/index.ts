import { env } from 'cloudflare:workers';
import { openDb } from '~/server/context';

// `DB` is the Cloudflare D1 binding declared in `wrangler.jsonc`. Import `db`
// only from server code. Tests open their own with `openDb`.
export const db = openDb(env.DB);
