import { Chart, Mode, normalizeChart } from './model';

const KEY = (m: Mode) => `scm.chart.${m}`;
const SAVED = (m: Mode) => `scm.saved.${m}`;

function ls(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

type Status = 'new' | 'saved' | 'unavailable' | 'conflict' | 'unreadable';
interface Draft { chart: Chart; original: string | null; status: Status }

function parse(text: string, fallbackMode: Mode): Chart {
  const raw = JSON.parse(text);
  if (!raw || typeof raw !== 'object' || (raw.v != null && raw.v !== 1) ||
      (raw.app != null && raw.app !== 'seating-chart-maker') ||
      (!Array.isArray(raw.guests) && !Array.isArray(raw.tables))) {
    throw new Error('Choose a compatible Seating Chart Maker backup.');
  }
  return normalizeChart({ ...raw, mode: raw.mode ?? fallbackMode });
}

/** One in-memory draft per mode. Never replace an unreadable or newer disk copy. */
export function createChartStore(storage = ls()) {
  const drafts = new Map<Mode, Draft>();
  function open(mode: Mode, fallback: (mode: Mode) => Chart) {
    const current = drafts.get(mode);
    if (current) return current.chart;
    let original: string | null = null;
    let chart: Chart | undefined;
    let status: Status = storage ? 'new' : 'unavailable';
    try {
      original = storage?.getItem(KEY(mode)) ?? null;
      if (original !== null) {
        chart = { ...parse(original, mode), mode };
        status = 'saved';
      }
    } catch {
      status = original === null ? 'unavailable' : 'unreadable';
    }
    const draft = { chart: chart ?? fallback(mode), original, status };
    drafts.set(mode, draft);
    return draft.chart;
  }
  function save(chart: Chart): boolean {
    const draft = drafts.get(chart.mode);
    if (!draft) throw new Error('Open a chart before editing.');
    draft.chart = chart;
    if (!storage || draft.status === 'unreadable') return false;
    const key = KEY(chart.mode);
    try {
      if (storage.getItem(key) !== draft.original) {
        draft.status = 'conflict';
        return false;
      }
      const raw = JSON.stringify(chart);
      storage.setItem(key, raw);
      draft.original = raw;
      draft.status = 'saved';
      return true;
    } catch {
      draft.status = 'unavailable';
      return false;
    }
  }
  return { open, save, status: (mode: Mode) => drafts.get(mode)?.status };
}

export interface SavedEntry { name: string; savedAt: number; chart: Chart }

export function listSaved(mode: Mode): SavedEntry[] {
  try { const v = JSON.parse(ls()?.getItem(SAVED(mode)) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

export function putSaved(mode: Mode, entries: SavedEntry[]): void {
  try { ls()?.setItem(SAVED(mode), JSON.stringify(entries)); } catch { /* quota */ }
}

export function backupJson(chart: Chart): string {
  return JSON.stringify({ app: 'seating-chart-maker', ...chart }, null, 2);
}

export function restoreJson(text: string, fallbackMode: Mode): Chart {
  const c = parse(text, fallbackMode);
  if (!c.guests.length && !c.tables.length) throw new Error('That file has no guests or tables.');
  return c;
}
