/** The same change must read as good or bad everywhere: on the board and in the composer's suggestions. */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { mkCard } from '../core/board';
import type { CardResult } from '../core/engine';
import { MEASURES } from '../core/semantic';
import { CardBody, MiniDom } from './CardBody';

const result = (delta: number): CardResult => ({
  id: 'c', status: 'ok', cacheLayer: 'sample', asOf: '', effectiveFilters: {}, ignoredFilters: [],
  categories: null, series: [], single: 10, spark: [1, 2], delta, spread: [],
});
const tone = (html: string) => /class="delta (up|down)"/.exec(html)?.[1];

describe('change colour', () => {
  it.each(Object.values(MEASURES).map((m) => [m.id, m.good] as const))('%s is good when it goes %s', (measure, good) => {
    const card = mkCard({ measure }, 'kpi');
    [4.2, -4.2].forEach((delta) => {
      const expected = delta > 0 === (good === 'up') ? 'up' : 'down';
      const board = renderToStaticMarkup(<CardBody card={card} r={result(delta)} />);
      const mini = renderToStaticMarkup(<MiniDom type="kpi" card={card} r={result(delta)} />);
      expect(tone(board)).toBe(expected);
      expect(tone(mini)).toBe(expected);
      [board, mini].forEach((html) => expect(html).toContain(delta > 0 ? '▲' : '▼'));
    });
  });

  it('never paints "no change" as bad', () => {
    ['output', 'reject'].forEach((measure) => {
      const card = mkCard({ measure }, 'kpi');
      expect(tone(renderToStaticMarkup(<MiniDom type="kpi" card={card} r={result(0)} />))).toBe('up');
    });
  });
});
