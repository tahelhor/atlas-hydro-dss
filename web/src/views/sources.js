// Data and sources: how fresh the data is, every cited source, and the checks applied.
import { bi, day, esc, fill, num, pct, pick } from '../format.js';
import { expander, facts, markdown, mount, pageHead, panel, table } from '../ui.js';

export function render(el, { site, live, history, refresh }) {
  const t = (key, vars) => fill(bi(site.strings[key]), vars), kb = site.kb;
  const hours = Math.max(0, (Date.now() - Date.parse(live.fetched)) / 3.6e6);
  const claims = ['key_figures', 'problems', 'root_causes', 'solutions', 'stories', 'towns', 'provinces'].reduce((n, key) => n + kb[key].length, 0);
  const metrics = [['river_discharge_m3s', bi(['River flow', 'Débit'])], ['discharge_p25_m3s', bi(['Ensemble range', "Fourchette d'ensemble"])], ['precipitation_mm', t('precip')], ['et0_fao_mm', 'ET0'], ['soil_moisture_deep_m3m3', bi(['Soil moisture', 'Humidité du sol'])]];
  const complete = site.ops.nodes.map((n) => {
    const rows = live.rows.filter((r) => r.node_id === n.node_id);
    return [esc(n.name), num(rows.length), ...metrics.map(([c]) => pct(100 * rows.filter((r) => r[c] !== null).length / rows.length, 1))];
  });
  const checks = t('qa_gates_md').replaceAll(' `is_forecast`', '').replace(/· strict boolean {1,2}·|· booléen strict {1,2}·/, '·');
  const rejected = live.rejections.length ? table([t('node'), 'Date', bi(['Reason', 'Motif'])], live.rejections.map((r) => [esc(r.node_id), esc(r.date), esc(r.reason)])) : `<p class="note">${t('qa_none')}</p>`;
  mount(el, `<div class="head-row">${pageHead(t('qa_page'), t('qa_lead'))}<button type="button" class="btn" id="refresh">${t('sb_refresh')}</button></div>`
    + panel('', facts([
      [t('qa_fresh'), t('qa_fresh_v', { h: hours }), t(hours < 24 ? 'qa_fresh_ok' : 'qa_fresh_bad')],
      [bi(['Rows that passed the checks', 'Lignes validées']), pct(100 * live.rows.length / live.received, 1), t('qa_rows', { ok: live.rows.length, n: live.received })],
      [bi(['Rows set aside', 'Lignes écartées']), num(live.rejections.length), t('qa_anomalies', { n: live.warnings.length })],
      [bi(['Claims with a source', 'Affirmations sourcées']), num(claims), bi([`${kb.sources.length} sources, 100% cited`, `${kb.sources.length} sources, 100\u00a0% citées`])],
    ]))
    + `<section class="panel"><h3 class="panel-title">${t('qa_bib')}</h3><p class="panel-note">${esc(pick(kb, 'disclaimer'))}</p><label class="field">${t('qa_search')}<input type="search" id="find" autocomplete="off"></label><p class="note" id="found" aria-live="polite"></p><div id="bibliography"></div></section>`
    + expander(bi(['Technical details: completeness and checks', 'Détails techniques : complétude et contrôles']),
      `<h4 class="group-title">${bi(['Completeness by measuring point (122 days, % of days with a value)', 'Complétude par point de mesure (122 jours, % de jours renseignés)'])}</h4>${table([t('node'), bi(['Days', 'Jours']), ...metrics.map((m) => m[1])], complete)}
      <h4 class="group-title">${bi(['Climate and river archive since 1991 (ERA5, GloFAS)', 'Archive climatique et fluviale depuis 1991 (ERA5, GloFAS)'])}</h4><p>${bi([`Downloaded on ${day(history.updated)}.`, `Téléchargée le ${day(history.updated)}.`])}</p>
      <h4 class="group-title">${t('qa_gates')}</h4>${markdown(checks)}<h4 class="group-title">${bi(['Rows set aside', 'Lignes écartées'])} (${live.rejections.length})</h4>${rejected}`));

  const all = [...kb.sources].sort((a, b) => a.id.slice(1) - b.id.slice(1));
  const search = () => {
    const q = el.querySelector('#find').value.trim().toLowerCase(), found = all.filter((s) => `${s.title} ${s.publisher}`.toLowerCase().includes(q));
    el.querySelector('#found').textContent = t('qa_found', { n: found.length, total: all.length });
    el.querySelector('#bibliography').innerHTML = table(['N°', bi(['Title', 'Titre']), bi(['Publisher', 'Éditeur']), 'Date'], found.map((s) => [s.id.slice(1), `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>`, esc(s.publisher), day(s.published)]), 'tall');
  };
  el.querySelector('#find').oninput = search;
  search();
  const button = el.querySelector('#refresh');
  button.onclick = async () => {
    button.disabled = true; button.textContent = bi(['Downloading…', 'Téléchargement…']);
    if (!await refresh()) { button.disabled = false; button.textContent = bi(['Not reachable, try again', 'Injoignable, réessayez']); }
  };
}
