import { afterEach, describe, expect, it, vi } from 'vitest';
import { Chart, Mode, emptyChart, normalizeChart } from '../src/lib/model';
import { backupJson, loadChart, readChart, restoreJson, saveChart } from '../src/lib/storage';
import mainSource from '../src/main.ts?raw';

const modes: Mode[] = ['wedding', 'classroom', 'event'];
function fixture(mode: Mode, mark: string): Chart {
  const a = mark + '-a', b = mark + '-b', table = mark + '-table';
  return {
    ...emptyChart(mode), title: mark,
    guests: [
      { id: a, name: 'Fictional Ari', group: 'Test group', meal: 'Vegetarian', notes: 'Fictional dietary note', party: mark + '-party' },
      { id: b, name: 'Fictional Guest', group: 'Test group', meal: 'Fish', notes: 'Fictional aisle', party: mark + '-party' },
    ],
    tables: [{ id: table, name: 'Test table', shape: mode === 'classroom' ? 'desk' : 'round', seats: 4, x: 10, y: 20 }],
    rules: [{ id: mark + '-rule', type: 'together', a, b }], seat: { [a]: table, [b]: table }, locked: [a],
  };
}

function useStorage() {
  const rows = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => rows.get(key) ?? null, setItem: (key: string, value: string) => rows.set(key, value) });
  return rows;
}
afterEach(() => vi.unstubAllGlobals());

// Exercise the actual three small handler bodies with a fake local store, input,
// confirmation and render callback, not a second implementation of restore/Undo.
function restoreHarness(initial: Chart, allow: boolean) {
  const commit = mainSource.match(/const commit = \(fn: \(\) => void\) => \{[\s\S]*?\n  \};/)?.[0];
  const persist = mainSource.match(/const persist = \(\) => \{[\s\S]*?\n  \};/)?.[0];
  const readMode = mainSource.match(/const readMode = \(mode: Mode\) => \{[\s\S]*?\n  \};/)?.[0];
  const undo = mainSource.match(/case 'undo': \{ ([^\n]+?) return; \}/)?.[1];
  const start = mainSource.indexOf("      else {", mainSource.indexOf("if (t.id === 'csv')"));
  const end = mainSource.indexOf("\n    }\n  });\n\n  // ---- mouse", start);
  if (!commit || !persist || !readMode || !undo || start < 0 || end < 0) throw new Error('Restore handler structure changed; update this regression harness.');
  const body = mainSource.slice(start, end).trim().replace(/^else\s*\{/, '').replace(/\}\s*$/, '').replace('(err as Error)', 'err');
  const confirm = vi.fn(() => allow), alert = vi.fn();
  const t = { value: 'fictional-backup.json' };
  const run = new Function('initial', 'saveChart', 'readChart', 'restoreJson', 'emptyChart', 'normalizeChart', 'confirm', 'alert', 't',
    'let chart=initial, undo=[], selected=null, warnings=[], readable=true, storageNotice=""; const notSaved="Not saved"; const render=()=>{};\n' + persist + '\n' + readMode.replace('(mode: Mode)','(mode)') + '\n' +
    commit.replace('(fn: () => void)', '(fn)') + '\nfunction restore(text){' + body +
    '}\nfunction doUndo(){' + undo + '}\nreturn {restore,doUndo,get chart(){return chart}};');
  const app = run(initial, saveChart, readChart, restoreJson, emptyChart, normalizeChart, confirm, alert, t) as {
    restore(text: string): void; doUndo(): void; readonly chart: Chart;
  };
  return { app, confirm, alert, t };
}

describe('backup restore', () => {
  it('round-trips every valid chart mode and falls back to the active mode only for legacy missing/invalid mode', () => {
    for (const mode of modes) {
      useStorage();
      const c = fixture(mode, 'original');
      expect(restoreJson(backupJson(c), mode)).toEqual(c);
      saveChart(c); expect(loadChart(mode)).toEqual(c);
      for (const legacyMode of [undefined, 'invalid']) {
        expect(restoreJson(JSON.stringify({ ...c, mode: legacyMode }), mode)).toEqual(c);
      }
      for (const other of modes) expect(restoreJson(backupJson(c), other)).toEqual(c);
    }
  });
  it('keeps source and destination charts distinct, confirms overwrite, and restores the old destination on Undo across all mode pairs', () => {
    for (const src of modes) for (const dst of modes) {
      if (src === dst) continue;
      const active = fixture(src, 'source'), previous = fixture(dst, 'destination'), incoming = fixture(dst, 'incoming');
      for (const allow of [false, true]) {
        useStorage(); saveChart(active); saveChart(previous);
        const { app, confirm, alert, t } = restoreHarness(active, allow);
        app.restore(backupJson(incoming));
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(alert).not.toHaveBeenCalled();
        expect(loadChart(src)).toEqual(active);
        if (allow) {
          expect(app.chart).toEqual(incoming); expect(loadChart(dst)).toEqual(incoming);
          app.doUndo();
          expect(app.chart).toEqual(previous); expect(loadChart(dst)).toEqual(previous);
          expect(loadChart(src)).toEqual(active);
        } else {
          expect(app.chart).toEqual(active); expect(loadChart(dst)).toEqual(previous);
          expect(t.value).toBe('');
        }
      }
    }
  });
  it('accepts a backup when the destination is empty and leaves same-mode restore and malformed JSON behavior intact', () => {
    for (const src of modes) {
      const dst = modes[(modes.indexOf(src) + 1) % modes.length];
      const active = fixture(src, 'source'), incoming = fixture(dst, 'incoming');
      useStorage(); saveChart(active);
      let { app, confirm, alert } = restoreHarness(active, true);
      app.restore(backupJson(incoming));
      expect(app.chart).toEqual(incoming); expect(confirm).not.toHaveBeenCalled();
      app.doUndo();
      expect(app.chart).toEqual(emptyChart(dst)); expect(loadChart(src)).toEqual(active);
      useStorage(); saveChart(active);
      ({ app, confirm, alert } = restoreHarness(active, true));
      app.restore(backupJson(fixture(src, 'within-mode'))); app.doUndo();
      expect(app.chart).toEqual(active); expect(loadChart(src)).toEqual(active);
      expect(confirm).not.toHaveBeenCalled();
      app.restore('{malformed');
      expect(alert).toHaveBeenCalledTimes(1);
      expect(app.chart).toEqual(active); expect(loadChart(src)).toEqual(active);
    }
  });
});
