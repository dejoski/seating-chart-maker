import type { Chart } from './model';
import { guestsAt, unseated } from './model';
import { tableBox, roomSize } from './layouts';
import { pdfSafe, sortName } from './text';

export const FOOTER = 'Made with the free Seating Chart Maker';

/** Free export: floor plan + by-table list + A–Z "find your seat" list. Letter size. */
export async function chartPdf(chart: Chart, opts: { footer?: boolean } = {}): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(chart.title || 'Seating chart'));
  doc.setProducer('Seating Chart Maker');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const footer = opts.footer !== false;
  const title = pdfSafe(chart.title || 'Seating chart');
  const W = 792, H = 612, M = 36; // landscape letter

  // Page 1: floor plan scaled to fit
  const p1 = doc.addPage([W, H]);
  p1.drawText(title, { x: M, y: H - M - 6, size: 18, font: bold });
  const room = roomSize(chart.tables);
  const scale = Math.min((W - 2 * M) / room.w, (H - 2 * M - 50) / room.h, 1);
  const top = H - M - 30;
  for (const t of chart.tables) {
    const b = tableBox(t);
    const x = M + t.x * scale, y = top - (t.y + b.h) * scale, w = b.w * scale, h = b.h * scale;
    if (t.shape === 'round') p1.drawEllipse({ x: x + w / 2, y: y + h / 2, xScale: w / 2, yScale: h / 2, borderColor: rgb(0.3, 0.3, 0.35), borderWidth: 1 });
    else p1.drawRectangle({ x, y, width: w, height: h, borderColor: rgb(0.3, 0.3, 0.35), borderWidth: 1 });
    const fs = Math.max(4, Math.min(9, 10 * scale));
    p1.drawText(pdfSafe(t.name), { x: x + 4, y: y + h - fs - 3, size: fs, font: bold });
    guestsAt(chart, t.id).forEach((g, i) => {
      const ly = y + h - (i + 2) * (fs + 2) - 3;
      if (ly > y) p1.drawText(pdfSafe(g.name).slice(0, 28), { x: x + 4, y: ly, size: fs * 0.9, font });
    });
  }
  const pages = [p1];

  // List pages: preserve complete guest / table text at readable 10 pt size.
  const groups: { heading: string; rows: string[]; gapBefore?: boolean }[] = [];
  for (const t of chart.tables) {
    const gs = guestsAt(chart, t.id);
    groups.push({ heading: `${t.name} (${gs.length}/${t.seats})`, rows: gs.map((g) => g.name + (g.meal ? ' - ' + g.meal : '')) });
  }
  const un = unseated(chart);
  if (un.length) groups.push({ heading: 'Not seated yet', rows: un.map((g) => g.name) });
  const tn = new Map(chart.tables.map((t) => [t.id, t.name]));
  groups.push({
    heading: 'Find your seat (A-Z)', gapBefore: true,
    rows: [...chart.guests].sort((a, b) => sortName(a.name).localeCompare(sortName(b.name)))
      .map((g) => `${g.name} ... ${tn.get(chart.seat[g.id]) ?? '-'}`),
  });

  const PW = 612, PH = 792, lh = 14, size = 10, colW = (PW - 2 * M) / 2;
  const topY = PH - M - 10, bottomY = M + 24, columnGap = 12, hanging = 8;
  const capacity = Math.floor((topY - bottomY) / lh) + 1;
  let page = doc.addPage([PW, PH]); pages.push(page);
  let col = 0, y = topY;
  const nextColumn = () => {
    if (col === 0) col = 1;
    else { page = doc.addPage([PW, PH]); pages.push(page); col = 0; }
    y = topY;
  };
  const available = () => y < bottomY ? 0 : Math.floor((y - bottomY) / lh) + 1;

  // Measure the actual embedded font, not character count. Break at spaces
  // when possible, or within a long token without dropping any characters.
  const wrap = (value: string, useBold: boolean, indent: number): string[] => {
    const face = useBold ? bold : font;
    const width = colW - columnGap - indent - hanging;
    const lines: string[] = [];
    let rest = pdfSafe(value);
    while (rest.length) {
      let end = 1;
      while (end < rest.length && face.widthOfTextAtSize(rest.slice(0, end + 1), size) <= width) end++;
      if (end < rest.length) {
        const space = rest.lastIndexOf(' ', end);
        if (space > 0) end = space;
      }
      lines.push(rest.slice(0, end).trimEnd());
      rest = rest.slice(end).trimStart();
    }
    return lines.length ? lines : [''];
  };
  const drawRow = (lines: string[], useBold: boolean, indent: number, keepTogether = true) => {
    // All ordinary rows fit in a full column; move the whole row if needed.
    // An exceptionally oversized row can continue instead of losing text.
    if (keepTogether && lines.length <= capacity && lines.length > available()) nextColumn();
    lines.forEach((line, i) => {
      if (!available()) nextColumn();
      if (line) page.drawText(line, { x: M + col * colW + indent + (i ? hanging : 0), y, size, font: useBold ? bold : font });
      y -= lh;
    });
  };

  for (const group of groups) {
    const heading = wrap(group.heading, true, 0);
    const rows = group.rows.map((r) => wrap(r, false, 8));
    const first = rows[0];
    const keep = heading.length + (first?.length ?? 0);
    let gap = group.gapBefore && y !== topY ? 1 : 0;
    // Keep a heading with its first complete row whenever the pair fits.
    // If it cannot fit in an entire column, keep at least the start together.
    const needed = keep <= capacity ? keep : Math.min(capacity, heading.length + (first ? 1 : 0));
    if (available() < needed + gap) { nextColumn(); gap = 0; }
    if (gap) y -= lh;
    drawRow(heading, true, 0, false);
    if (first) drawRow(first, false, 8, false);
    for (const row of rows.slice(1)) drawRow(row, false, 8);
  }
  if (footer) for (const p of pages) p.drawText(FOOTER, { x: M, y: 16, size: 8, font, color: rgb(0.45, 0.45, 0.5) });
  return doc.save();
}
