import { Chart, Mode, normalizeChart } from './model';

const KEY = (m: Mode) => `scm.chart.${m}`;
const SAVED = (m: Mode) => `scm.saved.${m}`;

function ls(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

export function readChart(mode: Mode): { chart: Chart | null; readable: boolean } {
  try {
    const s = ls();
    if (!s) return { chart: null, readable: false };
    const raw = s.getItem(KEY(mode));
    if (raw === null) return { chart: null, readable: true };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { chart: null, readable: false };
    return { chart: { ...normalizeChart(parsed), mode }, readable: true };
  } catch { return { chart: null, readable: false }; }
}

export function loadChart(mode: Mode): Chart | null {
  return readChart(mode).chart;
}

export function saveChart(chart: Chart): boolean {
  try {
    const s = ls();
    if (!s) return false;
    s.setItem(KEY(chart.mode), JSON.stringify(chart));
    return true;
  } catch { return false; }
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
  const parsed = JSON.parse(text);
  const c = normalizeChart(parsed);
  if (!c.guests.length && !c.tables.length) throw new Error('That file has no guests or tables.');
  return parsed?.mode === 'wedding' || parsed?.mode === 'classroom' || parsed?.mode === 'event' ? c : { ...c, mode: fallbackMode };
}
