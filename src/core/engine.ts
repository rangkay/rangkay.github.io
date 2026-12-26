/**
 * Sample-data query engine. It answers the same request/response contract as
 * POST /v1/query, so moving to live data swaps the transport, not the UI.
 * Every answer is counted from the same sample records (see facts.ts), so cards about
 * the same thing agree however they are grouped, filtered or dated.
 */
import { cellsOf, dayParts, factReader, periodWindow, type Cell, type DayNo } from './facts';
import { effPeriod, effState } from './filters';
import { BULAN, DIMS, GROUPS, MEASURES, SOURCES } from './semantic';
import type { Agg, DashboardFilters, Query, Rule, RuleTone } from './types';

export interface Series {
  name: string;
  values: number[];
}

/** Lowest, lower quartile, median, upper quartile, highest. */
export type FiveNumbers = [number, number, number, number, number];

export interface ResultData {
  categories: string[] | null;
  series: Series[];
  /** the whole period as one number, counted the way the sentence asks */
  single: number | null;
  /** last days of the period, one value per day, for KPI sparklines */
  spark: number[];
  /** change against the same number of days right before, % (or points for percentages) */
  delta: number;
  /** how single records are spread, per category (one entry when there are none), for box plots */
  spread: FiveNumbers[];
}

export type QueryStatus = 'ok' | 'empty' | 'error';

export interface CardResult extends ResultData {
  id: string;
  status: QueryStatus;
  error?: { code: string; message: string };
  cacheLayer: 'sample';
  asOf: string;
  effectiveFilters: Record<string, string[]>;
  ignoredFilters: string[];
}

export interface QueryRequest {
  dashboardFilters: DashboardFilters;
  cards: { id: string; query: Query }[];
}

export interface EngineContext {
  /** the moment data is "as of"; defaults to now */
  asOf?: Date;
}

export const RULE_COLORS: Record<RuleTone, string> = { danger: '#EF4444', warn: '#F59E0B', success: '#10B981' };

/** The same tones for text, [light, dark]. Same values as the --*-ink tokens; canvas text cannot read CSS. */
export const RULE_INKS: Record<RuleTone, [string, string]> = {
  danger: ['#B91C1C', '#F87171'], warn: ['#92400E', '#FCD34D'], success: ['#047857', '#34D399'],
};

const EMPTY: ResultData = { categories: null, series: [], single: null, spark: [], delta: 0, spread: [] };

/** Running summary of a set of records; every way of counting is read from the same one. */
interface Tally {
  sum: number;
  count: number;
  min: number;
  max: number;
}

const newTally = (): Tally => ({ sum: 0, count: 0, min: Infinity, max: -Infinity });

function addTo(t: Tally, v: number): void {
  t.sum += v;
  t.count++;
  if (v < t.min) t.min = v;
  if (v > t.max) t.max = v;
}

function readTally(t: Tally, agg: Agg, decimals: boolean): number {
  if (!t.count) return 0;
  const v = agg === 'avg' ? t.sum / t.count : t[agg];
  return decimals ? Math.round(v * 10) / 10 : Math.round(v);
}

/** Change from one period to the next: points for percentages, % for everything else. */
function change(now: number, before: number, points: boolean): number {
  if (points) return Math.round((now - before) * 10) / 10;
  return before ? Math.round((now / before - 1) * 1000) / 10 : 0;
}

function fiveNumbers(values: number[]): FiveNumbers {
  const v = Float64Array.from(values).sort();
  const at = (share: number) => {
    const pos = (v.length - 1) * share;
    const lo = Math.floor(pos);
    const mid = v[lo] + (v[Math.ceil(pos)] - v[lo]) * (pos - lo);
    return Math.round(mid * 10) / 10;
  };
  return [at(0), at(0.25), at(0.5), at(0.75), at(1)];
}

const SPARK_DAYS = 12;

function timeLabel(day: DayNo, group: string): string {
  const { date, month } = dayParts(day);
  return group === 'month' ? BULAN[month] : date + ' ' + BULAN[month];
}

