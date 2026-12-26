/** Browser events: other tabs, leaving or coming back to this one, and printing. */
import { flushSync } from 'react-dom';
import { STORAGE_KEY } from './persist';
import { flushSave, setPrinting, syncFromStorage } from './store';

export function watchPage(): void {
  // A hidden tab waits until it is shown again, so its message about the change is actually seen.
  const sync = () => {
    if (document.visibilityState === 'visible') syncFromStorage();
  };
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) sync();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSave();
    else syncFromStorage();
  });
  window.addEventListener('pagehide', flushSave);
  // The page is captured as soon as beforeprint returns, so the light version must be drawn by then.
  window.addEventListener('beforeprint', () => flushSync(() => setPrinting(true)));
  window.addEventListener('afterprint', () => setPrinting(false));
}
