/**
 * Which font stack canvas text uses right now.
 *
 * A canvas is not repainted when a web font arrives, and ECharts remembers text widths per font
 * string. So charts name the fallback stack until the web font is really loaded and only then
 * switch to the full stack, which is measured afresh.
 */
import { FALLBACK_FONT, FONT } from './options';

/** The weights chart text is drawn in. */
const WEIGHTS = [400, 600, 700, 800];

let ready = false;
let loading = false;
const listeners = new Set<() => void>();

function load(): void {
  if (loading || typeof document === 'undefined' || !document.fonts?.load) return;
  loading = true;
  Promise.all(WEIGHTS.map((w) => document.fonts.load(`${w} 12px 'Plus Jakarta Sans'`))).then(
    (faces) => {
      // An empty list means the stylesheet never arrived: there is no such font to switch to.
      if (faces.some((f) => !f.length)) return;
      ready = true;
      listeners.forEach((cb) => cb());
    },
    () => { /* blocked or offline: keep the fallback */ },
  );
}

export const chartFont = (): string => (ready ? FONT : FALLBACK_FONT);

export function watchFont(cb: () => void): () => void {
  listeners.add(cb);
  load();
  return () => { listeners.delete(cb); };
}
