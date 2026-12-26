import { describe, it, expect } from 'vitest';
import { arrange, findConflicts } from '../src/lib/arrange';
import { g, t, chart } from './helpers';

const apart = (a: string, b: string, id = a + b) => ({ id, type: 'apart' as const, a, b });
const together = (a: string, b: string, id = a + b) => ({ id, type: 'together' as const, a, b });
const conflictCount = (c: ReturnType<typeof chart>, seed = 1, apartRadius = 0) => {
  const r = arrange(c, { seed, apartRadius });
  expect(r.violations).toBe(findConflicts({ ...c, seat: r.seat }, apartRadius).length);
  return r;
};

describe('arrangement lock/capacity and conflict reporting', () => {
  it('does not report zero when two locked guests violate apart', () => {
    const c = chart([g('A'), g('B')], [t('T1', 2), t('T2', 2)], {
      locked: ['A', 'B'], seat: { A: 'T1', B: 'T1' }, rules: [apart('A', 'B')]
    });
    const r = conflictCount(c);
    expect(r.seat.A).toBe('T1');
    expect(r.seat.B).toBe('T1');
    expect(r.violations).toBe(1);
    expect(r.warnings.join(' ')).toMatch(/Could not satisfy every rule/);
  });

  it('counts contradiction inside a linked party as one real apart conflict', () => {
    const c = chart([g('A', { party: 'p' }), g('B', { party: 'p' })], [t('T1', 2), t('T2', 2)], {
      rules: [apart('A', 'B')]
    });
    const r = conflictCount(c);
    expect(r.seat.A).toBe(r.seat.B);
    expect(r.violations).toBe(1);
  });

  it('reserves actual locked placements before adding unlocked relatives', () => {
    const c = chart([g('A', { party: 'p' }), g('B', { party: 'p' }), g('C')], [t('T1', 2), t('T2', 1)], {
      locked: ['A', 'C'], seat: { A: 'T1', C: 'T1' }
    });
    const r = conflictCount(c);
    expect(r.seat).toEqual({ A: 'T1', C: 'T1', B: 'T2' });
    expect(r.unseated).toEqual([]);
    expect(findConflicts({ ...c, seat: r.seat }).map(x => x.kind)).toEqual(['together']);
  });

  it('preserves unavoidable over-capacity actual locks, but does not add to the overflow', () => {
    const c = chart([g('A', { party: 'p' }), g('B'), g('C', { party: 'p' })], [t('T1', 1), t('T2', 2)], {
      locked: ['A', 'B'], seat: { A: 'T1', B: 'T1' }
    });
    const r = conflictCount(c);
    expect(r.seat.A).toBe('T1'); expect(r.seat.B).toBe('T1'); expect(r.seat.C).toBe('T2');
    expect(Object.values(r.seat).filter(v => v === 'T1').length).toBe(2);
    expect(r.unseated).toEqual([]);
  });

  it('keeps a locked couple together when the available capacity really fits', () => {
    const c = chart([g('A', { party: 'p' }), g('B', { party: 'p' }), g('C')], [t('T1', 2), t('T2', 1)], {
      locked: ['A'], seat: { A: 'T1' }
    });
    const r = conflictCount(c);
    expect(r.seat.A).toBe('T1'); expect(r.seat.B).toBe('T1');
    expect(r.seat.C).toBe('T2'); expect(r.violations).toBe(0);
  });

  it('lists locked neighbours as apart conflicts in classroom mode', () => {
    const c = chart([g('A'), g('B')], [t('T1', 1, 0, 0), t('T2', 1, 100, 0)], {
      mode: 'classroom', locked: ['A', 'B'], seat: { A: 'T1', B: 'T2' }, rules: [apart('A', 'B')]
    });
    const r = conflictCount(c, 1, 200);
    expect(r.violations).toBe(1);
  });

  it('counts an oversized party split even when every guest has a seat', () => {
    const c = chart(['A','B','C','D'].map(name => g(name, { party: 'p' })), [t('T1', 2), t('T2', 2)]);
    const r = conflictCount(c);
    expect(r.unseated).toEqual([]);
    expect(r.violations).toBe(1);
  });

  it('counts linked guests locked at different tables, without moving either', () => {
    const c = chart([g('A'), g('B')], [t('T1', 2), t('T2', 2)], {
      locked: ['A','B'], seat: { A: 'T1', B: 'T2' }, rules: [together('A','B')]
    });
    const r = conflictCount(c);
    expect(r.seat).toEqual({ A: 'T1', B: 'T2' });
    expect(r.violations).toBe(1);
  });

  it('does not overfill to seat unlocked relatives when all actual capacity is used', () => {
    const c = chart([g('A', { party: 'p' }), g('B', { party: 'p' }), g('C')], [t('T1', 2)], {
      locked: ['A', 'C'], seat: { A: 'T1', C: 'T1' }
    });
    const r = conflictCount(c);
    expect(r.seat).toEqual({ A: 'T1', C: 'T1' });
    expect(r.unseated).toEqual(['B']);
  });

  it('never introduces additional overcapacity or misreports conflicts across seeds', () => {
    const c = chart([
      g('L1', { party: 'a' }), g('U1', { party: 'a' }),
      g('L2', { party: 'b' }), g('U2', { party: 'b' }),
      g('L3'), g('U3'), g('U4')
    ], [t('T1', 3), t('T2', 2), t('T3', 2)], {
      locked: ['L1', 'L2', 'L3'], seat: { L1: 'T1', L2: 'T1', L3: 'T1' },
      rules: [apart('L1','L2'), apart('U1','U2'), apart('U3','U4')]
    });
    for (let seed = 1; seed <= 30; seed++) {
      const r = conflictCount(c, seed);
      expect(Object.values(r.seat).filter(v => v === 'T1').length).toBe(3);
      expect(r.unseated).toEqual([]);
      expect(r.seat.L1).toBe('T1'); expect(r.seat.L2).toBe('T1'); expect(r.seat.L3).toBe('T1');
    }
  });
  it('satisfies occupancy, lock and conflict invariants on 240 seeded mixed charts', () => {
    for(let seed = 1; seed <= 240; seed++) {
      let state = seed >>> 0;
      const rand = () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
      };
      const n = 5 + Math.floor(rand() * 25);
      const tableCount = 2 + Math.floor(rand() * 6);
      const tables = Array.from({ length: tableCount }, (_, i) => t('T' + i, 1 + Math.floor(rand() * 6), i * 120, 0));
      const guests = Array.from({ length: n }, (_, i) => g('G' + i, {
        party: rand() < .45 ? 'P' + Math.floor(rand() * Math.max(1, Math.floor(n / 4))) : '',
        group: rand() < .5 ? 'group' : 'other'
      }));
      const ids = guests.map(x => x.id);
      const locked: string[] = [];
      const seat: Record<string, string> = {};
      const rules: ReturnType<typeof apart | typeof together>[] = [];
      for (const id of ids) {
        if (rand() < .35) {
          locked.push(id);
          seat[id] = tables[Math.floor(rand() * tableCount)].id;
        }
      }
      for (let k = 0; k < n; k++) {
        const a = ids[Math.floor(rand() * n)], b = ids[Math.floor(rand() * n)];
        if (a !== b) rules.push(rand() < .35 ? together(a, b, 'R' + k) : apart(a, b, 'R' + k));
      }
      const c = chart(guests, tables, { locked, seat, rules });
      const radius = seed % 4 === 0 ? 200 : 0;
      const r = arrange(c, { seed, apartRadius: radius, attempts: 30 });
      expect(r.violations).toBe(findConflicts({ ...c, seat: r.seat }, radius).length);
      for (const id of locked) expect(r.seat[id]).toBe(seat[id]);
      for (const table of tables) {
        const actual = Object.values(r.seat).filter(v => v === table.id).length;
        const preexistingLocks = locked.filter(id => seat[id] === table.id).length;
        expect(actual).toBeLessThanOrEqual(Math.max(table.seats, preexistingLocks));
      }
      expect([...Object.keys(r.seat), ...r.unseated].sort()).toEqual([...ids].sort());
      const freeAfterLocks = tables.reduce((sum, table) => sum + Math.max(0, table.seats - locked.filter(id => seat[id] === table.id).length), 0);
      if (freeAfterLocks >= n - locked.length) expect(r.unseated).toEqual([]);
    }
  });

});
