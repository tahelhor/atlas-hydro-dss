// App shell: loads the data, keeps the language and the open tab, draws one tab at a time.
import '@fontsource-variable/schibsted-grotesk/index.css';
import '@fontsource-variable/newsreader/wght-italic.css';
import './style.css';
import historyUrl from '../data/history.json';
import siteUrl from '../data/site.json';
import savedUrl from '../data/live.json';
import { bi, lang, setLang } from './format.js';
import { fetchLive } from './live.js';
import { prepareHistory, yearTable } from './planner.js';
import { mount, pageHead } from './ui.js';
import * as crisis from './views/crisis.js';
import * as operations from './views/operations.js';
import * as river from './views/river.js';
import * as simulator from './views/simulator.js';
import * as sources from './views/sources.js';

const TABS = { crisis, simulator, operations, river, sources };
const TITLES = { crisis: 'tab_crisis', simulator: 'tab_sim', operations: 'tab_ops', river: 'tab_hydro', sources: 'tab_qa' };
const NEEDS_LIVE = ['operations', 'river', 'sources'];
const FRESH_MS = 6 * 3.6e6, STORE = 'atlas-live-v1', LANG = 'atlas-lang';
const $ = (id) => document.getElementById(id);
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode or full */ } } };
const json = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); });

// ---------------------------------------------------------------- calculations (worker)
const worker = new Worker(WORKER_URL, { type: 'module' }), waiting = new Map();
let calls = 0;
worker.onmessage = ({ data: { id, result, error } }) => { const w = waiting.get(id); waiting.delete(id); if (error) w.reject(new Error(error)); else w.resolve(result); };
worker.onerror = (e) => { for (const w of waiting.values()) w.reject(new Error(e.message || 'worker failed')); waiting.clear(); };
const solve = (job, args) => new Promise((resolve, reject) => { const id = ++calls; waiting.set(id, { resolve, reject }); worker.postMessage({ id, job, args }); });

// ---------------------------------------------------------------- live data
const env = { state: { sim: {} }, solve, live: null, refresh };
async function useLive(live) { env.live = live; await solve('live', { rows: live.rows }); }
async function download() {
  const live = await fetchLive(env.site.ops);
  store.set(STORE, JSON.stringify(live));
  return live;
}
async function refresh() {
  try { await useLive(await download()); draw(); return true; } catch (err) { console.warn('live data:', err); return false; }
}
async function loadLive() {
  try {
    const kept = JSON.parse(store.get(STORE) ?? 'null');
    if (kept && Date.now() - Date.parse(kept.fetched) < FRESH_MS) return await useLive(kept);
  } catch { /* unreadable copy: download again */ }
  const fresh = download().then((live) => ({ live }), (err) => { console.warn('live data:', err); return {}; });
  const first = await Promise.race([fresh, new Promise((ok) => setTimeout(ok, 6000))]);
  if (first?.live) return useLive(first.live);
  await useLive({ ...await json(savedUrl), saved: true });
  if (!first) fresh.then(async ({ live }) => { if (live) { await useLive(live); draw(); } }); // slow connection: swap in when it arrives
  return undefined;
}

// ---------------------------------------------------------------- page
const tabFromHash = () => (location.hash.slice(1) in TABS ? location.hash.slice(1) : 'crisis');
let run = 0;
async function draw() {
  const mine = ++run, name = tabFromHash(), text = (key) => bi(env.site.strings[key]);
  document.documentElement.lang = lang();
  $('tagline').textContent = text('app_name');
  document.title = `${text(TITLES[name])} · Atlas Hydro-DSS`;
  $('tabs').setAttribute('aria-label', bi(['Sections', 'Rubriques']));
  $('tabs').innerHTML = Object.entries(TITLES).map(([id, key]) => `<a role="tab" id="tab-${id}" href="#${id}" aria-controls="page" aria-selected="${id === name}" tabindex="${id === name ? 0 : -1}">${text(key)}</a>`).join('');
  const on = $(`tab-${name}`), bar = $('tabs');
  bar.scrollLeft = on.offsetLeft - bar.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
  for (const b of document.querySelectorAll('[data-lang]')) b.setAttribute('aria-pressed', b.dataset.lang === lang());
  $('page').setAttribute('aria-labelledby', `tab-${name}`);
  $('opening').hidden = name !== 'crisis';
  const page = $('page');
  page.__cleanup?.(); page.__cleanup = null; page.__version = null;
  const el = page.cloneNode(false); // a fresh element drops the previous tab's listeners
  mount(page, ''); page.replaceWith(el);
  if (NEEDS_LIVE.includes(name) && !env.live) { el.innerHTML = `<p class="loading">${bi(['Downloading live river and weather data…', 'Téléchargement des données fluviales et météo…'])}</p>`; await env.liveReady; if (mine !== run) return; }
  try { TABS[name].render(el, env); } catch (err) { console.error(err); el.innerHTML = `<p class="notice">${bi(['This page could not be shown. Reload to try again.', "Cette page n'a pas pu s'afficher. Rechargez pour réessayer."])}</p>`; }
  if (name === 'crisis') {
    if (!env.live || !$('opening').childElementCount) $('opening').innerHTML = pageHead(text('app_title'), bi(['Downloading live river and weather data…', 'Téléchargement des données fluviales et météo…']), true);
    await env.liveReady;
    const plan = await solve('operations', { params: {} });
    if (mine === run) $('opening').innerHTML = crisis.opening(env.site, env.live, plan);
  }
}

addEventListener('hashchange', () => { draw(); scrollTo(0, 0); });
$('tabs').addEventListener('keydown', (e) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const ids = Object.keys(TABS), next = ids[(ids.indexOf(tabFromHash()) + step + ids.length) % ids.length];
  location.hash = next;
  setTimeout(() => $(`tab-${next}`)?.focus(), 50);
});
document.addEventListener('click', ({ target }) => {
  const help = target.closest?.('button.help');
  if (help) { const note = $(help.getAttribute('aria-controls')); note.hidden = !note.hidden; help.setAttribute('aria-expanded', !note.hidden); }
  const b = target.closest?.('[data-lang]');
  if (b && b.dataset.lang !== lang()) { setLang(b.dataset.lang); store.set(LANG, lang()); draw(); }
});

setLang(store.get(LANG) ?? (navigator.language?.startsWith('fr') ? 'fr' : 'en'));
try {
  const [site, history] = await Promise.all([json(siteUrl), json(historyUrl)]);
  const hist = prepareHistory(history);
  Object.assign(env, { site, history, hist, years: yearTable(hist, site.ref) });
  env.liveReady = loadLive();
  await draw();
} catch (err) {
  console.error(err);
  $('page').innerHTML = `<p class="notice">${bi(['The site could not load. Check your connection and reload.', "Le site n'a pas pu se charger. Vérifiez votre connexion et rechargez."])}</p>`;
}
