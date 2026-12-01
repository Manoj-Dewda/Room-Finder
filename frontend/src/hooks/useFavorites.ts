import { useCallback, useSyncExternalStore } from 'react';
import type { Listing } from '../api';

const KEY = 'room-finder:favorites';

function read(): Record<string, Listing> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}

// A module-level store, not component state: several components (the listings grid, the
// favourites section, individual cards) all show favourites at once, and a heart tapped in one
// must show up in the others immediately, not just after localStorage is read again on remount.
let saved: Record<string, Listing> = read();
const listeners = new Set<() => void>();

function set(next: Record<string, Listing>) {
  saved = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    /* storage full or unavailable: favourites just won't persist */
  }
  listeners.forEach((l) => l());
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export function useFavorites() {
  const snapshot = useSyncExternalStore(subscribe, () => saved);

  const toggle = useCallback((listing: Listing) => {
    const next = { ...saved };
    if (next[listing.id]) delete next[listing.id];
    else next[listing.id] = listing;
    set(next);
  }, []);

  const isSaved = useCallback((id: string) => id in snapshot, [snapshot]);
  const list = Object.values(snapshot);

  return { list, isSaved, toggle };
}
