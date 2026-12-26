import { test } from 'vitest';
import { config } from '~/porchlight.config';
import { world, type Actor } from './world';

/**
 * Counts the database rows that 100 people cost in 1 hour. It plays a few
 * minutes on a fast clock against a real local D1, then multiplies.
 * Run it with `pnpm measure`.
 */
const PEOPLE = 100;
const { steps } = config.polling;

async function crowd() {
  const w = await world();
  const people: Actor[] = [];
  const { token } = await w.invite(PEOPLE);
  for (let i = 0; i < PEOPLE; i += 10)
    people.push(...(await Promise.all(Array.from({ length: 10 }, (_, n) => w.join(`Person ${i + n}`, token)))));
  const room = await w.room();
  const cursors = new Map<string, string>();
  for (const p of people) cursors.set(p.id, (await p.ask('boot')).cursor);
  const round = () =>
    Promise.all(
      people.map(async (p) => {
        const answer = await p.ask('sync', { cursor: cursors.get(p.id)!, room });
        cursors.set(p.id, answer.cursor);
        const last = answer.changes.flatMap((c) => (c.k === 'message' && c.m.author !== p.id ? [c.m.seq] : [])).at(-1);
        // The browser says what was read, as it does when the line is on screen.
        if (last) await p.ask('markRead', { room, seq: last });
      })
    );
  // Everyone arrives first, so arriving is not counted.
  for (let i = 0; i < 4; i++) {
    await round();
    w.pass(2000);
  }
  return { w, people, room, round };
}

const show = (what: string, rows: number, queries: number, asked: number, times: number) =>
  console.log(
    `${what}: ${Math.round(rows * times).toLocaleString('en-US')} rows read, ` +
      `${Math.round(asked * times).toLocaleString('en-US')} requests, ${(queries / asked).toFixed(2)} queries and ${(rows / asked).toFixed(2)} rows per request`
  );

test('a silent hour', { timeout: 120_000 }, async () => {
  const { w, round } = await crowd();
  const slow = steps.at(-1)!;
  const minutes = 6;
  const rounds = (minutes * 60) / slow;
  w.meter.reset();
  for (let i = 0; i < rounds; i++) {
    await round();
    w.pass(slow * 1000);
  }
  await w.settle();
  show('Silent hour, 100 people', w.meter.rows, w.meter.queries, rounds * PEOPLE, 60 / minutes);
  await w.dispose();
});

test('a busy hour', { timeout: 120_000 }, async () => {
  const { w, people, room, round } = await crowd();
  const fast = steps[0]!;
  const seconds = 60;
  const rounds = seconds / fast;
  w.meter.reset();
  for (let i = 0; i < rounds; i++) {
    // 10 messages and 5 reactions a minute, in the room everyone is in.
    if (i % 4 === 0) {
      const who = people[(i * 7) % PEOPLE]!;
      const m = await w.say(who, room, `Message ${i}`);
      if (i % 8 === 0) await people[(i * 3 + 1) % PEOPLE]!.ask('react', { id: m.id, emoji: '👍', on: true });
    }
    await round();
    w.pass(fast * 1000);
  }
  await w.settle();
  show('Busy hour, 100 people', w.meter.rows, w.meter.queries, rounds * PEOPLE, 3600 / seconds);
  await w.dispose();
});
