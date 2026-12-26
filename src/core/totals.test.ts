/**
 * Every card counts from the same records, so two cards about the same thing must agree.
 * Totals are compared exactly, not within a tolerance.
 */
import { describe, expect, it } from 'vitest';
import { genData } from './engine';
import { normQ } from './query';
import { DASH_PERIODS, DIMS, MEASURES, SOURCES } from './semantic';
import type { Agg, DashboardFilters, DashPeriod, DimFilter, Query } from './types';

const AS_OF = new Date(2026, 8, 30, 8, 15);
const PERIOD_IDS = DASH_PERIODS.map(([id]) => id);
const FILTERS: DimFilter[][] = [
  [],
  [{ dim: 'lini', values: ['Lini 1'] }],
  [{ dim: 'lini', values: ['Lini 2', 'Lini 4'] }, { dim: 'shift', values: ['Shift 3'] }],
  [{ dim: 'defect', values: ['Retak', 'Label'] }, { dim: 'gudang', values: ['GD-B'] }],
];

const board = (period: DashPeriod, dims: DimFilter[] = []): DashboardFilters => ({ period, dims });
const ask = (q: Partial<Query>, f: DashboardFilters, asOf = AS_OF) => genData(normQ(q), f, { asOf });
const add = (v: number[]) => v.reduce((a, b) => a + b, 0);

function forEachScope(visit: (f: DashboardFilters, note: string) => void) {
  PERIOD_IDS.forEach((p) => FILTERS.forEach((dims) => visit(board(p, dims), p + ' ' + JSON.stringify(dims))));
}

describe('totals agree however the sentence is grouped', () => {
  const additive = Object.values(MEASURES).flatMap((m) => m.aggs.filter((a) => a === 'sum' || a === 'count').map((agg) => [m.id, agg] as [string, Agg]));

  it.each(additive)('%s, %s', (measure, agg) => {
    const { groups, splits } = SOURCES[MEASURES[measure].src];
    forEachScope((f, note) => {
      const total = ask({ measure, agg, group: 'none' }, f).single;
      groups.filter((g) => g !== 'none').forEach((group) =>
        splits.filter((s) => s !== group).forEach((split) => {
          const d = ask({ measure, agg, group, split }, f);
          const label = `${note} ${group}/${split}`;
          expect(add(d.series.flatMap((s) => s.values)), label).toBe(total);
          expect(d.single, label).toBe(total);
        }),
      );
    });
  });

  it('shows a line the same number in a table and as a filter', () => {
    Object.values(MEASURES).filter((m) => SOURCES[m.src].dims.includes('lini')).forEach((m) =>
      m.aggs.forEach((agg) => {
        const table = ask({ measure: m.id, agg, group: 'lini' }, board('d30'));
        DIMS.lini.values.forEach((lini, i) => {
          const alone = ask({ measure: m.id, agg, group: 'none' }, board('d30', [{ dim: 'lini', values: [lini] }]));
          expect(table.series[0].values[i], `${m.id} ${agg} ${lini}`).toBe(alone.single);
        });
      }),
    );
  });
});

describe('lowest, average and highest', () => {
  it('stay in order for every measure, grouping and scope', () => {
    Object.values(MEASURES).forEach((m) =>
      SOURCES[m.src].groups.forEach((group) =>
        forEachScope((f, note) => {
          const [lo, mid, hi] = (['min', 'avg', 'max'] as Agg[]).map((agg) => {
            const d = ask({ measure: m.id, agg, group }, f);
            return [d.single!, ...d.series.flatMap((s) => s.values)];
          });
          mid.forEach((v, i) => {
            expect(lo[i], `${m.id} ${group} ${note}`).toBeLessThanOrEqual(v);
            expect(v, `${m.id} ${group} ${note}`).toBeLessThanOrEqual(hi[i]);
          });
        }),
      ),
    );
  });
});

