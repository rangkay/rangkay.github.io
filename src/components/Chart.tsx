import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { echarts } from '../charts/echarts';
import { chartFont, watchFont } from '../charts/font';
import { buildOption, type ChartKind } from '../charts/options';
import type { ResultData } from '../core/engine';
import type { Query } from '../core/types';
import { useDark } from '../store/selectors';
import { useStore } from '../store/store';

const reducedMotion = (): boolean => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

interface Props {
  kind: ChartKind;
  data: ResultData;
  q: Query;
  mini?: boolean;
  color?: string;
  highlight?: string | null;
  /** clicking a bar or slice reports its category name */
  onPick?: (name: string) => void;
  label?: string;
}

/**
 * One ECharts instance per visual. It is created only once the element is on screen or printed,
 * and resizes on the next animation frame when its box changes.
 */
export function Chart({ kind, data, q, mini, color, highlight, onPick, label }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const inst = useRef<echarts.ECharts | null>(null);
  const pick = useRef(onPick);
  const [visible, setVisible] = useState(false);
  const dark = useDark();
  const printing = useStore((s) => s.printing);
  const shown = visible || printing;
  const font = useSyncExternalStore(watchFont, chartFont, chartFont);
  const drawn = useRef({ font, printing });

  useEffect(() => {
    pick.current = onPick;
  }, [onPick]);

  // Defer creation until visible.
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setVisible(true);
        io.disconnect();
      }
    }, { rootMargin: '200px' });
    io.observe(node);
    return () => io.disconnect();
  }, []);

  // Create / dispose the instance, and keep it sized to its box.
  useEffect(() => {
    const node = el.current;
    if (!shown || !node) return;
    const chart = echarts.init(node, null, { renderer: 'canvas' });
    inst.current = chart;
    chart.on('click', (p) => {
      const name = typeof p.name === 'string' ? p.name : '';
      if (name && name !== 'Total') pick.current?.(name);
    });
    let raf = 0;
    const ro = new ResizeObserver(() => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        chart.resize();
      });
    });
    ro.observe(node);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
      chart.dispose();
      inst.current = null;
    };
  }, [shown]);

  // Apply the option whenever the inputs change.
  useEffect(() => {
    const chart = inst.current;
    if (!chart) return;
    // The web font arriving only swaps the letters; replaying the entry animation would look like new data.
    // Print needs the finished chart at once, and coming back from it shows nothing new either.
    const swap = drawn.current.font !== font || drawn.current.printing !== printing;
    // Printing can change the width of the page; the ResizeObserver would come too late for the paper.
    if (drawn.current.printing !== printing) chart.resize();
    drawn.current = { font, printing };
    chart.setOption(buildOption(kind, data, q, { dark, mini, color, highlight, font, animate: !mini && !swap && !reducedMotion() }), { notMerge: true });
  }, [shown, kind, data, q, dark, printing, mini, color, highlight, font]);

  return <div ref={el} className="chart" role="img" aria-label={label} />;
}
