import { describe, it, expect } from 'vitest';
import { parseGuests, parseDelimited, splitLinkedNames, CSV_TEMPLATE } from '../src/lib/parse';
import { pdfSafe, toCsv, escapeHtml } from '../src/lib/text';
import { normalizeChart } from '../src/lib/model';
import { classroomLayout, weddingLayout, tableBox } from '../src/lib/layouts';

describe('parse', () => {
  it('one name per line, with bullets and blanks', () => {
    expect(parseGuests('- Ann\n\n2. Bob\n• Cy').map((g) => g.name)).toEqual(['Ann', 'Bob', 'Cy']);
  });
  it('links couples and plus-ones', () => {
    expect(splitLinkedNames('Alex & Sam Lee')).toEqual(['Alex Lee', 'Sam Lee']);
    expect(splitLinkedNames('Jo Park +1')).toEqual(['Jo Park', 'Guest of Jo Park']);
    expect(splitLinkedNames('Jo Park & Guest')).toEqual(['Jo Park', 'Guest of Jo Park']);
    const gs = parseGuests('Alex & Sam Lee');
    expect(gs[0].party).toBeTruthy(); expect(gs[0].party).toBe(gs[1].party);
  });
  it('reads CSV with headers, quotes and first/last columns', () => {
    const gs = parseGuests('First Name,Last Name,Meal\n"Mary ""May""",O\'Neil,Fish\nTom,Hu,');
    expect(gs.map((g) => g.name)).toEqual(['Mary "May" O\'Neil', 'Tom Hu']);
    expect(gs[0].meal).toBe('Fish');
  });
  it('reads tab-separated spreadsheet pastes and the template', () => {
    expect(parseDelimited('a\tb\nc\td')).toEqual([['a', 'b'], ['c', 'd']]);
    const gs = parseGuests(CSV_TEMPLATE);
    expect(gs.length).toBe(5);
    expect(gs.find((g) => g.name === 'Taylor Reed')!.notes).toBe('Nut allergy');
  });
  it('detects delimiters in the first nonempty logical record, outside quotes', () => {
    const fields = (input: string) => parseGuests(input).map((g) => [g.name, g.group, g.meal, g.notes]);
    const cases: [string, string[][]][] = [
      ['\r\nName\tGroup\tMeal\tNotes\r\nAri Sample\tG\tFish\tQuiet', [['Ari Sample','G','Fish','Quiet']]],
      ['Ari Sample,G,Fish,"Quiet\tzone"\nMira Sample,H,Vegetarian,Window', [['Ari Sample','G','Fish','Quiet\tzone'],['Mira Sample','H','Vegetarian','Window']]],
      ['"Last, Ari";G;Fish;"Quiet, please"\r\nMira Sample;H;Vegetarian;Window', [['Last, Ari','G','Fish','Quiet, please'],['Mira Sample','H','Vegetarian','Window']]],
      ['Name,Group,Meal,Notes\rAri Sample,G,Fish,"Quiet\tzone"\rMira Sample,H,Vegetarian,Window', [['Ari Sample','G','Fish','Quiet\tzone'],['Mira Sample','H','Vegetarian','Window']]],
      ['""\t""\t""\t""\r\nName\tGroup\tMeal\tNotes\r\nAri Sample\tG\tFish\tQuiet', [['Ari Sample','G','Fish','Quiet']]],
      [',,,\r\nName,Group,Meal,Notes\r\nAri Sample,G,Fish,Quiet', [['Ari Sample','G','Fish','Quiet']]],
      ['"""Ari"" Sample",G,Fish,"""quoted""\ttext"', [['"Ari" Sample','G','Fish','"quoted"\ttext']]],
      ['  "Last, Ari" ; G ; Fish ; "Quiet, please"', [['Last, Ari','G','Fish','Quiet, please']]],
      ['Ari "Nickname" Sample\nMorgan Sample', [['Ari "Nickname" Sample','','',''],['Morgan Sample','','','']]],
      ['Ari Sample,G\tFish\tQuiet', [['Ari Sample,G','Fish','Quiet','']]],
      ['Ari Sample;G,Fish,Quiet', [['Ari Sample;G','Fish','Quiet','']]],
      ['  \r\n\t\n', []],
      ['"";"";"";""\n"Last, Ari";G;Fish;Quiet', [['Last, Ari','G','Fish','Quiet']]],
    ];
    for (const [input, expected] of cases) expect(fields(input)).toEqual(expected);
  });
  it('preserves quoted fields across CSV, TSV and semicolon paste variants', () => {
    const fields = [
      ['Ari Sample, Jr.', 'Group\tOdd', 'Fish', 'One; two, "three"\r\nfour'],
      ['Mira Sample', 'G', 'Vegetarian', 'Quiet'],
    ];
    const quote = (value: string) => '"' + value.replace(/"/g, '""') + '"';
    for (const delimiter of [',', ';', '\t'])
      for (const eol of ['\n', '\r\n', '\r'])
        for (const bom of ['', '\uFEFF'])
          for (const leading of ['', '  ' + eol])
            for (const header of [false, true]) {
              const rows = header ? [['Name', 'Group', 'Meal', 'Notes'], ...fields] : fields;
              const input = bom + leading + rows.map((row) => row.map(quote).join(delimiter)).join(eol) + eol;
              expect(parseGuests(input).map((g) => [g.name, g.group, g.meal, g.notes])).toEqual(fields);
            }
  });
  it('imports an eight-person spreadsheet as guests, not existing seat assignments', () => {
    const rows = Array.from({ length: 8 }, (_, i) => [
      'Sample ' + (i + 1), 'Group ' + (i % 2), 'Meal ' + (i % 2), 'Note ' + (i + 1), i < 4 ? 'Table A' : 'Table B',
    ]);
    const csv = toCsv([['Name', 'Group', 'Meal', 'Notes', 'Table'], ...rows]);
    const guests = parseGuests(csv);
    expect(guests).toHaveLength(8);
    expect(guests.map(g => [g.name, g.group, g.meal, g.notes])).toEqual(rows.map(r => r.slice(0, 4)));
    const chart = normalizeChart({ guests, tables: [{ id: 'a', name: 'Table A', seats: 4 }, { id: 'b', name: 'Table B', seats: 4 }] });
    expect(chart.seat).toEqual({});
    const repeated = [...guests, ...parseGuests(csv)];
    expect(repeated).toHaveLength(16);
    expect(new Set(repeated.map(g => g.id)).size).toBe(16);
    expect(rows.filter(r => r[4] === 'Table A')).toHaveLength(4);
  });
  it('keeps editor-sized group and meal values during CSV import and caterer round-trip', () => {
    const name = '李, 小龍';
    const group = '界'.repeat(78) + '😀';
    const meal = 'Vegan — no dairy, no peanuts, no shellfish; no sesame or sesame oil, no egg';
    const notes = 'Allergy: "no peanuts"\r\nCheck\twith kitchen';
    const guest = parseGuests(toCsv([['Name', 'Group', 'Meal', 'Notes'], [name, group, meal, notes]]))[0];
    expect([guest.name, guest.group, guest.meal, guest.notes]).toEqual([name, group, meal, notes]);
    const caterer = parseGuests(toCsv([['Table', 'Name', 'Meal', 'Notes'], ['Table 1', name, meal, notes]]))[0];
    expect([caterer.name, caterer.meal, caterer.notes]).toEqual([name, meal, notes]);
    const crossing = '界'.repeat(79) + '😀';
    const truncated = parseGuests(toCsv([['Name', 'Group', 'Meal', 'Notes'], [name, crossing, crossing, 'n'.repeat(301)]]))[0];
    expect([truncated.group, truncated.meal, truncated.notes]).toEqual(['界'.repeat(79), '界'.repeat(79), 'n'.repeat(300)]);
  });
});

describe('text + model', () => {
  it('pdfSafe keeps Latin-1 and replaces the rest', () => {
    expect(pdfSafe('José Łukasz 李')).toBe('José Lukasz ?');
  });
  it('csv cells escape quotes and formula injection', () => {
    expect(toCsv([['=SUM(A1)', 'a,"b"']])).toBe('\'=SUM(A1),"a,""b"""\r\n');
  });
  it('escapes additional spreadsheet formula starts without splitting ordinary note fields', () => {
    const starters = ['=1+1', '+1', '-1', '@A1', '\tordinary', '\rordinary', '\n=1+1',
      '＝1+1', '＋1', '－1', '＠A1', '   =1+1', '\u00a0＝1+1'];
    for (const value of starters) {
      const csv = toCsv([['Name', 'Meal', 'Notes'], ['Ari Sample', value, value]]);
      const fields = parseDelimited(csv)[1];
      expect(fields[1]).toBe("'" + value);
      expect(fields[2]).toBe("'" + value);
    }
    const notes = 'Quiet; area, "window"\r\nCheck\twith kitchen';
    expect(parseGuests(toCsv([['Name', 'Meal', 'Notes'], ['Ari Sample', 'Fish', notes]]))[0].notes).toBe(notes);
  });
  it('escapes html', () => { expect(escapeHtml('<b x="1">&')).toBe('&lt;b x=&quot;1&quot;&gt;&amp;'); });
  it('normalizeChart drops junk and dangling references', () => {
    const c = normalizeChart({ mode: 'nope', guests: [{ id: 'a', name: 'A' }, { id: 'b', name: '' }], tables: [{ id: 't', seats: 99 }], seat: { a: 't', b: 't', z: 't' }, rules: [{ type: 'apart', a: 'a', b: 'zz' }], locked: ['a', 'q'] });
    expect(c.mode).toBe('wedding'); expect(c.guests).toHaveLength(1); expect(c.tables[0].seats).toBe(20);
    expect(c.seat).toEqual({ a: 't' }); expect(c.rules).toEqual([]); expect(c.locked).toEqual(['a']);
  });
  it('layouts produce enough seats without overlapping', () => {
    for (const k of ['rows', 'pairs', 'pods', 'ushape'] as const) {
      const ts = classroomLayout(k, 25);
      expect(ts.reduce((s, x) => s + x.seats, 0)).toBeGreaterThanOrEqual(25);
      for (const a of ts) for (const b of ts) if (a !== b) {
        const A = tableBox(a), B = tableBox(b);
        expect(a.x < b.x + B.w && b.x < a.x + A.w && a.y < b.y + B.h && b.y < a.y + A.h).toBe(false);
      }
    }
    expect(weddingLayout(100, 8).reduce((s, x) => s + x.seats, 0)).toBeGreaterThanOrEqual(100);
  });
});
