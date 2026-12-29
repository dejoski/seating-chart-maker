import type { Chart } from './model';
import { guestsAt, unseated } from './model';
import { tableBox, roomSize } from './layouts';
import { pdfSafe, sortName } from './text';
import type { ChartUnicodePack } from './chart-unicode';
import { chartStrings, graphemes } from './chart-unicode-policy';

export const FOOTER = 'Made with the free Seating Chart Maker';

/** Free export: floor plan + by-table list + A–Z "find your seat" list. Letter size. */
export async function chartPdf(chart: Chart, opts: { footer?: boolean; unicodePack?: ChartUnicodePack } = {}): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setProducer('Seating Chart Maker');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const footer = opts.footer !== false;
  const pack = opts.unicodePack;
  let custom: { regular: typeof font; bold: typeof bold } | undefined;
  if (pack && chartStrings(chart).some(value => pdfSafe(pack.sanitize(value)) !== pack.sanitize(value))) {
    doc.registerFontkit(pack.fontkit);
    custom = { regular: await doc.embedFont(pack.regular, { subset: true }), bold: await doc.embedFont(pack.bold, { subset: true }) };
  }
  const choose = (raw: string, useBold: boolean) => {
    const text = pack ? pack.sanitize(raw) : pdfSafe(raw);
    const face = custom && pdfSafe(text) !== text ? (useBold ? custom.bold : custom.regular) : (useBold ? bold : font);
    return { text, face };
  };
  const titleChoice = choose(chart.title || 'Seating chart', true);
  const title = titleChoice.text;
  doc.setTitle(title);
  const W = 792, H = 612, M = 36; // landscape letter

  // Page 1: floor plan scaled to fit
  const p1 = doc.addPage([W, H]);
  p1.drawText(title, { x: M, y: H - M - 6, size: 18, font: titleChoice.face });
  const room = roomSize(chart.tables);
  const scale = Math.min((W - 2 * M) / room.w, (H - 2 * M - 50) / room.h, 1);
  const top = H - M - 30;
  for (const t of chart.tables) {
    const b = tableBox(t);
    const x = M + t.x * scale, y = top - (t.y + b.h) * scale, w = b.w * scale, h = b.h * scale;
    if (t.shape === 'round') p1.drawEllipse({ x: x + w / 2, y: y + h / 2, xScale: w / 2, yScale: h / 2, borderColor: rgb(0.3, 0.3, 0.35), borderWidth: 1 });
    else p1.drawRectangle({ x, y, width: w, height: h, borderColor: rgb(0.3, 0.3, 0.35), borderWidth: 1 });
    const fs = Math.max(4, Math.min(9, 10 * scale));
    // Keep map labels inside the table, using the embedded font's actual
    // width. The list pages below remain the complete name lookup.
    const drawMapLabel = (value: string, baseline: number, size: number, face: typeof font) => {
      // Conservative vertical bounds for the standard Helvetica faces.
      const lower = baseline - size * 0.3, upper = baseline + size * 1.1;
      if (lower < y + 1 || upper > y + h - 1) return;
      let left = x + 4, right = x + w - 4;
      if (t.shape === 'round') {
        // The chord at the furthest text edge is the narrowest safe width.
        const ry = h / 2 - 1, rx = w / 2 - 1;
        if (ry <= 0 || rx <= 0) return;
        const d = Math.max(Math.abs(lower - (y + h / 2)), Math.abs(upper - (y + h / 2)));
        if (d >= ry) return;
        const half = rx * Math.sqrt(1 - (d / ry) ** 2);
        left = x + w / 2 - half + 2;
        right = x + w / 2 + half - 2;
      }
      const width = right - left;
      const chosen = choose(value, face === bold);
      face = chosen.face;
      let text = chosen.text;
      if (!text || width <= 0) return;
      if (face.widthOfTextAtSize(text, size) > width) {
        const marker = '...';
        if (face.widthOfTextAtSize(marker, size) > width) return;
        const units = face === font || face === bold ? text.split('') : graphemes(text);
        let end = units.length;
        while (end > 0 && face.widthOfTextAtSize(units.slice(0, end).join('').trimEnd() + marker, size) > width) end--;
        text = units.slice(0, end).join('').trimEnd() + marker;
      }
      const start = t.shape === 'round' ? (left + right - face.widthOfTextAtSize(text, size)) / 2 : left;
      p1.drawText(text, { x: start, y: baseline, size, font: face });
    };
    const gs = guestsAt(chart, t.id);
    const step = fs + 2;
    // Centre the visible stack in an ellipse rather than squeezing its
    // heading against the narrow top edge. Very small maps may still omit
    // rows that have no room; the full list pages are always available.
    const roundRows = Math.min(gs.length + 1, Math.max(1, Math.floor((h - fs * 1.4 - 6) / step) + 1));
    const headingY = t.shape === 'round'
      ? y + h / 2 + (roundRows - 1) * step / 2 - fs * 0.4
      : y + h - fs - 3;
    drawMapLabel(t.name, headingY, fs, bold);
    gs.forEach((g, i) => {
      if (t.shape === 'round' && i + 1 >= roundRows) return;
      const ly = t.shape === 'round' ? headingY - (i + 1) * step : y + h - (i + 2) * step - 3;
      drawMapLabel(g.name, ly, fs * 0.9, font);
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
  type Wrapped = { lines: string[]; face: typeof font };
  const wrap = (value: string, useBold: boolean, indent: number): Wrapped => {
    const chosen = choose(value, useBold);
    const face = chosen.face;
    const width = colW - columnGap - indent - hanging;
    const lines: string[] = [];
    let rest = chosen.text;
    while (rest.length) {
      const units = face === font || face === bold ? rest.split('') : graphemes(rest);
      let end = 1;
      while (end < units.length && face.widthOfTextAtSize(units.slice(0, end + 1).join(''), size) <= width) end++;
      if (end < units.length) {
        const space = units.lastIndexOf(' ', end);
        if (space > 0) end = space;
      }
      lines.push(units.slice(0, end).join('').trimEnd());
      rest = units.slice(end).join('').trimStart();
    }
    return { lines: lines.length ? lines : [''], face };
  };
  const drawRow = ({ lines, face }: Wrapped, _useBold: boolean, indent: number, keepTogether = true) => {
    // All ordinary rows fit in a full column; move the whole row if needed.
    // An exceptionally oversized row can continue instead of losing text.
    if (keepTogether && lines.length <= capacity && lines.length > available()) nextColumn();
    lines.forEach((line, i) => {
      if (!available()) nextColumn();
      if (line) page.drawText(line, { x: M + col * colW + indent + (i ? hanging : 0), y, size, font: face });
      y -= lh;
    });
  };

  for (const group of groups) {
    const heading = wrap(group.heading, true, 0);
    const rows = group.rows.map((r) => wrap(r, false, 8));
    const first = rows[0];
    const keep = heading.lines.length + (first?.lines.length ?? 0);
    let gap = group.gapBefore && y !== topY ? 1 : 0;
    // Keep a heading with its first complete row whenever the pair fits.
    // If it cannot fit in an entire column, keep at least the start together.
    const needed = keep <= capacity ? keep : Math.min(capacity, heading.lines.length + (first ? 1 : 0));
    if (available() < needed + gap) { nextColumn(); gap = 0; }
    if (gap) y -= lh;
    drawRow(heading, true, 0, false);
    if (first) drawRow(first, false, 8, false);
    for (const row of rows.slice(1)) drawRow(row, false, 8);
  }
  if (footer) for (const p of pages) p.drawText(FOOTER, { x: M, y: 16, size: 8, font, color: rgb(0.45, 0.45, 0.5) });
  return doc.save();
}
