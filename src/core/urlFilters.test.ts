import { describe, expect, it } from 'vitest';
import { applyUrlFilters, filtersToParams, hasFilterParams, mergeFilterChange } from './urlFilters';
import type { DashboardFilters } from './types';

const DEF: DashboardFilters = { period: 'd30', dims: [{ dim: 'lini', values: [] }, { dim: 'shift', values: ['Shift 1'] }] };

describe('reader filters in the URL', () => {
  it('round-trips a reader choice', () => {
    const chosen: DashboardFilters = { period: 'd7', dims: [{ dim: 'lini', values: ['Lini 2', 'Lini 3'] }, { dim: 'shift', values: [] }] };
    const params = filtersToParams(chosen, DEF);
    expect(params.toString()).toBe('periode=d7&lini=Lini+2&lini=Lini+3&shift=*');
    expect(applyUrlFilters(DEF, params)).toEqual(chosen);
  });

  it('writes nothing when the view equals the defaults', () => {
    expect(filtersToParams(DEF, DEF).toString()).toBe('');
    expect(hasFilterParams(new URLSearchParams(''), DEF)).toBe(false);
  });

  it.each([
    ['a period', { period: 'y' as const }, 'y', ['Shift 1']],
    ['another dimension', { shift: ['Shift 3'] }, 'd30', ['Shift 3']],
  ])('changing %s keeps the rest of a shared link out of the defaults', (_, change, period, shift) => {
    const shown = applyUrlFilters(DEF, new URLSearchParams('lini=Lini+2'));
    const next: DashboardFilters = {
      period: 'period' in change ? change.period : shown.period,
      dims: shown.dims.map((d) => (d.dim === 'shift' && 'shift' in change ? { dim: 'shift', values: change.shift } : d)),
    };
    const merged = mergeFilterChange(DEF, shown, next);
    expect(merged).toEqual({ period, dims: [{ dim: 'lini', values: [] }, { dim: 'shift', values: shift }] });
    const params = filtersToParams(next, merged);
    expect(params.toString()).toBe('lini=Lini+2');
    expect(applyUrlFilters(merged, params)).toEqual(next);
  });

  it('cannot add a filter the dashboard does not have', () => {
    const r = applyUrlFilters(DEF, new URLSearchParams('gudang=GD-A'));
    expect(r.dims.map((d) => d.dim)).toEqual(['lini', 'shift']);
  });

  it('drops unknown values and periods', () => {
    const r = applyUrlFilters(DEF, new URLSearchParams('periode=z&lini=Lini+9&lini=Lini+1'));
    expect(r.period).toBe('d30');
    expect(r.dims[0].values).toEqual(['Lini 1']);
  });

  it.each(['toString', 'constructor', '__proto__'])('does not take the built-in name %s for a period', (name) => {
    expect(applyUrlFilters(DEF, new URLSearchParams({ periode: name })).period).toBe('d30');
  });
});
