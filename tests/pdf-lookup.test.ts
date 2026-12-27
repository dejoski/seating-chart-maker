import { describe, it } from 'vitest';
import { PDFDocument, PDFArray, PDFRawStream, decodePDFRawStream, StandardFonts } from 'pdf-lib';
import type { Chart, Guest, Table } from '../src/lib/model';
import { chartPdf, FOOTER } from '../src/lib/pdf';
import { sortName } from '../src/lib/text';

function check(yes: unknown, message: string): asserts yes { if (!yes) throw new Error(message); }
const guest = (id: string, name: string, meal = ''): Guest => ({ id, name, meal, group: '', notes: '', party: '' });
const table = (id: string, name: string, seats = 8, x = 20, y = 20): Table => ({ id, name, seats, shape: 'round', x, y });
const chart = (guests: Guest[], tables: Table[], seat: Record<string, string>): Chart =>
  ({ v: 1, mode: 'event', title: 'Fictional reception', guests, tables, seat, rules: [], locked: [] });
const compact = (s: string) => s.replace(/\s+/g, '');
const alphabetic = (c: Chart) => [...c.guests].sort((a, b) => sortName(a.name).localeCompare(sortName(b.name)));

type Row = { text: string; bold: boolean; page: number; col: number; y: number };
/** Read actual ASCII text operators from the exported list pages. These
 * fixtures intentionally use printable ASCII to test layout, not encoding. */
async function readList(c: Chart, footer = true) {
  const doc = await PDFDocument.load(await chartPdf(c, { footer }));
  const metrics = await PDFDocument.create();
  const normal = await metrics.embedFont(StandardFonts.Helvetica);
  const boldFace = await metrics.embedFont(StandardFonts.HelveticaBold);
  const rows: Row[] = [];
  let footers = 0;
  for (let i = 1; i < doc.getPageCount(); i++) {
    const p = doc.getPage(i);
    const dim = p.getSize();
    check(dim.width === 612 && dim.height === 792, 'portrait Letter list page');
    const contents = p.node.Contents();
    check(contents instanceof PDFArray, 'expected PDF list contents array');
    for (let j = 0; j < contents.size(); j++) {
      const stream = doc.context.lookup(contents.get(j));
      check(stream instanceof PDFRawStream, 'expected compressed PDF content stream');
      const decoded = new TextDecoder().decode(decodePDFRawStream(stream).decode());
      for (const block of decoded.matchAll(/BT\s+([\s\S]*?)\s+ET/g)) {
        const f = block[1].match(/\/(Helvetica(?:-Bold)?)-[^\s]+ ([\d.]+) Tf/);
        const pos = block[1].match(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/);
        const hex = block[1].match(/<([0-9A-Fa-f]+)> Tj/);
        check(f && pos && hex, 'unrecognized PDF text operator');
        const text = (hex[1].match(/../g) || []).map((b) => String.fromCharCode(parseInt(b, 16))).join('');
        const x = Number(pos[1]), y = Number(pos[2]), size = Number(f[2]), bold = f[1] === 'Helvetica-Bold';
        if (size === 8 && text === FOOTER) { check(x === 36 && y === 16, 'footer moved'); footers++; continue; }
        check(size === 10, 'list text must stay readable at 10 pt');
        const col = x >= 306 ? 1 : 0, start = 36 + col * 270;
        check(y >= 60 && y <= 746, 'text exceeds list vertical bounds');
        check(x + (bold ? boldFace : normal).widthOfTextAtSize(text, size) <= start + 270 - 12 + 0.01, 'text crosses column boundary');
        const firstX = start + (bold ? 0 : 8);
        if (x === firstX || (!bold && x === start)) rows.push({ text, bold, page: i, col, y });
        else {
          const last = rows[rows.length - 1];
          check(x === firstX + 8 && last && last.bold === bold && last.page === i && last.col === col, 'wrapped row split or unidentified');
          last.text += text;
        }
      }
    }
  }
  check(footers === (footer ? doc.getPageCount() - 1 : 0), 'list-page footer count');
  return { rows, pages: doc.getPageCount() };
}
function expected(c: Chart) {
  const rows: { text: string; bold: boolean }[] = [];
  for (const t of c.tables) {
    const gs = c.guests.filter((g) => c.seat[g.id] === t.id);
    rows.push({ text: `${t.name} (${gs.length}/${t.seats})`, bold: true });
    for (const g of gs) rows.push({ text: g.name + (g.meal ? ' - ' + g.meal : ''), bold: false });
  }
  const un = c.guests.filter((g) => !c.tables.some((t) => t.id === c.seat[g.id]));
  if (un.length) {
    rows.push({ text: 'Not seated yet', bold: true });
    for (const g of un) rows.push({ text: g.name, bold: false });
  }
  rows.push({ text: 'Find your seat (A-Z)', bold: true });
  for (const g of alphabetic(c)) rows.push({ text: `${g.name} ... ${c.tables.find((t) => t.id === c.seat[g.id])?.name ?? '-'}`, bold: false });
  return rows;
}
async function verify(c: Chart, footer = true) {
  const out = await readList(c, footer);
  const want = expected(c);
  check(out.rows.length === want.length, 'missing or extra logical rows');
  for (let i = 0; i < want.length; i++) {
    const got = out.rows[i];
    check(got.bold === want[i].bold && compact(got.text) === compact(want[i].text), 'incorrect full text or order at row ' + i);
    if (got.bold && want[i + 1] && !want[i + 1].bold) {
      check(got.page === out.rows[i + 1].page && got.col === out.rows[i + 1].col, 'heading separated from first row');
    }
  }
  return out;
}

