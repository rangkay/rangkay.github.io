/** Browser events that concern saved data: other tabs, and coming back to this one. */
import { STORAGE_KEY } from './persist';
import { syncFromStorage } from './store';

export function watchPage(): void {
  // A hidden tab waits until it is shown again, so its message about the change is actually seen.
  const sync = () => {
    if (document.visibilityState === 'visible') syncFromStorage();
  };
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) sync();
  });
  document.addEventListener('visibilitychange', sync);
}
