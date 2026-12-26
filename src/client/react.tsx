import { createContext, use, useRef, useSyncExternalStore } from 'react';
import type { Porch, State } from './porch';

export const PorchContext = createContext<Porch | null>(null);

export function usePorch(): Porch {
  const porch = use(PorchContext);
  if (!porch) throw new Error('usePorch needs a PorchContext');
  return porch;
}

const same = (a: unknown, b: unknown) => {
  if (Object.is(a, b)) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((x, i) => Object.is(x, b[i]));
};

/** Reads part of the state. Lists with the same items count as unchanged. */
export function useState$<T>(select: (s: State) => T): T {
  const porch = usePorch();
  const last = useRef<{ value: T } | null>(null);
  const read = () => {
    const value = select(porch.get());
    if (last.current && same(last.current.value, value)) return last.current.value;
    last.current = { value };
    return value;
  };
  return useSyncExternalStore(porch.subscribe, read, read);
}
