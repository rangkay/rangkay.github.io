import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FALLBACK_FONT, FONT, buildOption } from './options';
import { normQ } from '../core/query';

type Font = typeof import('./font');
const settle = () => new Promise((r) => setTimeout(r, 0));
const withFonts = async (load?: (f: string) => Promise<unknown[]>): Promise<Font> => {
  vi.stubGlobal('document', { fonts: load && { load } });
  return import('./font');
};

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe('chart font', () => {
  it('uses the fallback until every weight has loaded, then tells the charts once', async () => {
    const done: (() => void)[] = [];
    const load = vi.fn(() => new Promise<unknown[]>((r) => done.push(() => r([{}]))));
    const { chartFont, watchFont } = await withFonts(load);
    const a = vi.fn(); const b = vi.fn(); const gone = vi.fn();
    watchFont(a); watchFont(b); watchFont(gone)();
    expect(load).toHaveBeenCalledTimes(4);
    done.slice(0, 3).forEach((f) => f());
    await settle();
    expect(chartFont()).toBe(FALLBACK_FONT);
    expect(a).not.toHaveBeenCalled();
    done[3]();
    await settle();
    expect(chartFont()).toBe(FONT);
    expect([a, b, gone].map((f) => f.mock.calls.length)).toEqual([1, 1, 0]);
  });

  it.each([
    ['the file is blocked', () => Promise.reject(new Error('network'))],
    ['the stylesheet never arrived', () => Promise.resolve([])],
    ['the browser has no font API', undefined],
  ])('keeps the fallback when %s', async (_, load) => {
    const { chartFont, watchFont } = await withFonts(load);
    const cb = vi.fn();
    watchFont(cb);
    await settle();
    expect(chartFont()).toBe(FALLBACK_FONT);
    expect(cb).not.toHaveBeenCalled();
  });

  it('every font named in a chart option is the one asked for', () => {
    const d = { categories: null, series: [], single: 3, spark: [], delta: 0, spread: [] };
    (['gauge', 'bignum', 'bar', 'pie', 'heat', 'radar'] as const).forEach((type) => {
      const text = JSON.stringify(buildOption(type, d, normQ({ measure: 'output' }), { dark: false, font: FALLBACK_FONT }));
      expect(text, type).toContain('Segoe UI');
      expect(text, type).not.toContain('Jakarta');
    });
  });
});
