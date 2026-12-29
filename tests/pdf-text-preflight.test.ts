import { describe, it, expect, vi } from 'vitest';
import { chart, g, t } from './helpers';
import { pdfTextWarning, confirmPdfExport, type PdfExportKind } from '../src/lib/pdf-text-preflight';
import { pdfSafe } from '../src/lib/text';
import { needsChartUnicode } from '../src/lib/chart-unicode-policy';
import type { Chart } from '../src/lib/model';
import * as printkit from '../src/lib/printkit';
import { chartPdf } from '../src/lib/pdf';
import { PDFArray, PDFDocument, PDFRawStream } from 'pdf-lib';
import mainSource from '../src/main.ts?raw';
const kinds: PdfExportKind[] = ['chart','sign','escort','numbers','caterer','tents','subplan'];
describe('PDF character preflight', () => {
  it('retains Latin-1 and literal question marks without prompting', () => {
    const c=chart([g('José Álvarez'),g('Zoë'),g('Question? Mark')],[t('Table 1',8)]);
    for (const kind of kinds) {
      const ask=vi.fn(()=>false);
      expect(confirmPdfExport(c,kind,ask)).toBe(true);
      expect(ask).not.toHaveBeenCalled();
    }
  });
  it('warns for every name-bearing export but not table number-only export', () => {
    const names=['李小明','Ана Иванова','أمل حسن','नाम शर्मा','山田花子','김민지','Ελένη','Zoë Šarić'];
    const gs=names.map(n=>g(n));const c=chart(gs,[t('Table 1',8)],{seat:Object.fromEntries(gs.map(x=>[x.id,'Table 1']))});
    expect(pdfSafe(names[0])).toBe('???');
    for(const kind of kinds) {
      const msg=pdfTextWarning(c,kind);
      if(kind==='numbers') expect(msg).toBeNull();
      else { expect(msg).toContain('guest/student names: 8');for(const n of names)expect(msg).not.toContain(n); }
    }
  });
  it('warns on printed table names only', () => {
    const c=chart([g('Avery')],[{...t('t',1),name:'東区'}],{seat:{Avery:'t'}});
    for(const kind of ['chart','sign','escort','numbers','caterer'] as const) expect(pdfTextWarning(c,kind)).toContain('table names: 1');
    for(const kind of ['tents','subplan'] as const) expect(pdfTextWarning(c,kind)).toBeNull();
  });
  it('unseated names not printed by sign or caterer are not warned there', () => {
    const c=chart([g('李小明')],[t('Table 1',8)]);
    expect(pdfTextWarning(c,'sign')).toBeNull();expect(pdfTextWarning(c,'caterer')).toBeNull();
    expect(pdfTextWarning(c,'chart')).toContain('guest/student names: 1');
    expect(pdfTextWarning(c,'escort')).toContain('guest/student names: 1');
  });
  it('checks notes only on the actual note-bearing PDFs and ignores preserved line breaks', () => {
    const c=chart([g('Avery',{notes:'Safe\r\nline\nend'})],[t('Table 1',8)],{seat:{Avery:'Table 1'}});
    expect(pdfTextWarning(c,'caterer')).toBeNull();expect(pdfTextWarning(c,'subplan')).toBeNull();
    c.guests[0].notes='Safe\n第二行';
    expect(pdfTextWarning(c,'caterer')).toContain('note fields: 1');expect(pdfTextWarning(c,'subplan')).toContain('note fields: 1');
    for(const kind of ['chart','sign','escort','numbers','tents'] as const) expect(pdfTextWarning(c,kind)).toBeNull();
  });
  it('checks meal and title fields only in exports including them', () => {
    const c=chart([g('Avery',{meal:'素食'})],[t('Table 1',8)],{seat:{Avery:'Table 1'},title:'婚礼'});
    expect(pdfTextWarning(c,'chart')).toContain('meal fields: 1');
    expect(pdfTextWarning(c,'escort')).toContain('meal fields: 1');
    expect(pdfTextWarning(c,'caterer')).toContain('meal fields: 1');
    expect(pdfTextWarning(c,'sign')).toContain('chart title: 1');
    expect(pdfTextWarning(c,'subplan')).toContain('chart title: 1');
    expect(pdfTextWarning(c,'numbers')).toBeNull();expect(pdfTextWarning(c,'tents')).toBeNull();
  });
  it('only explicit confirmation permits a lossy export; chart remains unchanged', () => {
    const c=chart([g('李小明')],[t('Table 1',8)]);const before=JSON.stringify(c);
    const deny=vi.fn(()=>false),allow=vi.fn(()=>true);
    expect(confirmPdfExport(c,'chart',deny)).toBe(false);expect(deny).toHaveBeenCalledTimes(1);
    expect(confirmPdfExport(c,'chart',allow)).toBe(true);expect(allow).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(c)).toBe(before);
  });
});

