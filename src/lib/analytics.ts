// Dedicated, opt-in GA4. No chart/user input ever enters an analytics call.
const ID = 'G-FHW56S59GV';
const SITE = 'https://dejoski.github.io';
const BASE = '/seating-chart-maker/';
const CHOICE = 'scm.ga4.consent.v1';
const PREFIX = 'scm_ga4';
const PATHS = new Set(['', 'wedding-seating-chart/', 'classroom-seating-chart/', 'banquet-seating-chart/', 'seating-chart-template/', 'seating-chart-sign-size/', 'seating-chart-with-restrictions/', 'holiday-party-seating-chart/', 'new-years-eve-party-seating-chart/', 'privacy/'].map(p => BASE+p));
const REFERRERS = new Set(['https://www.google.com/', 'https://www.bing.com/', 'https://duckduckgo.com/', 'https://search.yahoo.com/', 'https://search.brave.com/']);
const EVENTS = ['scm_export_pdf','scm_export_png','scm_export_csv','scm_export_backup','scm_template_download','scm_addon_export','scm_buy_intent','scm_free_unlock'] as const;
export type AnalyticsEvent = typeof EVENTS[number];
type Choice = 'allow' | 'deny';
type GAWindow = Window & { dataLayer?: IArguments[]; 'ga-disable-G-FHW56S59GV'?: boolean };
type PageContext = { page_location: string; page_referrer: string; page_title: string };
export function analyticsPage(loc: Pick<Location,'origin'|'pathname'|'search'|'hash'>, referrer: string): PageContext | null {
  if (loc.origin !== SITE || !PATHS.has(loc.pathname) || loc.search || loc.hash) return null;
  // Avoid loading a third-party tag if document.referrer may carry private paths or parameters.
  const safeInternal = [...PATHS].some(p => SITE+p===referrer);
  if (referrer && !safeInternal && !REFERRERS.has(referrer)) return null;
  return { page_location: SITE+loc.pathname, page_referrer: referrer, page_title: loc.pathname===BASE ? 'Seating Chart Maker' : 'Seating Chart Maker: '+loc.pathname.slice(BASE.length,-1) };
}
export function createAnalytics(w: GAWindow, doc: Document, storage: Storage) {
  let choice: Choice | null = null;
  try { const value=storage.getItem(CHOICE); if (value==='allow'||value==='deny') choice=value; } catch { /* default off */ }
  let started=false, pageSent=false;
  const denied = { analytics_storage:'denied', ad_storage:'denied', ad_user_data:'denied', ad_personalization:'denied' };
  function gtag(..._args: unknown[]) { (w.dataLayer ||= []).push(arguments); }
  function context() { return analyticsPage(w.location,doc.referrer); }
  function start() {
    const ctx=context();
    if (choice!=='allow'||!ctx) return;
    w['ga-disable-G-FHW56S59GV']=false;
    if (!started) {
      started=true;
      gtag('consent','default',denied);
      gtag('consent','update',{...denied,analytics_storage:'granted'});
      gtag('set',{ads_data_redaction:true,url_passthrough:false});
      gtag('js',new Date());
      gtag('config',ID,{...ctx,send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,cookie_domain:'none',cookie_prefix:PREFIX,cookie_path:BASE,cookie_flags:'SameSite=Lax;Secure',cookie_expires:7776000,cookie_update:false});
      const script=doc.createElement('script');
      script.async=true; script.referrerPolicy='no-referrer';
      script.src='https://www.googletagmanager.com/gtag/js?id='+ID; doc.head.appendChild(script);
    }
    if (!pageSent) { pageSent=true; gtag('event','page_view',{...ctx,send_to:ID}); }
  }
  function setChoice(value: Choice) {
    choice=value;
    try { storage.setItem(CHOICE,value); } catch { /* applies to current page only */ }
    if (value==='deny') {
      w['ga-disable-G-FHW56S59GV']=true;
      // Only delete our explicitly scoped analytics cookies, not other Github projects or chart storage.
      for (const pair of doc.cookie.split(';')) {
        const name=pair.split('=')[0].trim();
        if (/^scm_ga4(?:_|$)/.test(name)) doc.cookie=name+'=; Max-Age=0; Path='+BASE+'; Secure; SameSite=Lax';
      }
    } else start();
  }
  function record(event: AnalyticsEvent) {
    const ctx=context();
    if (choice!=='allow'||!started||!ctx||!EVENTS.includes(event)) return;
    gtag('event',event,{...ctx,send_to:ID});
  }
  function getChoice(){ return choice; }
  return {start,setChoice,record,getChoice};
}
let analytics: ReturnType<typeof createAnalytics> | null=null;
export function recordAnalytics(event: AnalyticsEvent) { try { analytics?.record(event); } catch { /* never break downloads or unlock */ } }
export function initAnalytics() {
  if (analytics || typeof window==='undefined' || typeof document==='undefined') return;
  const box=document.getElementById('scm-analytics-choice');
  if (!box) return;
  try {
    analytics=createAnalytics(window as GAWindow,document,localStorage);
    const status=box.querySelector<HTMLElement>('[data-scm-status]');
    const refresh=()=>{if(status)status.textContent=analytics?.getChoice()==='allow'?'Optional analytics allowed on eligible pages.':'Optional analytics off.';};
    box.querySelector('[data-scm-allow]')?.addEventListener('click',()=>{analytics?.setChoice('allow');refresh();});
    box.querySelector('[data-scm-deny]')?.addEventListener('click',()=>{analytics?.setChoice('deny');refresh();});
    window.addEventListener('storage',(ev)=>{if(ev.key===CHOICE && ev.newValue==='deny'){analytics?.setChoice('deny');refresh();}});
    box.hidden=false; refresh(); analytics.start();
  } catch { /* unavailable storage/scripts never block use */ }
}
if (typeof document!=='undefined') initAnalytics();
