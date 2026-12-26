/**
 * Autosave. In the demo the dashboards live in this browser's localStorage; in the product the
 * same calls become small PATCH requests to Directus with a revision number. When storage is
 * blocked (private window) or full, the state is kept for the session and the top bar says so.
 */
import { loadStored, mergeStored, withBoardIds, type LoadedState, type StoredChange } from '../core/migrate';

export const STORAGE_KEY = 'rangkai.v2';

/** What is stored now; undefined when it is missing or not readable as JSON. */
function readRaw(): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '') as unknown;
  } catch {
    return undefined;
  }
}

function writeRaw(raw: unknown): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(raw));
    return true;
  } catch {
    return false;
  }
}

export function loadState(): LoadedState | null {
  const raw = readRaw();
  const fixed = withBoardIds(raw);
  if (fixed !== raw) writeRaw(fixed);
  return loadStored(fixed);
}

/** Returns false when the change could not be stored and only lives in this session. */
export function saveState(change: StoredChange): boolean {
  return writeRaw(mergeStored(readRaw(), change));
}
