import { afterEach, describe, expect, it, vi } from 'vitest';
import { Chart, Mode, emptyChart, normalizeChart } from '../src/lib/model';
import { backupJson, loadChart, readChart, restoreJson, saveChart } from '../src/lib/storage';
import mainSource from '../src/main.ts?raw';

const note = 'Not saved on this device. Use Backup (.json) before leaving this chart.';
const fixture = (mode: Mode, title: string): Chart => ({
  ...emptyChart(mode), title,
  guests: [{ id: title + '-a', name: 'Fictional Ari', group: 'Test group', meal: 'Vegetarian', notes: 'Fictional dietary note', party: 'p' }],
});
function fakeStore() {
  const rows = new Map<string, string>();
  const state = { missing: false, inaccessible: false, readThrows: false, writeThrows: false, writes: 0 };
  const store = {
    getItem: (key: string) => { if (state.readThrows) throw new Error('read denied'); return rows.get(key) ?? null; },
    setItem: (key: string, value: string) => { state.writes++; if (state.writeThrows) throw new Error('quota or read-only'); rows.set(key, value); },
  };
  vi.stubGlobal('localStorage', store);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get: () => { if (state.inaccessible) throw new Error('getter denied'); return state.missing ? undefined : store; },
  });
  return { rows, state };
}
afterEach(() => vi.unstubAllGlobals());

