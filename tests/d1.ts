import { drizzle } from 'drizzle-orm/d1';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';

export type D1 = Parameters<typeof drizzle>[0];
type Query = { sql: string; params: unknown[] };
type Result = { results: unknown[]; meta: { rows_read: number }; raw?: unknown[][] };

/** Counts rows read, as D1 reports and bills them, and the queries sent. */
export class Meter {
  rows = 0;
  queries = 0;
  reset() {
    this.rows = 0;
    this.queries = 0;
  }
}

const WORKER = `export default { async fetch(request, env) {
  const { queries, mode } = await request.json();
  const made = queries.map((q) => env.DB.prepare(q.sql).bind(...q.params));
  try {
    if (mode === 'batch') return Response.json({ list: await env.DB.batch(made) });
    if (mode === 'raw') {
      const raw = await made[0].raw();
      const cost = /^\\s*(select|with)/i.test(queries[0].sql) ? (await made[0].all()).meta : { rows_read: 0 };
      return Response.json({ list: [{ raw, results: [], meta: cost }] });
    }
    return Response.json({ list: [await made[0].all()] });
  } catch (error) { return Response.json({ error: String(error.message) }); }
} }`;

/**
 * A real D1 in memory, asked with 1 local request per query. This is the
 * engine that published apps use, so order, limits, and row counts are true.
 */
export async function memoryD1() {
  const server = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: WORKER,
      compatibilityDate: '2026-04-27',
      d1Databases: ['DB']
    })
  );
  const url = await server.ready;
  const meter = new Meter();
  const ask = async (queries: Query[], mode: 'all' | 'raw' | 'batch') => {
    const response = await fetch(url, {
      method: 'POST',
      body: JSON.stringify({ queries, mode })
    });
    const answer = (await response.json()) as { list: Result[]; error?: string };
    if (answer.error) throw new Error(answer.error);
    meter.queries += queries.length;
    for (const r of answer.list) meter.rows += r.meta.rows_read;
    return answer.list;
  };
  const statement = (sql: string, params: unknown[] = []) => ({
    sql,
    params,
    bind: (...values: unknown[]) => statement(sql, values),
    all: async () => (await ask([{ sql, params }], 'all'))[0]!,
    run: async () => (await ask([{ sql, params }], 'all'))[0]!,
    raw: async () => (await ask([{ sql, params }], 'raw'))[0]!.raw!
  });
  const d1 = {
    prepare: (sql: string) => statement(sql),
    batch: (list: Query[]) =>
      ask(list.map(({ sql, params }) => ({ sql, params })), 'batch')
  };
  return { d1: d1 as unknown as D1, meter, dispose: () => server.dispose() };
}