describe('free PDF full guest-to-table lookup', () => {
  it('distinguishes similar table names and retains short and unseated rows', async () => {
    for (const n of [12, 13]) {
      const c = chart([guest('a', 'Alexandria Montgomery-Worthington Jr.'), guest('b', 'Jo Park'), guest('u', 'Unseated Example')], [table('t', 'Midnight Terrace Table ' + n)], { a: 't', b: 't' });
      await verify(c);
    }
  });
  it('keeps long unbroken names, meal text, headings and table labels over columns and pages', async () => {
    const gs: Guest[] = [], ts: Table[] = [], seat: Record<string, string> = {};
    for (let i = 0; i < 22; i++) {
      const id = 't' + i;
      const name = i === 0 ? 'Midnight Terrace Table 12' : i === 1 ? 'Midnight Terrace Table 13' :
        i === 2 ? 'WallOfW'.repeat(8) + '12' : i === 3 ? 'WallOfW'.repeat(8) + '13' : 'Fictional Table ' + i;
      ts.push(table(id, name, 8, 20 + i % 5 * 220, 20 + Math.floor(i / 5) * 240));
      for (let j = 0; j < 8; j++) {
        const n = i * 8 + j, gid = 'g' + n;
        const name = n === 16 ? 'W'.repeat(110) + 'UNBROKEN12' : n === 24 ? 'W'.repeat(110) + 'UNBROKEN13' :
          'Fictional Guest ' + String(n).padStart(3, '0') + ' Surname' + String((n * 17) % 177).padStart(3, '0');
        gs.push(guest(gid, name, n === 16 ? 'MealToken' + 'M'.repeat(102) + 'END' : '')); seat[gid] = id;
      }
    }
    gs.push(guest('u', 'U'.repeat(110) + 'UNSEATED'));
    const out = await verify(chart(gs, ts, seat));
    check(out.pages > 3 && out.rows.some((r) => r.col === 1), 'fixture must use both columns and multiple pages');
  });
  it('moves a heading with its first row when only one line remains', async () => {
    const ts: Table[] = [], gs: Guest[] = [], seat: Record<string, string> = {};
    for (const [i, n] of [15, 15, 16, 1].entries()) {
      const id = 'boundary' + i;
      ts.push(table(id, 'Boundary Table ' + i, 20, 20 + i * 220, 20));
      for (let j = 0; j < n; j++) {
        const gid = id + '-' + j; gs.push(guest(gid, 'Guest ' + i + ' ' + j)); seat[gid] = id;
      }
    }
    const out = await verify(chart(gs, ts, seat));
    const h = out.rows.find((r) => r.text.startsWith('Boundary Table 3'));
    check(h && h.page === 1 && h.col === 1 && h.y === 746, 'last-line heading must start next column');
  });
  it('empty list and footer option remain valid', async () => {
    await verify(chart([], [], {}), false);
  });
});
