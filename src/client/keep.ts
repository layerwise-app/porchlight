/** Small things kept in this browser. Failing to keep them is never an error. */
export function keep(key: string, value: unknown) {
  try {
    localStorage.setItem(`porchlight:${key}`, JSON.stringify(value));
  } catch {
    // Storage is full or turned off.
  }
}

export function recall<T>(key: string): T | null {
  try {
    const text = localStorage.getItem(`porchlight:${key}`);
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}
