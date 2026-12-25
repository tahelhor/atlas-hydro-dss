// Water crisis tab: live opening, what people face, why, and what can be done.
import { bi, esc, fill, lang, num, pct, pick } from '../format.js';
import { dots, drawMap, labels, provinceShapes, rivers } from '../map.js';
import { amplification, droughtStreak } from '../planner.js';
import { profileSvg } from '../profile.js';
import { C, STRESS, chart, cols, expander, facts, figure, mount, pageHead, panel, rgba, row, rows, section, severity } from '../ui.js';

const HORIZONS = ['short', 'medium', 'long'];

/** The live band at the top: always the default 30-day plan, never the operations what-if. */
export function opening(site, live, plan) {
  const t = (key, vars) => fill(bi(site.strings[key]), vars), s = plan.summary;
  const dams = site.ops.reservoirIds.map((id) => plan.dams.find((d) => d.id === id));
  const cap = dams.reduce((a, d) => a + d.capacity, 0), delta = s.final_storage - s.initial_storage;
  const lakes = { HANSALI: 'DAM_AHMED_EL_HANSALI', BIN_EL_OUIDANE: 'DAM_BIN_EL_OUIDANE', AL_MASSIRA: 'DAM_AL_MASSIRA' };
  const levels = {}, names = {};
  for (const [lake, id] of Object.entries(lakes)) {
    const d = plan.dams.find((x) => x.id === id);
    levels[lake] = [100 * d.start / d.capacity, 100 * d.storage.at(-1) / d.capacity];
    names[lake] = site.ops.shortName[id];
  }
  const first = plan.dates[0];
  return pageHead(t('app_title'), t('app_sub', { date: first.split('-').reverse().join('/') }), true)
    + (live.saved ? `<p class="notice">${bi(['Live data could not be reached, so this is the last saved copy.', 'Les données en direct sont injoignables : voici la dernière copie enregistrée.'])}</p>` : '')
    + `<div class="profile"><div class="wide">${profileSvg(site.profile, levels, names, false)}</div><div class="narrow">${profileSvg(site.profile, levels, names, true)}</div></div>`
    + facts([
      [t('kpi_storage'), `${num(s.initial_storage)} Mm³`, t('kpi_storage_sub', { pct: 100 * s.initial_storage / cap, cap })],
      [t('kpi_day30'), `${num(s.final_storage)} Mm³`, `${delta >= 0 ? '▲' : '▼'} ${num(Math.abs(delta), 1)} Mm³`],
      [t('kpi_inflow'), `${num(s.local_inflow, 1)} Mm³`, t('kpi_inflow_sub', { evap: s.evaporation })],
    ]);
}

