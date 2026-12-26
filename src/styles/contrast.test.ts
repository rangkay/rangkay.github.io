/** Text contrast of the palette (WCAG AA, 4.5:1), read from the real tokens. */
import { describe, expect, it } from 'vitest';
import { buildOption, palette } from '../charts/options';
import { TAG_COLORS } from '../core/board';
import { RULE_INKS } from '../core/engine';
import { normQ } from '../core/query';
import favicon from '../../public/favicon.svg?raw';
import indexHtml from '../../index.html?raw';
import css from './tokens.css?raw';

const [lightCss, darkCss] = css.split(':root[data-theme="dark"]');
const hex = (block: string, name: string): string | undefined => new RegExp('--' + name + ': (#[0-9A-F]{6});').exec(block)?.[1];
const token = (name: string, dark: boolean): string => {
  const v = (dark ? hex(darkCss, name) : undefined) ?? hex(lightCss, name);
  if (!v) throw new Error('missing token --' + name);
  return v;
};
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a: string, share: number, b: string) => '#' + rgb(a).map((v, i) => Math.round(v * share + rgb(b)[i] * (1 - share)).toString(16).padStart(2, '0')).join('');
const lum = (h: string) => {
  const [r, g, b] = rgb(h).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe.each([['light', false], ['dark', true]] as const)('%s theme', (_, dark) => {
  it.each(['muted', 'success-ink', 'warn-ink', 'danger-ink', 'accent-ink'])('--%s reads on the panel and the page', (name) => {
    expect(contrast(token(name, dark), token('panel', dark))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token(name, dark), token('bg', dark))).toBeGreaterThanOrEqual(4.5);
  });

  it('tag text reads on its own tint', () => {
    Object.values(TAG_COLORS).forEach((t) => {
      expect(contrast(mix(t, 0.5, token('ink', dark)), mix(t, 0.16, token('panel', dark))), t).toBeGreaterThanOrEqual(4.5);
    });
  });

  it('labels on series colours read, and a dimmed item uses the theme ink', () => {
    const p = palette(dark);
    p.series.forEach((c) => {
      expect(contrast(p.onSeries, c), c).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.ink, mix(c, 0.22, p.panel)), c).toBeGreaterThanOrEqual(4.5);
    });
    const d = { categories: ['A', 'B'], series: [{ name: 'x', values: [2, 1] }], single: 3, spark: [], delta: 0, spread: [] };
    (['treemap', 'funnel'] as const).forEach((type) => {
      const opt = buildOption(type, d, normQ({ measure: 'defect', group: 'defect' }), { dark, highlight: 'A' });
      const [s] = opt.series as { data: { label: { color: string }; itemStyle: { color: string; opacity?: number } }[] }[];
      expect(s.data.map((x) => x.label.color)).toEqual([p.onSeries, p.ink]);
      expect(s.data[1].itemStyle.color).toMatch(/^rgba\(.*,0\.22\)$/);
      // opacity would fade the label too
      expect(s.data.every((x) => x.itemStyle.opacity === undefined)).toBe(true);
    });
  });

  it('canvas colours equal the tokens', () => {
    expect(palette(dark).muted).toBe(token('muted', dark));
    (['success', 'warn', 'danger'] as const).forEach((t) => expect(RULE_INKS[t][dark ? 1 : 0]).toBe(token(t + '-ink', dark)));
  });
});

it('white text reads on both ends of the button gradient', () => {
  const stops = /--grad: ([^;]+);/.exec(css)?.[1].match(/#[0-9A-F]{6}/g) ?? [];
  expect(stops).toHaveLength(2);
  stops.forEach((c) => expect(contrast('#FFFFFF', c), c).toBeGreaterThanOrEqual(4.5));
  // the tab icon and the phone's browser bar follow the logo
  expect(favicon.match(/stop-color="(#[0-9A-F]{6})"/g)).toEqual(stops.map((c) => `stop-color="${c}"`));
  expect(indexHtml).toContain(`name="theme-color" content="${stops[0]}"`);
});