describe('a period covers exactly the days it names', () => {
  const days = (p: DashPeriod, asOf = AS_OF) => ask({ measure: 'output', group: 'day' }, board(p), asOf).categories!;
  const months = (p: DashPeriod, asOf = AS_OF) => ask({ measure: 'output', group: 'month' }, board(p), asOf).categories!;

  it('lists every day up to today', () => {
    expect(days('d7')).toEqual(['24 Sep', '25 Sep', '26 Sep', '27 Sep', '28 Sep', '29 Sep', '30 Sep']);
    expect(days('d30')).toHaveLength(30);
    expect(days('q')).toHaveLength(92);
    expect(days('q')[0]).toBe('1 Jul');
    expect(days('y')).toHaveLength(273);
    expect(days('y')[0]).toBe('1 Jan');
    expect(days('y').at(-1)).toBe('30 Sep');
  });

  it('lists only the months the period touches', () => {
    expect(months('d7')).toEqual(['Sep']);
    expect(months('d7', new Date(2026, 9, 3))).toEqual(['Sep', 'Okt']);
    expect(months('q')).toEqual(['Jul', 'Agu', 'Sep']);
    expect(months('y')).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep']);
  });

  it('handles the first day of the year, a leap day and a window across new year', () => {
    const newYear = new Date(2027, 0, 1, 0, 5);
    expect(days('y', newYear)).toEqual(['1 Jan']);
    expect(days('q', newYear)).toEqual(['1 Jan']);
    expect(days('d7', newYear)[0]).toBe('26 Des');
    expect(months('d7', newYear)).toEqual(['Des', 'Jan']);
    expect(days('y', new Date(2028, 11, 31))).toHaveLength(366);
  });

  it('keeps a day unchanged when the period around it changes or time moves on', () => {
    const last = (p: DashPeriod) => ask({ measure: 'reject', group: 'day' }, board(p)).series[0].values.at(-1);
    expect(last('d30')).toBe(last('d7'));
    expect(last('y')).toBe(last('d7'));
    const nextDay = ask({ measure: 'reject', group: 'day' }, board('d7'), new Date(2026, 9, 1, 23, 59));
    expect(nextDay.series[0].values.at(-2)).toBe(last('d7'));
  });
});

describe('trend against the previous period', () => {
  it('compares with the window of the same length right before', () => {
    const now = ask({ measure: 'output' }, board('d7'));
    const before = ask({ measure: 'output' }, board('d7'), new Date(2026, 8, 23));
    expect(now.delta).toBe(Math.round((now.single! / before.single! - 1) * 1000) / 10);
  });

  it('is in points for percentages', () => {
    const now = ask({ measure: 'oee', agg: 'avg' }, board('d7'));
    const before = ask({ measure: 'oee', agg: 'avg' }, board('d7'), new Date(2026, 8, 23));
    expect(now.delta).toBe(Math.round((now.single! - before.single!) * 10) / 10);
  });

  it('draws the sparkline from the last days of the period', () => {
    const perDay = ask({ measure: 'output', group: 'day' }, board('d30')).series[0].values;
    expect(ask({ measure: 'output' }, board('d30')).spark).toEqual(perDay.slice(-12));
    expect(ask({ measure: 'output', group: 'lini' }, board('d7')).spark).toEqual(perDay.slice(-7));
  });
});

describe('box plot numbers', () => {
  it('come from the records: ends match lowest and highest, in every grouping', () => {
    Object.values(MEASURES).forEach((m) =>
      SOURCES[m.src].groups.forEach((group) => {
        const f = board('d30', [{ dim: 'lini', values: ['Lini 1', 'Lini 3'] }]);
        const values = (agg: Agg) => { const d = ask({ measure: m.id, agg, group }, f); return d.categories ? d.series[0].values : [d.single!]; };
        const { spread } = ask({ measure: m.id, group }, f);
        expect(spread.map((b) => b[0])).toEqual(values('min'));
        expect(spread.map((b) => b[4])).toEqual(values('max'));
        spread.forEach((b) => expect([...b].sort((x, y) => x - y)).toEqual(b));
      }),
    );
  });

  it('cover all splits and do not depend on how the sentence counts', () => {
    const plain = ask({ measure: 'output', group: 'lini' }, board('d30')).spread;
    expect(ask({ measure: 'output', group: 'lini', split: 'shift' }, board('d30')).spread).toEqual(plain);
    expect(ask({ measure: 'output', agg: 'count', group: 'lini' }, board('d30')).spread).toEqual(plain);
  });
});

describe('sample numbers stay believable', () => {
  it('keeps the demo KPIs near their usual size', () => {
    const between = (q: Partial<Query>, lo: number, hi: number) => {
      const v = ask(q, board('d30')).single!;
      expect(v, JSON.stringify(q)).toBeGreaterThan(lo);
      expect(v, JSON.stringify(q)).toBeLessThan(hi);
    };
    between({ measure: 'output' }, 230_000, 310_000);
    between({ measure: 'reject' }, 5_000, 7_600);
    between({ measure: 'defect' }, 15_000, 21_000);
    between({ measure: 'pallet' }, 16_000, 22_000);
    between({ measure: 'oee', agg: 'avg' }, 72, 80);
    between({ measure: 'reject_rate', agg: 'avg' }, 2, 2.8);
    between({ measure: 'lead', agg: 'avg' }, 15, 21);
  });

  it('makes lines differ from each other', () => {
    expect(new Set(ask({ measure: 'oee', agg: 'avg', group: 'lini' }, board('d30')).series[0].values).size).toBeGreaterThan(2);
  });

  it('answers with nothing when the filters exclude every record', () => {
    const q = normQ({ measure: 'output', group: 'lini', filters: [{ dim: 'lini', values: ['Lini 1'] }] });
    const d = genData(q, board('d30', [{ dim: 'lini', values: ['Lini 5'] }]), { asOf: AS_OF });
    expect(d).toEqual({ categories: null, series: [], single: null, spark: [], delta: 0, spread: [] });
  });
});