// Replay the real source handlers with synthetic inputs; never run analytics/download APIs.
async function invokePdf(c: Chart, kind: PdfExportKind, allow: boolean, unlocked = true) {
  const start = mainSource.indexOf('    if (d.kit) {');
  const end = mainSource.indexOf('    if (d.free || d.buy)', start);
  const normal = mainSource.match(/case 'pdf': \{[^\n]+\}/)?.[0];
  if (start < 0 || end < 0 || !normal) throw new Error('PDF handler structure changed; update this regression harness.');
  const kit = mainSource.slice(start, end)
    .replace('(id: string)', '(id)').replace('<HTMLSelectElement>', '')
    .replace('const run: Record<string, () => Promise<Uint8Array>>', 'const run')
    .replace(' as never', '').replace(' as PdfExportKind', '').replace(/ as BlobPart/g, '');
  const ordinary = normal.replace("await import('./lib/pdf')", 'await loadPdf()').replace(' as BlobPart', '');
  const records: { name: string; data: Uint8Array; type: string; event: string }[] = [];
  const prompts: string[] = [];
  let generated = 0, imports = 0;
  const generator = new Proxy(printkit, { get(target, key) {
    const value = Reflect.get(target, key);
    return typeof value === 'function' ? (...args: unknown[]) => { generated++; return value(...args); } : value;
  } });
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const run = new AsyncFunction('d','chart','printkit','el','isUnlocked','confirm','confirmPdfExport','needsChartUnicode','loadPdf','download','fname','id',
    kit + "\n switch(id==='chart'?'pdf':'none'){" + ordinary + "}");
  await run(kind === 'chart' ? {} : { kit: kind }, c, generator,
    { querySelector: (selector: string) => ({value: selector === '#kSize' ? '11x17' : selector === '#kOrder' ? 'alpha' : '0'}) },
    () => unlocked, (message: string) => { prompts.push(message); return allow; }, confirmPdfExport, needsChartUnicode,
    async () => { imports++; return { chartPdf: (input: Chart) => { generated++; return chartPdf(input); } }; },
    (name: string, data: Uint8Array, type: string, event: string) => records.push({name,data,type,event}), (ext: string) => 'sample.' + ext, kind);
  return { records, prompts, generated, imports };
}
function directPdf(c: Chart, kind: PdfExportKind) {
  switch (kind) {
    case 'chart': return chartPdf(c);
    case 'sign': return printkit.seatingSign(c, { size: '11x17', design: 0, order: 'alpha' });
    case 'escort': return printkit.escortCards(c, 0);
    case 'numbers': return printkit.tableNumbers(c, 0);
    case 'caterer': return printkit.catererSheet(c);
    case 'tents': return printkit.nameTents(c, 0);
    case 'subplan': return printkit.subPlan(c);
  }
}
async function pageContents(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return doc.getPages().map(page => {
    const raw = page.node.Contents();
    const streams = raw instanceof PDFArray ? Array.from({length: raw.size()}, (_, i) => doc.context.lookup(raw.get(i))) : [raw];
    return { size: page.getSize(), streams: streams.map(s => {
      if (!(s instanceof PDFRawStream)) throw new Error('Expected a persisted PDF page content stream');
      return Array.from(s.getContents());
    }) };
  });
}

describe('PDF export handler integrity', () => {
  it('cancels every lossy export before generation/import/download/event and accepts the unmodified PDF output', async () => {
    const c = chart([g('李小明',{meal:'素食',notes:'أمل'})], [{...t('t',8),name:'東区'}], {title:'婚礼',seat:{'李小明':'t'}});
    const before = JSON.stringify(c);
    for (const kind of kinds) {
      const denied = await invokePdf(c,kind,false);
      expect(denied.prompts).toHaveLength(1);
      for (const secret of ['李小明','素食','أمل','東区','婚礼']) expect(denied.prompts[0]).not.toContain(secret);
      expect(denied.generated).toBe(0); expect(denied.imports).toBe(0); expect(denied.records).toEqual([]);
      const accepted = await invokePdf(c,kind,true);
      expect(accepted.prompts).toHaveLength(1); expect(accepted.generated).toBe(1); expect(accepted.records).toHaveLength(1);
      expect(accepted.records[0].type).toBe('application/pdf');
      expect(accepted.records[0].event).toBe(kind === 'chart' ? 'scm_export_pdf' : 'scm_addon_export');
      expect(await pageContents(accepted.records[0].data)).toEqual(await pageContents(await directPdf(c,kind)));
      expect(JSON.stringify(c)).toBe(before);
      if (kind !== 'chart') {
        const locked = await invokePdf(c,kind,true,false);
        expect(locked.prompts).toEqual([]); expect(locked.generated).toBe(0); expect(locked.records).toEqual([]);
      }
    }
  });
  it('ordinary Latin-1 exports generate normally even when the confirmation stub would reject', async () => {
    const c = chart([g('José Álvarez',{meal:'Fish',notes:'Safe\nline'})],[t('Table 1',8)],{seat:{'José Álvarez':'Table 1'},title:'Example'});
    for (const kind of kinds) {
      const r = await invokePdf(c,kind,false);
      expect(r.prompts).toEqual([]); expect(r.generated).toBe(1); expect(r.records).toHaveLength(1);
      expect(r.records[0].event).toBe(kind === 'chart' ? 'scm_export_pdf' : 'scm_addon_export');
    }
  });
});
