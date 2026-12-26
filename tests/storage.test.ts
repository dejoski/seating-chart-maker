import { describe, it, expect } from 'vitest';
import { createChartStore, backupJson, restoreJson } from '../src/lib/storage';
import { emptyChart } from '../src/lib/model';

function memory() {
  const values = new Map<string, string>();
  const storage = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, value: string) => { values.set(k, value); },
  } as Storage;
  return { values, storage };
}

describe('chart drafts', () => {
  it('retains separate edits across mode switches when storage is blocked', () => {
    const store = createChartStore(null);
    const draft = store.open('event', emptyChart);
    draft.title = 'Unfinished';
    expect(store.save(draft)).toBe(false);
    expect(store.open('classroom', emptyChart).title).toBe('');
    expect(store.open('event', emptyChart).title).toBe('Unfinished');
  });

  it('protects unreadable and concurrently modified copies', () => {
    const { values, storage } = memory();
    values.set('scm.chart.event', '{');
    const store = createChartStore(storage);
    expect(store.save(store.open('event', emptyChart))).toBe(false);
    expect(values.get('scm.chart.event')).toBe('{');
    const chart = store.open('wedding', emptyChart);
    values.set('scm.chart.wedding', 'other tab');
    expect(store.save(chart)).toBe(false);
    expect(store.status('wedding')).toBe('conflict');
    expect(values.get('scm.chart.wedding')).toBe('other tab');
  });

  it('reports quota failures and can persist when space becomes available', () => {
    const { storage } = memory();
    const set = storage.setItem;
    storage.setItem = () => { throw new Error('full'); };
    const store = createChartStore(storage);
    const chart = store.open('classroom', emptyChart);
    chart.title = 'Period 2';
    expect(store.save(chart)).toBe(false);
    storage.setItem = set;
    expect(store.save(chart)).toBe(true);
    expect(createChartStore(storage).open('classroom', emptyChart).title).toBe('Period 2');
  });

  it('respects the selected mode on legacy backups and rejects unknown versions', () => {
    const old = { guests: [{ name: 'Test', id: 'g' }] };
    const chart = restoreJson(JSON.stringify(old), 'classroom');
    expect(chart.mode).toBe('classroom');
    expect(restoreJson(backupJson(chart), 'event')).toEqual(chart);
    expect(() => restoreJson(JSON.stringify({ ...old, v: 2 }), 'event')).toThrow();
  });
});
