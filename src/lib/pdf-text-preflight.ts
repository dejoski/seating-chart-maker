import type { Chart } from './model';
import { pdfSafe } from './text';

export type PdfExportKind = 'chart' | 'sign' | 'escort' | 'numbers' | 'caterer' | 'tents' | 'subplan';
type Field = 'guest/student names' | 'table names' | 'meal fields' | 'note fields' | 'chart title';

/** Count actual PDF-character substitutions before an export. No chart text leaves the browser. */
export function pdfTextWarning(chart: Chart, kind: PdfExportKind, preserves: (value: string) => boolean = value => pdfSafe(value) === value): string | null {
  const ids = new Set(chart.tables.map(t => t.id));
  const seated = chart.guests.filter(g => ids.has(chart.seat[g.id]));
  const occupied = new Set(seated.map(g => chart.seat[g.id]));
  const counts = new Map<Field, number>();
  const check = (field: Field, raw: string, wrapped = false) => {
    // The current note-preservation exports explicitly support line breaks.
    const value = wrapped ? raw.replace(/\r\n|\r|\n/g, '') : raw;
    if (!preserves(value)) counts.set(field, (counts.get(field) ?? 0) + 1);
  };
  if (kind === 'chart' || kind === 'sign' || kind === 'caterer' || kind === 'subplan')
    check('chart title', chart.title, kind === 'caterer');
  if (kind === 'chart' || kind === 'numbers' || kind === 'caterer' || kind === 'sign' || kind === 'escort')
    for (const table of chart.tables)
      if ((kind !== 'sign' && kind !== 'escort') || occupied.has(table.id))
        check('table names', table.name, kind === 'caterer');
  if (kind !== 'numbers')
    for (const g of kind === 'sign' || kind === 'caterer' ? seated : chart.guests)
      check('guest/student names', g.name, kind === 'caterer' || kind === 'subplan');
  if (kind === 'chart' || kind === 'escort' || kind === 'caterer')
    for (const g of kind === 'escort' ? chart.guests : seated)
      check('meal fields', g.meal, kind === 'caterer');
  if (kind === 'caterer' || kind === 'subplan')
    for (const g of kind === 'caterer' ? seated : chart.guests)
      check('note fields', g.notes, true);
  if (!counts.size) return null;
  const fields = [...counts].map(([field, n]) => field + ': ' + n).join(', ');
  return 'Some characters in this PDF will not keep their original spelling with the current PDF fonts. They may become question marks (?) or lose accents.\n\nAffected: ' + fields + '.\n\nYour chart stays unchanged. Cancel to use the CSV/backup with original text, or choose OK to continue with the altered PDF.';
}

export function confirmPdfExport(chart: Chart, kind: PdfExportKind, ask: (message: string) => boolean, preserves?: (value: string) => boolean): boolean {
  const warning = pdfTextWarning(chart, kind, preserves);
  return warning === null || ask(warning);
}
