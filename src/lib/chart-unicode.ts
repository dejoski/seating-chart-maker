// Lazy module: never imported by initial page or standards-only export.
import type { PDFDocument } from 'pdf-lib';
import { create, registerFormat, type Font } from 'fontkit/core';
import { TTFFont } from 'fontkit/formats/TTFFont';
import regularUrl from '../assets/fonts/NotoSans-Regular.ttf?url';
import boldUrl from '../assets/fonts/NotoSans-Bold.ttf?url';
import { pdfSafe } from './text';
import { graphemes, scriptAllowed } from './chart-unicode-policy';

registerFormat(TTFFont);
type PdfFontkit = Parameters<PDFDocument['registerFontkit']>[0];
type Callback = (value?: any) => void; // legacy pdf-lib stream interface only
/** Bridge official fontkit v3 synchronous subset encode to pdf-lib 1.17's stream API. */
export const pdfFontkit = {
  create(bytes: Uint8Array) {
    const font = create(bytes) as Font;
    const original = font.createSubset.bind(font);
    font.createSubset = () => {
      const subset = original();
      return Object.assign(subset, {
        encodeStream() {
          const callbacks: Record<string, Callback> = {};
          const stream = { on(name: string, cb: Callback) { callbacks[name] = cb; return stream; } };
          queueMicrotask(() => {
            try { callbacks.data?.(subset.encode()); callbacks.end?.(); }
            catch (err) { callbacks.error?.(err); }
          });
          return stream;
        },
      });
    };
    return font;
  },
} as unknown as PdfFontkit;

export interface ChartUnicodePack {
  regular: Uint8Array;
  bold: Uint8Array;
  fontkit: PdfFontkit;
  sanitize(raw: string): string;
  preserves(raw: string): boolean;
}

/** Actual cmap intersection, not inferred coverage by script. Preserve supported characters even in a mixed unsupported row. */
export function makeChartUnicodePack(regular: Uint8Array, bold: Uint8Array): ChartUnicodePack {
  const r = new Set((create(regular) as Font).characterSet);
  const b = new Set((create(bold) as Font).characterSet);
  const sanitize = (raw: string) => graphemes(raw).map(g => {
    if (pdfSafe(g) === g) return g; // exact old ASCII/Latin-1 route
    const n = g.normalize('NFC');
    return scriptAllowed(n) && [...n].every(c => r.has(c.codePointAt(0)!) && b.has(c.codePointAt(0)!)) ? n : pdfSafe(g);
  }).join('');
  return { regular, bold, fontkit: pdfFontkit, sanitize, preserves: raw => sanitize(raw) === raw.normalize('NFC') };
}
async function fetchFont(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('PDF font asset unavailable');
  return new Uint8Array(await res.arrayBuffer());
}
let cached: Promise<ChartUnicodePack> | undefined;
export function loadChartUnicodePack(): Promise<ChartUnicodePack> {
  return cached ??= Promise.all([fetchFont(regularUrl), fetchFont(boldUrl)])
    .then(([r,b]) => makeChartUnicodePack(r,b))
    .catch(e => { cached = undefined; throw e; });
}
