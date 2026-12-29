import type { Chart } from './model';
import { pdfSafe } from './text';

export const graphemes = (s: string): string[] =>
  Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s), x => x.segment);

export function scriptAllowed(s: string): boolean {
  return !/[\p{C}\p{Extended_Pictographic}]/u.test(s) &&
    /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Mark}\p{Script=Common}]*$/u.test(s);
}

export function chartStrings(chart: Chart): string[] {
  const ids = new Set(chart.tables.map(t => t.id));
  return [chart.title, ...chart.tables.map(t=>t.name), ...chart.guests.flatMap(g =>
    [g.name, ...(ids.has(chart.seat[g.id]) ? [g.meal] : [])])];
}

/** Only actual printable candidate characters trigger the optional font chunk. */
export function needsChartUnicode(chart: Chart): boolean {
  // A browser without grapheme segmentation keeps the existing warning/fallback.
  if (typeof Intl.Segmenter !== 'function') return false;
  return chartStrings(chart).some(s => pdfSafe(s) !== s && graphemes(s).some(g => pdfSafe(g) !== g && scriptAllowed(g.normalize('NFC'))));
}