// Execute the actual source handlers with a fictional chart/store.
function appHarness() {
  const initial = mainSource.match(/  const initial = readChart\(startMode\);[\s\S]*?  const notSaved = '[^']+';/)?.[0];
  const helpers = mainSource.match(/  const persist = \(\) => \{[\s\S]*?  const readMode = \(mode: Mode\) => \{[\s\S]*?\n  \};/)?.[0];
  const commit = mainSource.match(/const commit = \(fn: \(\) => void\) => \{[\s\S]*?\n  \};/)?.[0];
  const undo = mainSource.match(/case 'undo': \{ ([^\n]+?) return; \}/)?.[1];
  const mode = mainSource.match(/    if \(d.mode\) \{[\s\S]*?\n    }\n    if \(d.panel\)/)?.[0]?.replace(/\n    if \(d.panel\)$/, '');
  const template = mainSource.match(/    if \(m !== chart.mode\) \{[\s\S]*?\n    }\n    panel = 'tables';/)?.[0]?.replace(/\n    panel = 'tables';$/, '');
  const start = mainSource.indexOf("      else {", mainSource.indexOf("if (t.id === 'csv')"));
  const end = mainSource.indexOf("\n    }\n  });\n\n  // ---- mouse", start);
  const tail = mainSource.match(/  if \(readable\) persist\(\); else storageNotice = notSaved;\n  render\(\);/)?.[0];
  if (!initial || !helpers || !commit || !undo || !mode || !template || !tail || start < 0 || end < 0) throw new Error('Storage handler structure changed; update this regression harness.');
  const restore = mainSource.slice(start, end).trim().replace(/^else\s*\{/, '').replace(/\}\s*$/, '').replace('(err as Error)', 'err');
  const c = vi.fn(() => true), alert = vi.fn(), t = { value: 'fictional.json' };
  const run = new Function('readChart','saveChart','restoreJson','emptyChart','normalizeChart','demo','confirm','alert','t',
    "const startMode='wedding'; " + initial.replace('chart: Chart','chart') + '\nlet undo=[], selected=null, warnings=[]; const render=()=>{};\n' +
    helpers.replace('(mode: Mode)','(mode)') + '\n' + commit.replace('(fn: () => void)','(fn)') + '\n' + tail +
    '\nfunction edit(){commit(()=>{chart.title="edited"})}\nfunction doUndo(){' + undo + '}\nfunction doRestore(text){' + restore +
    '}\nfunction switchMode(mode){let d={mode};' + mode.replace(/ as Mode/g,'') + '}\nfunction switchTemplate(m){' + template.replace(/ as Mode/g,'') +
    '}\nreturn {edit,doUndo,doRestore,switchMode,switchTemplate,get chart(){return chart},get notice(){return storageNotice}};');
  return run(readChart,saveChart,restoreJson,emptyChart,normalizeChart,(mode: Mode)=>fixture(mode,'demo '+mode),c,alert,t) as {
    edit():void; doUndo():void; doRestore(text:string):void; switchMode(mode:Mode):void; switchTemplate(mode:Mode):void;
    readonly chart:Chart; readonly notice:string;
  };
}

describe('persistence availability', () => {
  it('reports real save/read outcomes for missing, inaccessible, denied, quota/read-only and normal storage', () => {
    const { rows, state } = fakeStore(), chart = fixture('wedding', 'prior');
    state.missing = true; expect(saveChart(chart)).toBe(false); expect(readChart('wedding').readable).toBe(false);
    state.missing = false; state.inaccessible = true; expect(saveChart(chart)).toBe(false); expect(loadChart('wedding')).toBeNull();
    state.inaccessible = false; state.readThrows = true; expect(readChart('wedding').readable).toBe(false);
    state.readThrows = false; state.writeThrows = true; expect(saveChart(chart)).toBe(false); expect(rows.size).toBe(0);
    state.writeThrows = false; expect(saveChart(chart)).toBe(true); expect(readChart('wedding')).toEqual({ chart, readable: true });
    for (const malformed of ['{broken', 'null', '""', '[]']) {
      rows.set('scm.chart.wedding', malformed); expect(readChart('wedding').readable).toBe(false);
      const app = appHarness(); expect(app.notice).toBe(note); expect(rows.get('scm.chart.wedding')).toBe(malformed);
    }
  });
  it('warns at initial failure and preserves in-memory edits, including a throwing storage getter', () => {
    for (const fail of ['missing','inaccessible','readThrows','writeThrows'] as const) {
      const { rows, state } = fakeStore(), existing = fixture('wedding', 'prior');
      rows.set('scm.chart.wedding', JSON.stringify(existing)); state[fail] = true;
      const app = appHarness();
      expect(app.notice).toBe(note); app.edit(); expect(app.chart.title).toBe('edited'); expect(app.notice).toBe(note);
      expect(rows.get('scm.chart.wedding')).toBe(JSON.stringify(existing));
      if (fail !== 'writeThrows') expect(state.writes).toBe(0);
    }
    expect(mainSource).toContain('role="status"');
    expect(mainSource).toContain('Backup (.json)');
  });
  it('does not lose unsaved work on mode/template/restore switches, keeps Undo and same-mode restore in memory, and clears warning on recovery', () => {
    const { rows, state } = fakeStore(), src = fixture('wedding', 'source'), dst = fixture('classroom', 'destination');
    rows.set('scm.chart.wedding', JSON.stringify(src)); rows.set('scm.chart.classroom',JSON.stringify(dst));
    const app = appHarness(); expect(app.notice).toBe(''); expect(state.writes).toBe(1);
    state.writeThrows = true; app.edit(); expect(app.notice).toBe(note); expect(app.chart.title).toBe('edited');
    app.switchMode('classroom'); expect(app.chart.mode).toBe('wedding'); expect(app.chart.title).toBe('edited');
    app.switchTemplate('classroom'); expect(app.chart.mode).toBe('wedding'); expect(app.chart.title).toBe('edited');
    app.doUndo(); expect(app.chart).toEqual(src); expect(app.notice).toBe(note);
    const incoming = fixture('wedding','backup'); app.doRestore(backupJson(incoming)); expect(app.chart).toEqual(incoming); expect(app.notice).toBe(note);
    app.doRestore(backupJson(fixture('classroom','other backup'))); expect(app.chart).toEqual(incoming);
    expect(rows.get('scm.chart.classroom')).toBe(JSON.stringify(dst)); expect(app.notice).toBe(note);
    state.writeThrows = false; app.edit(); expect(app.notice).toBe(''); expect(loadChart('wedding')?.title).toBe('edited');
    app.switchMode('classroom'); expect(app.chart).toEqual(dst);
  });
  it('keeps normal successful edit/Undo/mode switch write counts unchanged', () => {
    const { rows, state } = fakeStore(), src = fixture('wedding','source'), dst = fixture('classroom','destination');
    rows.set('scm.chart.wedding', JSON.stringify(src)); rows.set('scm.chart.classroom', JSON.stringify(dst));
    const app = appHarness(); expect(state.writes).toBe(1); expect(app.notice).toBe('');
    app.edit(); expect(state.writes).toBe(2); expect(app.notice).toBe('');
    app.doUndo(); expect(state.writes).toBe(3); expect(app.chart).toEqual(src);
    app.switchMode('classroom'); expect(state.writes).toBe(4); expect(app.chart).toEqual(dst); expect(app.notice).toBe('');
  });
  it('does not overwrite an unread existing destination and recovers on edit only if the recovered slot is empty', () => {
    const { rows, state } = fakeStore(), prior = fixture('wedding','prior');
    rows.set('scm.chart.wedding', JSON.stringify(prior)); state.missing = true;
    let app = appHarness(); state.missing = false; app.edit();
    expect(app.notice).toBe(note); expect(rows.get('scm.chart.wedding')).toBe(JSON.stringify(prior)); expect(state.writes).toBe(0);
    rows.clear(); state.missing = true; app = appHarness(); state.missing = false; app.edit();
    expect(app.notice).toBe(''); expect(loadChart('wedding')?.title).toBe('edited'); expect(state.writes).toBe(1);
    rows.set('scm.chart.classroom', '{broken'); app.switchMode('classroom');
    expect(app.chart.mode).toBe('wedding'); expect(app.notice).toContain('Could not open the saved classroom chart');
    expect(rows.get('scm.chart.classroom')).toBe('{broken');
  });
});