export function render(el, { site, years, state }) {
  const L = site.crisis, kb = site.kb, i = lang() === 'fr' ? 1 : 0;
  const l = (key, vars) => fill(bi(L[key]), vars);
  const prov = (id) => site.provinces.find((p) => p.province_id === id);
  const cite = (ids) => ids.map((id) => { const s = kb.sources.find((x) => x.id === id); return `<a href="${esc(s.url)}" target="_blank" rel="noopener" title="${esc(s.title)}">[${id.slice(1)}]</a>`; }).join(' ');
  const [r1, r2] = site.ref, streak = droughtStreak(years), amp = amplification(years, streak.slice(1)), x = amp.inflow / amp.precip;
  const period = { a: String(streak[1]), b: String(streak[2]), r1: String(r1), r2: String(r2) };

  const head = panel('', facts([
    [l('pop'), `${num(kb.provinces.reduce((a, p) => a + p.population_2024, 0) / 1e6, 2)} M`, kb.provinces.map((p) => prov(p.province_id).name_fr).join(', ')],
    [l('drought'), String(streak[0]), l('drought_sub', period)],
    [l('amp'), `${pct(amp.precip, 0, true)} → ${pct(amp.inflow, 0, true)}`, l('amp_sub', { ...period, x })],
    [l('warm'), `${num(amp.temp, 1, true)} °C`, l('warm_sub', { ...period, e: amp.et0, s: amp.snow })],
  ]));

  // ---- 1 what people face
  const score = (id) => kb.provinces.find((p) => p.province_id === id).stress_score;
  const shade = (n) => [STRESS[0][1], '#EABFAE', STRESS[1][1], STRESS[2][1], STRESS[3][1]][n - 1];
  const anchors = { KHOURIBGA: [-6.68, 33.02], KHENIFRA: [-5.78, 32.9], FQUIH_BEN_SALAH: [-6.87, 32.61], BENI_MELLAL: [-5.99, 32.55], AZILAL: [-6.42, 31.78] };
  const map = figure(430, (box, w) => drawMap(box, w, 430, { lon: [-7.36, -5.2], lat: [31.31, 33.51] }, [
    provinceShapes(site.geojson, (id) => shade(score(id)), (id) => `${prov(id).name_fr}\n${l('stress')} ${score(id)}/5\n${l('pop')} ${num(kb.provinces.find((p) => p.province_id === id).population_2024)}`),
    rivers(site.rivers, 1.1),
    dots(kb.towns.map((t) => ({ at: [t.lon, t.lat], r: 5, color: C.text, tip: `${t.name}\n${pick(t, 'note')}` }))),
    labels(Object.entries(anchors).map(([id, at]) => ({ at, text: prov(id).name_fr, color: score(id) >= 4 ? C.surface : C.text }))),
  ]), l('map'));
  const legend = `<p class="note"><span class="swatch stress"></span>${l('legend')}</p><p class="note"><span class="swatch town"></span>${l('affected_towns')}</p>`;
  const picker = `<select id="crisis-province" aria-label="${l('pick_prov')}">${kb.provinces.map((p) => `<option value="${p.province_id}"${p.province_id === state.province ? ' selected' : ''}>${prov(p.province_id).name_fr} (${prov(p.province_id).name_ar})</option>`).join('')}</select><div id="crisis-profile"></div>`;
  const profile = (id) => {
    const p = kb.provinces.find((q) => q.province_id === id), towns = kb.towns.filter((t) => t.province_id === id);
    const dotsRow = `<span class="score">${[1, 2, 3, 4, 5].map((n) => `<i${n <= p.stress_score ? ' class="on"' : ''}></i>`).join('')}</span>`;
    return facts([[l('pop'), num(p.population_2024), p.urban_share_pct === null ? '' : l('urban', { n: p.urban_share_pct })], [l('stress'), l('score', { n: p.stress_score }), dotsRow]])
      + `<p class="note">${esc(pick(prov(id), 'landscape').replaceAll(' · ', ', '))}</p><p class="group-title">${l('supply')}</p><p>${esc(pick(p, 'supply'))}</p>`
      + `<p class="group-title">${l('issue')}</p><p>${esc(pick(p, 'main_issue'))} <span class="sources">${cite(p.source_ids)}</span></p>`
      + (towns.length ? rows([row(l('affected_towns'), towns.map((t) => `<p><b>${esc(t.name)}</b> ${esc(pick(t, 'note'))} ${cite(t.source_ids)}</p>`).join(''))]) + `<p class="note">${towns.map((t) => esc(t.name)).join(', ')}</p>` : '');
  };
  const problems = [['daily', ['daily_life']], ['agri', ['agriculture']], ['env', ['environment', 'economy']]].map(([key, cats]) => {
    let items = kb.problems.filter((p) => cats.includes(p.category)).sort((a, b) => b.severity - a.severity).map((p, n) => row(esc(pick(p, 'title')),
      `<p>${esc(pick(p, 'desc'))}</p><span class="sources">${p.provinces.map((q) => prov(q)?.name_fr ?? l('region')).join(', ')} ${cite(p.source_ids)}</span>`, severity(p.severity, L.sev[i][p.severity]), n === 0));
    if (items.length > 5) items = [...items.slice(0, 5), row(l('more', { n: items.length - 5 }), items.slice(5).join(''))];
    return panel(l(key), rows(items));
  });
  const quotes = (list) => `<div class="quotes">${list.map((s) => `<blockquote><p>“${esc(pick(s, 'quote'))}”</p><footer class="note">${prov(s.province_id).name_fr} ${cite(s.source_ids)}</footer></blockquote>`).join('')}</div>`;
  const voices = kb.stories.length ? panel(l('stories'), quotes(kb.stories.slice(0, 3)) + (kb.stories.length > 3 ? expander(l('more_quotes', { n: kb.stories.length - 3 }), quotes(kb.stories.slice(3))) : '')) : '';

  // ---- 2 why
  const flowYears = years.filter((y) => y.inflowAnom !== null), hy = years.map((y) => y.hy);
  const rain = chart(360, [
    { type: 'bar', x: flowYears.map((y) => y.hy), y: flowYears.map((y) => y.precipAnom), name: l('rain'), marker: { color: C.blue, cornerradius: 3 }, hovertemplate: '%{y:+.0f}%' },
    { type: 'scatter', x: flowYears.map((y) => y.hy), y: flowYears.map((y) => y.inflowAnom), name: l('flow'), mode: 'lines+markers', line: { color: C.orange, width: 2 }, marker: { size: 8, line: { color: C.surface, width: 2 } }, hovertemplate: '%{y:+.0f}%' },
  ], {
    hovermode: 'x unified', bargap: 0.3, margin: { l: 8, r: 12, t: 44, b: 8 }, yaxis: { ticksuffix: '%' },
    shapes: [{ type: 'line', x0: 0, x1: 1, xref: 'paper', y0: 0, y1: 0, line: { color: C.muted, width: 1 } }, { type: 'rect', x0: 2019.5, x1: 2025.5, y0: 0, y1: 1, yref: 'paper', fillcolor: rgba(C.critical, 0.07), line: { width: 0 } }],
    annotations: [{ x: 2019.6, y: 1, yref: 'paper', xanchor: 'left', yanchor: 'top', text: '2020–2025', showarrow: false, font: { size: 11, color: C.text2 } }],
  }, l('rain_vs_flow'));
  const lim = Math.max(...years.map((y) => Math.abs(y.tempAnom)));
  const stripes = chart(220, [{ type: 'heatmap', x: hy, y: [''], z: [years.map((y) => y.tempAnom)], zmin: -lim, zmax: lim, xgap: 1, colorscale: [[0, C.divBlue], [0.5, C.divMid], [1, C.critical]], colorbar: { title: { text: '°C' }, thickness: 10, outlinewidth: 0 }, hovertemplate: '%{x}: %{z:+.2f} °C<extra></extra>' }], { yaxis: { showgrid: false, showticklabels: false } }, l('stripes', period));
  const snow = chart(220, [{ type: 'bar', x: hy, y: years.map((y) => y.snow), marker: { color: C.snow, cornerradius: 2 }, hovertemplate: '%{x}: %{y:.1f} cm<extra></extra>' }], { bargap: 0.25 }, l('snow_t'));
  const v = { n: streak[0], a: streak[1], b: streak[2], rain: pct(-amp.precip), flow: pct(-amp.inflow), x: num(x, 1), temp: num(amp.temp, 1), snow: pct(amp.snow, 0, true) };
  const root = bi([
    `<b>The root problem:</b> for ${v.n} consecutive years (${v.a}–${v.b}) rainfall fell only <b>${v.rain}</b>, but river inflow collapsed by <b>${v.flow}</b> (×${v.x}). At <b>+${v.temp} °C</b>, more water evaporates, the Atlas snowpack vanishes (${v.snow}) and parched soils absorb rain before it reaches rivers. Over-pumped aquifers can no longer buffer the gap, and towns relying on local springs and wells are hit first.`,
    `<b>Le cœur du problème :</b> pendant ${v.n} années consécutives (${v.a}–${v.b}), la pluie n'a baissé que de <b>${v.rain}</b>, mais les apports du fleuve ont chuté de <b>${v.flow}</b> (×${v.x}). Avec <b>+${v.temp} °C</b>, l'évaporation augmente, la neige de l'Atlas disparaît (${v.snow}) et des sols assoiffés absorbent la pluie avant qu'elle n'atteigne les rivières. Les nappes surexploitées ne compensent plus, et les villes dépendant de sources locales sont les premières touchées.`]);
  const cause = (g) => panel(bi(L.groups[g]), rows(kb.root_causes.filter((c) => c.group === g).map((c) => row(esc(pick(c, 'title')), `<p>${esc(pick(c, 'desc'))}</p>${esc(pick(c, 'evidence'))} ${cite(c.source_ids)}`))));

  // ---- 3 what can be done
  const matrix = `<table class="matrix"><thead><tr><th scope="col">${l('impact_axis')} / ${l('time_axis')}</th>${HORIZONS.map((h) => `<th scope="col">${esc(bi(L.horizon[h]))}</th>`).join('')}</tr></thead><tbody>${[3, 2, 1].map((n) => `<tr><th scope="row">${bi(L.impact[n])}</th>${HORIZONS.map((h) => {
    const list = kb.solutions.filter((s) => s.impact === n && s.horizon === h);
    return list.length ? `<td data-when="${esc(bi(L.horizon[h]))}">${list.map((s) => `<div title="${esc(pick(s, 'potential'))}">${esc(pick(s, 'title'))} <small>${bi(L.cost[s.cost]).toLowerCase()}${s.lever ? `, ${l('in_sim')}` : ''}</small></div>`).join('')}</td>` : '<td></td>';
  }).join('')}</tr>`).join('')}</tbody></table>`;
  const catalogue = [...kb.solutions].sort((a, b) => b.impact - a.impact || HORIZONS.indexOf(a.horizon) - HORIZONS.indexOf(b.horizon)).map((s) => {
    const meta = [bi(L.horizon[s.horizon]), bi(L.cost[s.cost]), `${l('impact_axis')} (${bi(L.impact[s.impact]).toLowerCase()})`, ...(s.lever ? [l('simulate')] : [])];
    return row(esc(pick(s, 'title')), `<p class="note">${esc(meta.join(', '))}</p><p>${esc(pick(s, 'desc'))}</p><p><b>${l('potential')}</b> ${esc(pick(s, 'potential'))}</p><p><b>${l('barriers')}</b> ${esc(pick(s, 'barriers'))}</p><span class="sources">${cite(s.source_ids)}</span>`);
  });

  mount(el, head + section(l('kicker1'), l('title1'), l('lead1'))
    + cols('3fr 2fr', panel(l('map'), map + legend, { note: l('method') }), panel(l('pick_prov'), picker))
    + cols('1fr 1fr 1fr', ...problems) + voices
    + section(l('kicker2'), l('title2'), l('lead2', { a: String(r1), b: String(r2) }))
    + cols('3fr 2fr', panel(l('rain_vs_flow'), rain), panel(l('evidence'), `<div class="callout">${root}</div>`))
    + cols('1fr 1fr', panel(l('stripes', period), stripes), panel(l('snow_t'), snow))
    + cols('1fr 1fr', cause('climate'), cause('overuse')) + cols('1fr 1fr', cause('infrastructure'), cause('governance'))
    + section(l('kicker3'), l('title3'), l('lead3'))
    + panel(l('matrix_title'), matrix, { note: l('matrix_note') })
    + panel(l('details'), cols('1fr 1fr', rows(catalogue.filter((_, n) => n % 2 === 0)), rows(catalogue.filter((_, n) => n % 2)))));

  const select = el.querySelector('#crisis-province'), box = el.querySelector('#crisis-profile');
  const choose = (id) => { state.province = id; select.value = id; box.innerHTML = profile(id); };
  select.onchange = () => choose(select.value);
  el.addEventListener('click', (e) => { const id = e.target.dataset?.province; if (id) choose(id); });
  choose(state.province ?? kb.provinces[0].province_id);
}
