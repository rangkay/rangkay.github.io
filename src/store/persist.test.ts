// @vitest-environment jsdom
/** Saving next to other tabs and other app versions: only what changed here may be written. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkBoard } from '../core/board';
import { QUERY_SCHEMA_VERSION } from '../core/query';
import type { Board } from '../core/types';
import { watchPage } from './lifecycle';
import { STORAGE_KEY, THEME_KEY } from './persist';
import {
  __reset, boot, commitComposer, currentBoard, deleteCard, openBoard, openComposer, openConnect, pickConnector, pickPage, renameBoard,
  resizeCard, setMode, setQ, syncFromStorage, toggleTheme, undo, useStore,
} from './store';

type Stored = { v: number; boards: Board[]; sources: { name: string }[]; [k: string]: unknown };
const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY)!) as Stored;
const write = (s: unknown) => localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
/** Another tab changes what is stored. */
const otherTab = (fn: (s: Stored) => void) => {
  const s = stored();
  fn(s);
  write(s);
};
const saved = () => vi.advanceTimersByTime(1000);
const board = () => currentBoard()!;
const toastMsg = () => useStore.getState().toast?.msg;

let a: Board;
let b: Board;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  a = mkBoard('A', 'oee');
  b = mkBoard('B', 'wms');
  write({ v: 2, boards: [a, b], sources: [{ name: 'MES', detail: '', sync: '', status: 'ok' }] });
  __reset();
  boot(false);
  openBoard(a.id);
  setMode('edit');
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('saving', () => {
  it('keeps what another tab saved in another board, and a board it added', () => {
    otherTab((s) => {
      s.boards[1].name = 'B dari tab lain';
      s.boards.push(mkBoard('Baru di tab lain', 'blank'));
    });
    renameBoard('A baru');
    saved();
    expect(stored().boards.map((x) => x.name)).toEqual(['A baru', 'B dari tab lain', 'Baru di tab lain']);
  });

  it('leaves a board from a newer client, and the envelope around it, byte for byte', () => {
    const newer = {
      ...b, tema: { warna: 'biru' }, filters: { ...b.filters, zona: 'WIB' },
      cards: [{ ...b.cards[0], catatan: 'x', q: { ...b.cards[0].q, schemaVersion: QUERY_SCHEMA_VERSION + 1, smooth: 3 } }],
    };
    write({ ...stored(), v: 9, milikVersiBaru: true, boards: [a, newer] });
    __reset();
    boot(false);
    openBoard(a.id);
    deleteCard(a.cards[0].id);
    saved();
    expect(stored().boards[0].cards).toHaveLength(a.cards.length - 1);
    expect(JSON.stringify(stored().boards[1])).toBe(JSON.stringify(newer));
    expect(stored()).toMatchObject({ v: 9, milikVersiBaru: true });
  });

  it('writes the sources only when they were changed here', () => {
    otherTab((s) => { s.sources = []; });
    renameBoard('A baru');
    saved();
    expect(stored().sources).toEqual([]);
    openConnect();
    pickConnector(0);
    saved();
    expect(stored().sources).toHaveLength(2);
  });

  it('writes everything again when the stored data is gone', () => {
    localStorage.clear();
    renameBoard('A baru');
    saved();
    expect(stored().boards.map((x) => x.name)).toEqual(['A baru', 'B']);
  });

  it('retries a change that did not fit in storage', () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    renameBoard('A baru');
    saved();
    expect(useStore.getState().saveState).toBe('session');
    full.mockRestore();
    openBoard(b.id);
    renameBoard('B baru');
    saved();
    expect(useStore.getState().saveState).toBe('saved');
    expect(stored().boards.map((x) => x.name)).toEqual(['A baru', 'B baru']);
  });

  it('does not duplicate a stored board that had no id', () => {
    write({ v: 2, boards: [{ ...a, id: undefined }, b] });
    __reset();
    boot(false);
    openBoard(useStore.getState().boards[0].id);
    renameBoard('A baru');
    saved();
    expect(stored().boards.map((x) => x.name)).toEqual(['A baru', 'B']);
  });

  it('stores the example dashboards on a first visit', () => {
    localStorage.clear();
    __reset();
    boot(false);
    expect(stored().boards.map((x) => x.id)).toEqual(useStore.getState().boards.map((x) => x.id));
    expect(stored().boards.length).toBeGreaterThan(0);
  });
});

