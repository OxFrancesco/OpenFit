/**
 * A JSON list in localStorage that never discards what it cannot read.
 * Unknown items (from a newer version, or damaged) are kept and written back;
 * a value that is not a list at all is copied aside before it is replaced.
 */
export function readLocalList<T>(key: string, isItem: (value: unknown) => value is T): { items: T[]; unreadable: unknown[] } {
  if (typeof localStorage === 'undefined') return { items: [], unreadable: [] };
  const raw = localStorage.getItem(key);
  if (raw === null) return { items: [], unreadable: [] };
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { parsed = null; }
  if (!Array.isArray(parsed)) {
    if (localStorage.getItem(`${key}.damaged`) === null) localStorage.setItem(`${key}.damaged`, raw);
    return { items: [], unreadable: [] };
  }
  const items: T[] = [];
  const unreadable: unknown[] = [];
  for (const value of parsed) {
    if (isItem(value)) items.push(value);
    else unreadable.push(value);
  }
  return { items, unreadable };
}

export function writeLocalList<T>(key: string, items: readonly T[], unreadable: readonly unknown[]) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify([...items, ...unreadable]));
  } catch {
    throw new Error('This browser could not save the entry. Free some site storage and try again.');
  }
}
