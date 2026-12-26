/**
 * The sample records every card counts from: source × day × dimension values.
 * A record depends only on its measure, day and cell, never on the sentence asking
 * for it. That is what makes two cards about the same thing agree.
 */
import { hash } from './format';
import { DIMS, MEASURES, PERIOD_DAYS, SOURCES } from './semantic';
import type { DashPeriod } from './types';

const DAY_MS = 86400000;

/** Calendar day as a whole number, free of clock time and daylight saving. */
export type DayNo = number;

export function dayNo(d: Date): DayNo {
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS;
}

export function dayParts(n: DayNo): { date: number; month: number } {
  const d = new Date(n * DAY_MS);
  return { date: d.getUTCDate(), month: d.getUTCMonth() };
}

/** First and last day of a period, both included. The last day is always today. */
export function periodWindow(per: DashPeriod, today: Date): { from: DayNo; to: DayNo } {
  const to = dayNo(today);
  const rolling = PERIOD_DAYS[per];
  if (rolling !== null) return { from: to - rolling + 1, to };
  const firstMonth = per === 'q' ? Math.floor(today.getMonth() / 3) * 3 : 0;
  return { from: dayNo(new Date(today.getFullYear(), firstMonth, 1)), to };
}

/** One value index per dimension of the source, in the order of `SOURCES[src].dims`. */
export type Cell = number[];

export function cellsOf(src: string): Cell[] {
  return SOURCES[src].dims.reduce<Cell[]>(
    (cells, dim) => cells.flatMap((c) => DIMS[dim].values.map((_, i) => [...c, i])),
    [[]],
  );
}

/** How far values stray from the measure's base: `lean` per dimension value, `wobble` per record. */
const SPREAD: Record<string, { lean: number; wobble: number }> = {
  output: { lean: 0.12, wobble: 0.25 },
  reject: { lean: 0.2, wobble: 0.45 },
  oee: { lean: 0.05, wobble: 0.08 },
  reject_rate: { lean: 0.2, wobble: 0.35 },
  defect: { lean: 0.3, wobble: 0.4 },
  pallet: { lean: 0.2, wobble: 0.15 },
  lead: { lean: 0.15, wobble: 0.25 },
};
const DEFAULT_SPREAD = { lean: 0.15, wobble: 0.25 };
const PCT_CEILING = 99.5;
/** Length in days of the slow rise and fall that gives trends a direction. */
const WAVE_DAYS = 80;

/** Deterministic number in [0,1) for a list of whole numbers. */
function noise(...parts: number[]): number {
  let h = 2166136261;
  for (const p of parts) {
    h = Math.imul(h ^ p, 16777619);
    h ^= h >>> 15;
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Same as `noise`, spread over [-1,1). */
const swing = (...parts: number[]) => noise(...parts) * 2 - 1;

/** Machines and inspections log one to three records per cell a day; the warehouse logs one. */
function recordsPerDay(src: string, srcSeed: number, day: DayNo, cellNo: number): number {
  return src === 'WMS Gudang' ? 1 : 1 + Math.floor(noise(srcSeed, day, cellNo) * 3);
}

/** Returns a reader that lists the values recorded for a measure on one day in one cell. */
export function factReader(measureId: string): (day: DayNo, cell: Cell) => number[] {
  const m = MEASURES[measureId];
  const { lean, wobble } = SPREAD[measureId] ?? DEFAULT_SPREAD;
  const seed = hash(measureId);
  const srcSeed = hash(m.src);
  const phase = noise(seed) * 2 * Math.PI;

  return (day, cell) => {
    const cellNo = cell.reduce((n, v) => n * 16 + v + 1, 0);
    const leaning = cell.reduce((sum, v, dim) => sum + swing(seed, dim, v) * lean, 0);
    const wave = Math.sin((day / WAVE_DAYS) * 2 * Math.PI + phase) * lean * 0.5;
    const out: number[] = [];
    for (let k = recordsPerDay(m.src, srcSeed, day, cellNo); k > 0; k--) {
      const v = m.base * (1 + leaning + wave + swing(seed, day, cellNo, k) * wobble);
      if (m.pct || m.dec) out.push(Math.round(Math.min(v, m.pct ? PCT_CEILING : v) * 10) / 10);
      else out.push(Math.max(1, Math.round(v)));
    }
    return out;
  };
}
