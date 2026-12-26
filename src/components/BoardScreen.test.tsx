// @vitest-environment jsdom
/** What the board screen writes back when it is used on different screen sizes. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkBoard, mkCard } from '../core/board';
import { __reset, currentBoard, openBoard, setMode } from '../store/store';
import { useCurrentBoard } from '../store/selectors';
import { BoardScreen } from './BoardScreen';

// jsdom has no canvas; the drawing itself is not what these tests are about.
vi.mock('./Chart', () => ({ Chart: () => null }));

function Host() {
  const b = useCurrentBoard();
  return b && <BoardScreen board={b} />;
}

function show(viewport: number, gridWidth: number, url = '/') {
  window.innerWidth = viewport;
  vi.stubGlobal('ResizeObserver', class {
    cb: ResizeObserverCallback;
    constructor(cb: ResizeObserverCallback) { this.cb = cb; }
    observe() { this.cb([{ contentRect: { width: gridWidth } } as ResizeObserverEntry], this as unknown as ResizeObserver); }
    disconnect() {}
  });
  const b = mkBoard('Uji', 'blank');
  b.cards = [mkCard({ measure: 'output', group: 'none' }, 'kpi', 3, 200, b.page)];
  __reset({ boards: [b] });
  openBoard(b.id);
  setMode('edit');
  render(<MemoryRouter initialEntries={[url]}><Host /></MemoryRouter>);
}

const card = () => currentBoard()!.cards[0];
const article = () => screen.getByRole('article');

function drag(handle: string, dx: number, dy: number) {
  fireEvent.pointerDown(article().querySelector(handle)!, { clientX: 100, clientY: 100 });
  fireEvent(window, new MouseEvent('pointermove', { clientX: 100 + dx, clientY: 100 + dy }));
  fireEvent(window, new MouseEvent('pointerup', { clientX: 100 + dx, clientY: 100 + dy }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('an editor who opened a filtered link', () => {
  const choosePeriod = (v: string) => fireEvent.change(screen.getByLabelText('Periode'), { target: { value: v } });

  it('saves only the filter that was changed as the default', () => {
    show(1280, 1000, '/?lini=Lini+2');
    choosePeriod('d7');
    expect(currentBoard()!.filters).toEqual({ period: 'd7', dims: [{ dim: 'lini', values: [] }] });
    expect(screen.getByText(/disaring ke Lini 2/)).toBeTruthy();
  });

  it('replaces the choice from the link when that same filter is changed', () => {
    show(1280, 1000, '/?periode=q');
    choosePeriod('d7');
    expect(currentBoard()!.filters.period).toBe('d7');
    expect(screen.getByText(/^7 hari terakhir, dari/i)).toBeTruthy();
  });
});

describe('resizing on a phone', () => {
  beforeEach(() => show(390, 360));

  it('changes the height and leaves the designed width alone', () => {
    drag('.handle.hh', 0, 60);
    expect(card()).toMatchObject({ span: 3, h: 260 });
  });

  it('ignores a width change, because every visual fills the row there', () => {
    drag('.handle.hxy', -120, 40);
    expect(card()).toMatchObject({ span: 3, h: 240 });
  });

  it('does the same from the keyboard', () => {
    fireEvent.keyDown(article(), { key: 'ArrowDown', altKey: true, shiftKey: true });
    fireEvent.keyDown(article(), { key: 'ArrowLeft', altKey: true, shiftKey: true });
    expect(card()).toMatchObject({ span: 3, h: 220 });
  });
});

describe('resizing on a narrow grid that shows visuals wider than designed', () => {
  // 180 px needs 4 of 12 columns at this width, so a 3 column visual is shown 4 wide.
  beforeEach(() => show(800, 700));

  it('keeps the designed width when only the height changes', () => {
    drag('.handle.hh', 0, 30);
    expect(card()).toMatchObject({ span: 3, h: 230 });
  });

  it('saves the width the user dragged to', () => {
    drag('.handle.hw', 120, 0);
    expect(card()).toMatchObject({ span: 6, h: 200 });
  });
});
