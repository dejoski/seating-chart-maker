import { describe, it } from 'vitest';
import { PDFDocument, PDFArray, PDFRawStream, decodePDFRawStream, StandardFonts } from 'pdf-lib';
import type { Chart, Guest, Table } from '../src/lib/model';
import { tableBox, roomSize } from '../src/lib/layouts';
import { chartPdf, FOOTER } from '../src/lib/pdf';

function check(yes: unknown, message: string): asserts yes { if (!yes) throw new Error(message); }
const guest = (id: string, name: string): Guest => ({ id, name, group: '', meal: '', notes: '', party: '' });
const table = (id: string, name: string, shape: Table['shape'], x: number, seats=1): Table => ({ id, name, shape, x, y: 20, seats });
const longTable = 'Northwest Window Row - Substitute Teacher Station';
const longGuest = 'Vivienne Montgomery-Williams';
const wide = 'W'.repeat(55) + ' END';
const make = (tables: Table[], guests: Guest[], seat: Record<string,string>): Chart =>
  ({ v: 1, title: 'Fictional diagram', mode: 'classroom', tables, guests, seat, rules: [], locked: [] });
const desks = () => make([table('a',longTable,'desk',20),table('b','Desk 2','desk',162)],
  [guest('g1',longGuest),guest('g2','Jo Park')],{g1:'a',g2:'b'});
const mixed = (scaled: boolean) => make([table('a',wide,'round',20,4),table('b','Table 2','rect',230,2),table('c','Desk 3','desk',scaled?1100:440),{...table('d','Table 4','round',scaled?500:440,2),y:150}],
  [guest('g1',wide),guest('g2','Ada Lee'),guest('g3',longGuest),guest('g4','Jo Park'),guest('g5','Sam'),guest('g6','Mia'),guest('g7','Ari')],{g1:'a',g2:'a',g3:'b',g4:'b',g5:'c',g6:'d',g7:'d'});

async function verifyMap(c: Chart) {
  const pdf = await PDFDocument.load(await chartPdf(c));
  const p = pdf.getPage(0), dim = p.getSize();
  check(dim.width === 792 && dim.height === 612,'landscape Letter');
  const metrics = await PDFDocument.create();
  const normal = await metrics.embedFont(StandardFonts.Helvetica), bold = await metrics.embedFont(StandardFonts.HelveticaBold);
  const contents = p.node.Contents();
  check(contents instanceof PDFArray,'map contents array');
  const rows: {text:string;size:number;x:number;y:number;bold:boolean}[] = [];
  for (let i=0;i<contents.size();i++) {
    const stream=pdf.context.lookup(contents.get(i));
    check(stream instanceof PDFRawStream,'map stream');
    const decoded=new TextDecoder().decode(decodePDFRawStream(stream).decode());
    for (const block of decoded.matchAll(/BT\s+([\s\S]*?)\s+ET/g)) {
      const f=block[1].match(/\/(Helvetica(?:-Bold)?)-[^\s]+ ([\d.]+) Tf/);
      const pos=block[1].match(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/);
      const hex=block[1].match(/<([0-9A-Fa-f]+)> Tj/);
      check(f && pos && hex,'unexpected map operator');
      const text=(hex[1].match(/../g)||[]).map(b=>String.fromCharCode(parseInt(b,16))).join('');
      rows.push({text,size:Number(f[2]),x:Number(pos[1]),y:Number(pos[2]),bold:f[1]==='Helvetica-Bold'});
    }
  }
  check(rows.shift()?.text===c.title && rows.pop()?.text===FOOTER,'map title/footer changed');
  const room=roomSize(c.tables), scale=Math.min(720/room.w,490/room.h,1);
  let index=0, abbreviated=0;
  for(const t of c.tables) {
    const b=tableBox(t), x=36+t.x*scale,y=546-(t.y+b.h)*scale,w=b.w*scale,h=b.h*scale;
    const expected=[t.name,...c.guests.filter(g=>c.seat[g.id]===t.id).map(g=>g.name)];
    for(const [i,value] of expected.entries()) {
      const row=rows[index++];check(row,'map label missing');
      const face=i===0?bold:normal, fs=Math.max(4,Math.min(9,10*scale)), size=i===0?fs:fs*0.9;
      check(row.bold===(i===0) && Math.abs(row.size-size)<0.001,'map font changed');
      const width=face.widthOfTextAtSize(row.text,row.size), lower=row.y-row.size*0.3,upper=row.y+row.size*1.1;
      check(row.x >= x && row.x+width<=x+w+0.001 && lower>=y && upper<=y+h,'map label crosses its table: '+value);
      if(t.shape==='round') {
        for(const a of [row.x,row.x+width]) for(const b of [lower,upper])
          check(((a-x-w/2)/(w/2))**2+((b-y-h/2)/(h/2))**2<=1.0001,'map label crosses ellipse: '+value);
      }
      if(row.text!==value) {
        check(row.text.endsWith('...') && value.startsWith(row.text.slice(0,-3)),'unmarked or wrong abbreviation');
        abbreviated++;
      }
      if(value==='Jo Park'||value==='Ada Lee'||value==='Sam'||value==='Desk 2'||value==='Desk 3'||value==='Table 2'||value==='Table 4'||value==='Mia'||value==='Ari')
        check(row.text===value,'short label changed: '+value);
    }
  }
  check(index===rows.length,'unexpected map label');
  check(abbreviated>0,'fixture must abbreviate a long label');
  return scale;
}
describe('free PDF map label bounds',()=>{
  it('keeps long table and guest labels in adjacent classroom desk boxes', async()=>{check(await verifyMap(desks())===1,'expected unscaled witness');});
  it('contains labels in actual round ellipse and rectangle at normal scale', async()=>{check(await verifyMap(mixed(false))===1,'expected unscaled witness');});
  it('preserves short labels and marked width fit in a scaled mixed layout', async()=>{check(await verifyMap(mixed(true))<1,'expected scaled witness');});
});
