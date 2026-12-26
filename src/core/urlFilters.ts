/**
 * Reader filter choices live in the URL, so a shared link carries the same view.
 * A URL can only choose values for filters the dashboard already has, and only
 * values the semantic model knows: it can never add a filter or widen access.
 */
import { DIMS, hasKey, PERIOD_DAYS } from './semantic';
import type { DashboardFilters } from './types';

export const PERIOD_PARAM = 'periode';

export function hasFilterParams(params: URLSearchParams, filters: DashboardFilters): boolean {
  return params.has(PERIOD_PARAM) || filters.dims.some((f) => params.has(f.dim));
}

export function applyUrlFilters(filters: DashboardFilters, params: URLSearchParams): DashboardFilters {
  const p = params.get(PERIOD_PARAM);
  return {
    period: hasKey(PERIOD_DAYS, p) ? p : filters.period,
    dims: filters.dims.map((f) => {
      if (!params.has(f.dim)) return { dim: f.dim, values: [...f.values] };
      const asked = params.getAll(f.dim);
      const vals = DIMS[f.dim].values.filter((v) => asked.includes(v));
      return { dim: f.dim, values: vals.length === DIMS[f.dim].values.length ? [] : vals };
    }),
  };
}

const sameValues = (a: string[], b: string[]) => a.length === b.length && a.every((v) => b.includes(v));

export function sameFilters(a: DashboardFilters, b: DashboardFilters): boolean {
  return a.period === b.period && a.dims.length === b.dims.length
    && a.dims.every((f, i) => f.dim === b.dims[i].dim && sameValues(f.values, b.dims[i].values));
}

/**
 * New dashboard defaults after an editor changed `shown` into `next`. Only the part that was
 * changed is taken over: choices that came along with a shared link stay in the link.
 */
export function mergeFilterChange(defaults: DashboardFilters, shown: DashboardFilters, next: DashboardFilters): DashboardFilters {
  const valuesOf = (f: DashboardFilters, dim: string) => f.dims.find((x) => x.dim === dim)?.values;
  return {
    period: next.period !== shown.period ? next.period : defaults.period,
    dims: defaults.dims.map((d) => {
      const was = valuesOf(shown, d.dim) ?? d.values;
      const now = valuesOf(next, d.dim) ?? was;
      return { dim: d.dim, values: [...(sameValues(was, now) ? d.values : now)] };
    }),
  };
}

/** Params that describe `filters` relative to the dashboard defaults (only differences are written). */
export function filtersToParams(filters: DashboardFilters, defaults: DashboardFilters): URLSearchParams {
  const out = new URLSearchParams();
  if (filters.period !== defaults.period) out.set(PERIOD_PARAM, filters.period);
  filters.dims.forEach((f) => {
    const d = defaults.dims.find((x) => x.dim === f.dim);
    if (d && sameValues(d.values, f.values)) return;
    if (!f.values.length) out.append(f.dim, '*');
    else f.values.forEach((v) => out.append(f.dim, v));
  });
  return out;
}