/** Count the sample records for one query. Returns an empty result when nothing can match. */
export function genData(q: Query, filters: DashboardFilters, ctx: EngineContext = {}): ResultData {
  const m = MEASURES[q.measure];
  const g = GROUPS[q.group];
  if (!m || !g) return EMPTY;
  const st = effState(q, filters);
  if (st.empty) return EMPTY;

  const { from, to } = periodWindow(effPeriod(q, filters), ctx.asOf ?? new Date());
  const length = to - from + 1;
  const points = !!m.pct && q.agg !== 'count';
  const decimals = !!(m.pct || m.dec) && q.agg !== 'count';
  const read = (t: Tally) => readTally(t, q.agg, decimals);

  const { dims } = SOURCES[m.src];
  const valuesOf = (dim: string) => st.eff[dim] ?? DIMS[dim].values;
  const nameIn = (cell: Cell, dim: string) => DIMS[dim].values[cell[dims.indexOf(dim)]];
  const cells = cellsOf(m.src).filter((cell) => dims.every((dim) => valuesOf(dim).includes(nameIn(cell, dim))));

  const splits = q.split === 'none' ? null : valuesOf(q.split);
  const categories = g.kind === 'cat' ? [...valuesOf(q.group)] : [];
  const rows = (splits ?? [m.label]).map((name) => ({ name, tallies: categories.map(newTally) }));
  const records: number[][] = g.kind === 'none' ? [[]] : categories.map(() => []);
  const places = cells.map((cell) => ({
    cell,
    row: splits ? splits.indexOf(nameIn(cell, q.split)) : 0,
    col: g.kind === 'cat' ? categories.indexOf(nameIn(cell, q.group)) : 0,
  }));

  const facts = factReader(m.id);
  const total = newTally();
  const spark: number[] = [];
  for (let day = from; day <= to; day++) {
    if (g.kind === 'time') {
      const label = timeLabel(day, q.group);
      if (categories.at(-1) !== label) {
        categories.push(label);
        rows.forEach((r) => r.tallies.push(newTally()));
        records.push([]);
      }
    }
    const today = newTally();
    places.forEach(({ cell, row, col }) => {
      const at = g.kind === 'time' ? categories.length - 1 : col;
      const tally = g.kind === 'none' ? null : rows[row].tallies[at];
      facts(day, cell).forEach((v) => {
        addTo(total, v);
        addTo(today, v);
        if (tally) addTo(tally, v);
        records[at].push(v);
      });
    });
    if (day > to - SPARK_DAYS) spark.push(read(today));
  }

  const before = newTally();
  for (let day = from - length; day < from; day++) cells.forEach((cell) => facts(day, cell).forEach((v) => addTo(before, v)));

  const single = read(total);
  return {
    categories: g.kind === 'none' ? null : categories,
    series: g.kind === 'none' ? [] : rows.map((r) => ({ name: r.name, values: r.tallies.map(read) })),
    single,
    spark,
    delta: change(single, read(before), points),
    spread: records.map(fiveNumbers),
  };
}

/** POST /v1/query, answered locally from sample data. */
export function runQuery(req: QueryRequest, ctx: EngineContext = {}): CardResult[] {
  const asOf = (ctx.asOf ?? new Date()).toISOString();
  return req.cards.map(({ id, query }) => {
    const st = effState(query, req.dashboardFilters);
    const common = { id, cacheLayer: 'sample' as const, asOf, effectiveFilters: st.eff, ignoredFilters: st.ignored };
    if (!MEASURES[query.measure]) {
      return {
        ...common, ...EMPTY, status: 'error' as const,
        error: { code: 'unknown_measure', message: 'Ukuran ini sudah dihapus dari sumber data. Ganti ukurannya lewat Ubah visual.' },
      };
    }
    if (st.empty) return { ...common, ...EMPTY, status: 'empty' as const };
    return { ...common, ...genData(query, req.dashboardFilters, ctx), status: 'ok' as const };
  });
}

function ruleHit(v: number | null, rule: Rule | null): rule is Rule {
  if (!rule || v == null) return false;
  return (rule.op === 'lt' && v < rule.value) || (rule.op === 'gt' && v > rule.value);
}

/** Colour for marks: bars, arcs, spark lines. */
export function ruleColor(v: number | null, rule: Rule | null): string | null {
  return ruleHit(v, rule) ? RULE_COLORS[rule.tone] || RULE_COLORS.danger : null;
}

/** Colour for numbers written as text. */
export function ruleInk(v: number | null, rule: Rule | null, dark: boolean): string | null {
  return ruleHit(v, rule) ? (RULE_INKS[rule.tone] || RULE_INKS.danger)[dark ? 1 : 0] : null;
}

/** A sensible starting rule: target for percentages, otherwise 10% worse than today. */
export function ruleDefault(q: Query, filters: DashboardFilters, ctx: EngineContext = {}): Rule {
  const m = MEASURES[q.measure];
  const pct = !!m?.pct && q.agg !== 'count';
  const d = genData(q, filters, ctx);
  const value = m?.target && pct ? m.target : Math.round((d.single || 0) * (m?.good === 'up' ? 0.9 : 1.1) * 10) / 10;
  return { op: m?.good === 'up' ? 'lt' : 'gt', value, tone: 'danger' };
}