describe('page events', () => {
  let visibility: DocumentVisibilityState;
  beforeAll(watchPage);
  beforeEach(() => {
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  });
  const show = (v: DocumentVisibilityState) => {
    visibility = v;
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const storageEvent = () => window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));

  it('a reload right after a change does not lose it', () => {
    renameBoard('A baru');
    window.dispatchEvent(new Event('pagehide'));
    expect(stored().boards[0].name).toBe('A baru');
  });

  it('hiding the tab saves too, and writes nothing when nothing changed', () => {
    const write = vi.spyOn(Storage.prototype, 'setItem');
    show('hidden');
    expect(write).not.toHaveBeenCalled();
    renameBoard('A baru');
    show('hidden');
    expect(stored().boards[0].name).toBe('A baru');
  });

  it('a hidden tab takes over the change when it is shown, so the message is seen', () => {
    show('hidden');
    otherTab((s) => { s.boards[0].name = 'Dari tab lain'; });
    storageEvent();
    expect(board().name).toBe('A');
    show('visible');
    expect(board().name).toBe('Dari tab lain');
    expect(toastMsg()).toBe('Dashboard ini diperbarui dari tab lain');
  });

  it('a visible tab takes it over at once', () => {
    otherTab((s) => { s.boards[0].name = 'Dari tab lain'; });
    storageEvent();
    expect(board().name).toBe('Dari tab lain');
  });

  it('printing is remembered only while it lasts, and leaves the theme choice alone', () => {
    useStore.setState({ dark: true });
    window.dispatchEvent(new Event('beforeprint'));
    expect(useStore.getState()).toMatchObject({ printing: true, dark: true });
    window.dispatchEvent(new Event('afterprint'));
    expect(useStore.getState()).toMatchObject({ printing: false, dark: true });
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
  });
});

describe('theme', () => {
  const bootWith = (systemDark: boolean) => {
    __reset();
    boot(systemDark);
    return useStore.getState().dark;
  };

  it('follows the system until the reader picks one', () => {
    expect(bootWith(true)).toBe(true);
    expect(bootWith(false)).toBe(false);
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
  });

  it('keeps the choice after a reload, against the system in both directions', () => {
    toggleTheme();
    expect(bootWith(false)).toBe(true);
    toggleTheme();
    expect(bootWith(true)).toBe(false);
  });

  it('ignores a value it does not know', () => {
    localStorage.setItem(THEME_KEY, 'ungu');
    expect(bootWith(true)).toBe(true);
    expect(bootWith(false)).toBe(false);
  });

  it('still switches when storage is blocked', () => {
    const blocked = () => { throw new Error('blocked'); };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    expect(bootWith(true)).toBe(true);
    toggleTheme();
    expect(useStore.getState().dark).toBe(false);
  });

  it('does not touch the saved dashboards', () => {
    const before = localStorage.getItem(STORAGE_KEY);
    toggleTheme();
    saved();
    expect(localStorage.getItem(STORAGE_KEY)).toBe(before);
  });
});

describe('a change saved by another tab', () => {
  it('appears here, ends the undo history of that board, and is announced', () => {
    deleteCard(a.cards[0].id);
    saved();
    otherTab((s) => { s.boards[0].name = 'Dari tab lain'; });
    syncFromStorage();
    expect(board().name).toBe('Dari tab lain');
    expect(toastMsg()).toBe('Dashboard ini diperbarui dari tab lain');
    undo();
    expect(board().name).toBe('Dari tab lain');
  });

  it('does not replace a change here that is not saved yet', () => {
    renameBoard('Dari sini');
    otherTab((s) => {
      s.boards[0].name = 'Dari tab lain';
      s.boards[1].name = 'B dari tab lain';
    });
    syncFromStorage();
    expect(useStore.getState().boards.map((x) => x.name)).toEqual(['Dari sini', 'B dari tab lain']);
    saved();
    expect(stored().boards.map((x) => x.name)).toEqual(['Dari sini', 'B dari tab lain']);
  });

  it('stays quiet when the other tab only opened another page', () => {
    otherTab((s) => { s.boards[0].pages.push({ id: 'p2', name: 'Dua' }); });
    syncFromStorage();
    resizeCard(a.cards[0].id, 7, 300);
    saved();
    useStore.setState({ toast: null });
    otherTab((s) => { s.boards[0].page = 'p2'; });
    syncFromStorage();
    expect(board().page).toBe('p1');
    expect(toastMsg()).toBeUndefined();
    expect(useStore.getState().undo).toHaveLength(1);
  });

  it('keeps the page this tab has open', () => {
    otherTab((s) => { s.boards[0].pages.push({ id: 'p2', name: 'Dua' }); });
    syncFromStorage();
    pickPage('p2');
    saved();
    otherTab((s) => {
      s.boards[0].page = 'p1';
      s.boards[0].name = 'Dari tab lain';
    });
    syncFromStorage();
    expect(board()).toMatchObject({ name: 'Dari tab lain', page: 'p2' });
  });

  it('does not lose the visual being edited when the other tab deleted it', () => {
    openComposer(a.cards[0].id);
    setQ('measure', 'lead');
    otherTab((s) => { s.boards[0].cards.shift(); });
    syncFromStorage();
    commitComposer();
    expect(board().cards).toHaveLength(a.cards.length);
    expect(board().cards.at(-1)!.q.measure).toBe('lead');
  });

  it('closes editing when the board now belongs to a newer client', () => {
    openComposer(a.cards[0].id);
    otherTab((s) => { s.boards[0].cards[0].q.schemaVersion = QUERY_SCHEMA_VERSION + 1; });
    syncFromStorage();
    expect(useStore.getState()).toMatchObject({ mode: 'view', composer: null, readOnly: [a.id] });
  });
});
