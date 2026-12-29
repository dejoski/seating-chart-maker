import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { chart, g, t } from './helpers';
import { needsChartUnicode } from '../src/lib/chart-unicode-policy';
import { makeChartUnicodePack } from '../src/lib/chart-unicode';
import { chartPdf } from '../src/lib/pdf';
import { pdfTextWarning } from '../src/lib/pdf-text-preflight';
const pack = () => makeChartUnicodePack(
  readFileSync(new URL('../src/assets/fonts/NotoSans-Regular.ttf', import.meta.url)),
  readFileSync(new URL('../src/assets/fonts/NotoSans-Bold.ttf', import.meta.url))
);
describe('Chart-only optional PDF fonts', () => {
  it('keeps plain Latin-1 and unsupported-only exports on the old path', () => {
    expect(needsChartUnicode(chart([g('José Álvarez')],[t('Table 1',8)]))).toBe(false);
    expect(needsChartUnicode(chart([g('李小明 😊 أمل')],[t('Table 1',8)]))).toBe(false);
    expect(needsChartUnicode(chart([g('Αναστασία')],[t('Table 1',8)]))).toBe(true);
  });
  it('retains legacy preflight on a browser without grapheme segmentation', () => {
    const old = Object.getOwnPropertyDescriptor(Intl, 'Segmenter');
    try {
      Object.defineProperty(Intl, 'Segmenter', {...old, value: undefined});
      const ascii=chart([g('José Álvarez')],[t('Table 1',8)]);
      const nonLatin=chart([g('Ана Иванова')],[t('Table 1',8)]);
      expect(needsChartUnicode(ascii)).toBe(false);
      expect(needsChartUnicode(nonLatin)).toBe(false);
      expect(pdfTextWarning(ascii,'chart')).toBeNull();
      expect(pdfTextWarning(nonLatin,'chart')).toContain('guest/student names: 1');
    } finally { Object.defineProperty(Intl,'Segmenter',old); }
  });
  it('uses the real font cmap and preserves supported graphemes in mixed rows', () => {
    const p=pack();
    for(const text of ['Zoë Šarić','Łukasz Kowalski','Αναστασία Ελένη','Ана Иванова','Đorđe Stajić','Jose\u0301']) {
      expect(p.sanitize(text)).toBe(text.normalize('NFC'));
      expect(p.preserves(text)).toBe(true);
    }
    const value='Ана 李 😊';
    expect(p.preserves(value)).toBe(false);
    expect(p.sanitize(value)).toContain('Ана');
    const c=chart([g('Ана Иванова'),g(value)],[t('Table 1',8)]);
    expect(pdfTextWarning(c,'chart',p.preserves)).toContain('guest/student names: 1');
    expect(pdfTextWarning(c,'escort')).toContain('guest/student names: 2');
  });
  it('creates actual subset embedded PDF with supported names and keeps legacy path unchanged', async () => {
    const c=chart([g('Ана Иванова'),g('Zoë Šarić')],[t('Table 1',8)],{title:'Αναστασία',seat:{'Ана Иванова':'Table 1','Zoë Šarić':'Table 1'}});
    const bytes=await chartPdf(c,{unicodePack:pack()});
    const doc=await PDFDocument.load(bytes);
    expect(doc.getTitle()).toBe('Αναστασία');
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(bytes.length).toBeGreaterThan((await chartPdf(c)).length);
    const standard=chart([g('José Álvarez')],[t('Table 1',8)]);
    const legacy=await PDFDocument.load(await chartPdf(standard));
    const same=await PDFDocument.load(await chartPdf(standard,{unicodePack:pack()}));
    expect(same.getPageCount()).toBe(legacy.getPageCount());
    expect(same.getTitle()).toBe(legacy.getTitle());
  });
});
