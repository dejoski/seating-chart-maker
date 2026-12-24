import { describe, it, expect } from 'vitest';
import { analyticsPage, createAnalytics, type AnalyticsEvent } from '../src/lib/analytics';

const origin = 'https://dejoski.github.io';
const pathname = '/seating-chart-maker/';
const loc = { origin, pathname, search: '', hash: '' };

function mock(pref?: string) {
  const map = new Map<string,string>();
  if (pref) map.set('scm.ga4.consent.v1', pref);
  const scripts: unknown[] = [];
  const win = { location: { ...loc }, dataLayer: [] as IArguments[], 'ga-disable-G-FHW56S59GV': false };
  const doc = { referrer: '', cookie: '', createElement: () => ({}), head: { appendChild: (s: unknown) => scripts.push(s) } };
  const storage = { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => map.set(key,value) };
  const ctl = createAnalytics(win as unknown as Parameters<typeof createAnalytics>[0], doc as unknown as Document, storage as unknown as Storage);
  const calls = () => win.dataLayer.map(v => Array.from(v));
  const events = () => calls().filter(c => c[0]==='event');
  return { ctl, scripts, win, calls, events };
}
describe('dedicated analytics privacy and event semantics', () => {
  it('never loads the tag or queues a measurement before consent or when declined', () => {
    const { ctl, scripts, calls } = mock();
    ctl.start(); ctl.record('scm_export_pdf'); ctl.setChoice('deny'); ctl.start();
    expect(scripts).toHaveLength(0); expect(calls()).toHaveLength(0);
    const prior = mock('deny'); prior.ctl.start(); expect(prior.scripts).toHaveLength(0);
  });
  it('opts in once, explicitly disables auto/ad features, permits only safe events and fields', () => {
    const { ctl, scripts, calls, events } = mock();
    ctl.setChoice('allow'); ctl.start(); ctl.record('scm_export_pdf'); ctl.record('scm_export_png');
    ctl.record('guest_name' as AnalyticsEvent); ctl.record('notify_email' as AnalyticsEvent);
    expect(scripts).toHaveLength(1);
    expect(events().map(c=>c[1])).toEqual(['page_view','scm_export_pdf','scm_export_png']);
    expect(calls().find(c=>c[0]==='config')?.[2]).toMatchObject({send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false});
    for (const e of events()) expect(Object.keys(e[2]).sort()).toEqual(['page_location','page_referrer','page_title','send_to']);
    const prior = mock('allow'); prior.ctl.start(); expect(prior.scripts).toHaveLength(1);
  });
  it('rejects secret and unknown paths or private referrers and disables on withdrawal', () => {
    for(const l of [{...loc,search:'?unlock=abc'},{...loc,hash:'#guest'},{...loc,pathname:pathname+'unlock/'},{...loc,pathname:pathname+'alice@example.com'},{...loc,origin:'https://example.com'}])
      expect(analyticsPage(l,'')).toBeNull();
    for(const r of ['https://google.com/?name=alice','https://example.com/private','https://dejoski.github.io/seating-chart-maker/?email=a@b.com'])
      expect(analyticsPage(loc,r)).toBeNull();
    expect(analyticsPage(loc,'https://www.google.com/')?.page_referrer).toBe('https://www.google.com/');
    const { ctl, win, events } = mock('allow'); ctl.start(); ctl.setChoice('deny');
    const before = events().length; ctl.record('scm_export_pdf');
    expect(events()).toHaveLength(before); expect(win['ga-disable-G-FHW56S59GV']).toBe(true);
  });
});
