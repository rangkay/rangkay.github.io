// @vitest-environment jsdom
/** Leaving a board by the browser's Back button, across the router, the toast and the store. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App';
import { mkBoard } from './core/board';
import { __reset, currentBoard, deleteCard, openComposer, setMode, setQ, useStore } from './store/store';

vi.mock('./components/Chart', () => ({ Chart: () => null }));

const b = mkBoard('Uji', 'oee');
async function goTo(hash: string) {
  await act(async () => {
    window.location.hash = hash;
    await new Promise((r) => setTimeout(r, 50));
  });
}

async function openInEditMode() {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  window.scrollTo = () => {};
  __reset({ boards: [b] });
  render(<App />);
  await goTo('#/d/' + b.id);
  act(() => setMode('edit'));
}

const takeBack = () => act(async () => {
  fireEvent.click(document.querySelector('.toast button')!);
  await new Promise((r) => setTimeout(r, 50));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('"Urungkan" on the home page returns to the board with the composer as it was', async () => {
  await openInEditMode();
  act(() => {
    openComposer(null);
    setQ('measure', 'lead');
  });
  await goTo('#/');
  expect(screen.queryByRole('dialog')).toBeNull();
  await takeBack();
  expect(window.location.hash).toBe('#/d/' + b.id);
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(useStore.getState().composer!.q.measure).toBe('lead');
});

it('"Urungkan" on the home page puts a deleted visual back without leaving that page', async () => {
  await openInEditMode();
  act(() => deleteCard(currentBoard()!.cards[0].id));
  await goTo('#/');
  await takeBack();
  expect(window.location.hash).toBe('#/');
  expect(useStore.getState().boards[0].cards.map((c) => c.id)).toEqual(b.cards.map((c) => c.id));
});
