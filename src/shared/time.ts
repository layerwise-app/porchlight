import { config } from '~/porchlight.config';

const f = (o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(config.community.locale, o);
const clock = f({ hour: 'numeric', minute: '2-digit' });
const long = f({ month: 'long', day: 'numeric', year: 'numeric' });
const weekday = f({ weekday: 'long', month: 'long', day: 'numeric' });

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const startOfDay = (at: number) => new Date(at).setHours(0, 0, 0, 0);
export const daysApart = (now: number, at: number) =>
  Math.round((startOfDay(now) - startOfDay(at)) / DAY);

export const time = (at: number) => clock.format(at);
export const date = (at: number) => long.format(at);

export function day(at: number, now: number): string {
  const n = daysApart(now, at);
  if (n === 0) return 'Today';
  if (n === 1) return 'Yesterday';
  return n < 300 ? weekday.format(at) : long.format(at);
}

export function when(at: number, now: number): string {
  const n = daysApart(now, at);
  if (n === 0) return `today at ${time(at)}`;
  if (n === 1) return `yesterday at ${time(at)}`;
  return `${long.format(at)} at ${time(at)}`;
}

export const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString(config.community.locale)} ${n === 1 ? one : many}`;
