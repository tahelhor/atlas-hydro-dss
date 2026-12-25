// 30-day operations: scenario controls, dam map, daily allocation and storage.
import { bi, day, esc, fill, lang, num, pct } from '../format.js';
import { dots, drawMap, labels, provinceShapes, rivers } from '../map.js';
import { USES } from '../operations.js';
import { C, USE_COLORS, chart, cols, expander, facts, figure, meter, mount, pageHead, panel, rgba, segmented, slider, table } from '../ui.js';

const sum = (a) => a.reduce((x, y) => x + y, 0);

export function render(el, { site, live, solve, state }) {
  const O = site.ops, p = (state.ops ??= { ...O.defaults });
  const t = (key, vars) => fill(bi(site.strings[key]), vars), short = O.shortName;
  state.scope ??= 'BASIN';
  const sliders = { // name: [text, help, range, how it is shown]
    inflow_shock_pct: ['sb_shock', 'sb_shock_help', { min: -50, max: 50, step: 5 }, (v) => pct(v, 0, v > 0)],
    irrigation_cap_pct: ['sb_irr', 'sb_irr_help', { min: 50, max: 120, step: 5 }, pct],
    safety_buffer_pct: ['sb_buffer', null, { min: 10, max: 40, step: 1 }, pct],
    initial_storage_pct: ['sb_init', 'sb_init_help', { min: 25, max: 150, step: 5 }, pct],
  };
  const slide = (key) => { const [text, help, range, show] = sliders[key]; return slider(key, t(text), range, p[key], show(p[key]), help ? t(help) : ''); };
  const choice = (name, label, options) => `<fieldset class="choice"><legend>${label}</legend>${options.map(([v, text]) => `<label><input type="radio" name="${name}" value="${v}"${p[name] === v ? ' checked' : ''}> ${text}</label>`).join('')}</fieldset>`;
  mount(el, pageHead(t('sb_title'), t('sb_caption')) + panel('', `<form id="ops-form">${cols('1fr 1fr 1fr 1fr',
    choice('inflow_forecast', t('sb_forecast'), ['p25', 'mean', 'p75'].map((f) => [f, t(`fc_${f}`)])), slide('inflow_shock_pct'), slide('irrigation_cap_pct'), slide('safety_buffer_pct'))}
    ${expander(t('sb_advanced'), cols('1fr 1fr', slide('initial_storage_pct'), choice('buffer_mode', t('sb_buffer_mode'), ['soft', 'hard'].map((m) => [m, t(`buffer_${m}`)]))))}</form>`)
    + '<div id="ops-results"></div>');
  const form = el.querySelector('#ops-form'), out = el.querySelector('#ops-results');
  form.onsubmit = (e) => e.preventDefault();
  form.oninput = ({ target }) => {
    if (target.type === 'radio') p[target.name] = target.value;
    else { p[target.name] = Number(target.value); const shown = sliders[target.name][3](p[target.name]); form.querySelector(`#${target.name}-out`).textContent = shown; target.setAttribute('aria-valuetext', shown); }
    update();
  };

  let busy = false, again = false;
  const version = (el.__version = Symbol('operations'));
  async function update() {
    if (busy) { again = true; return; }
    busy = true;
    try {
      do { again = false; const plan = await solve('operations', { params: { ...p } }); if (el.__version !== version) return; show(plan); } while (again);
    } catch (err) { console.error(err); mount(out, `<p class="notice">${esc(err.message)}</p>`); } finally { busy = false; }
  }

  function show(plan) {
    if (plan.status === 'Infeasible') { mount(out, `<p class="notice">${t('infeasible', { s: plan.solver }).replaceAll('**', '')}</p>`); return; }
    const s = plan.summary, met = plan.status === 'Optimal', P = plan.params, last = plan.dates.length - 1;
    const rows = live.rows.filter((r) => r.is_forecast), today = Object.fromEntries(rows.filter((r) => r.date === plan.dates[0]).map((r) => [r.node_id, r.river_discharge_m3s]));
    const et0 = rows.filter((r) => O.reservoirIds.includes(r.node_id) && r.et0_fao_mm !== null).map((r) => r.et0_fao_mm);
    const now = (d) => 100 * d.start / d.capacity, end = (d) => 100 * d.storage[last] / d.capacity;
    const strip = panel('', facts([
      [t('ops_change'), `${num(s.final_storage)} Mm³`, t('ops_vs_start', { d: s.final_storage - s.initial_storage })],
      [t('kpi_inflow'), `${num(s.local_inflow, 1)} Mm³`, t('ops_inflow_sub', { fc: t(`fc_${P.inflow_forecast}`).split(' · ')[0], shock: P.inflow_shock_pct })],
      [t('ops_unmet'), `${num(s.unmet, 1)} Mm³`, t('ops_unmet_sub', { share: s.unmet_share_pct })],
      [t('kpi_et0'), `${num(sum(et0) / et0.length, 2)} mm/${bi(['day', 'j'])}`, t('kpi_et0_sub', { evap: s.evaporation })],
      [t('kpi_status'), `<span style="color:${met ? C.good : C.warning}">${t(`status_${plan.status}`)}</span>`, t(met ? 'kpi_status_note' : 'kpi_status_short')],
    ]));

    const site_ = { DAM_AHMED_EL_HANSALI: 'HANSALI', DAM_BIN_EL_OUIDANE: 'BIN_EL_OUIDANE', DAM_AL_MASSIRA: 'AL_MASSIRA' };
    const at = (id) => site.lakeCenters[site_[id]], gauge = O.nodes.find((n) => n.node_type === 'river_gauge');
    const radius = (d) => 6 + 0.0055 * d.capacity;
    const map = figure(300, (box, w) => drawMap(box, w, 300, { lon: [-8, w < 420 ? -4.3 : -4.9], lat: [31.3, 33.5] }, [
      provinceShapes(site.geojson), rivers(site.rivers, 2.5),
      dots([{ at: [gauge.lon, gauge.lat], r: 4.5, color: C.muted, tip: `${gauge.name}\n${num(today[gauge.node_id] ?? 0, 2)} m³/s` },
        ...plan.dams.map((d) => ({ at: at(d.id), r: radius(d), color: rgba(C.blue, 0.85), tip: `${O.nodes.find((n) => n.node_id === d.id).name}\n${num(d.capacity)} Mm³\n${pct(now(d), 1)} → ${bi(['day 30', 'J+30'])} ${pct(end(d), 1)}\n${num(today[d.id] ?? 0, 2)} m³/s` }))]),
      labels([{ at: [gauge.lon, gauge.lat], text: 'Khénifra', color: C.text2, size: 12, anchor: 'start', dx: 9, dy: 4 },
        ...plan.dams.map((d, i) => ({ at: at(d.id), text: short[d.id], sub: pct(now(d)), anchor: i ? 'middle' : 'start', dx: i ? 0 : radius(d) + 5, dy: i ? radius(d) + 15 : 1 }))]),
    ]), t('ops_map'));
    const status = table([t('col_reservoir'), t('col_now'), t('col_day30'), t('col_reliability')], plan.dams.map((d) => [short[d.id], meter(now(d), pct(now(d), 1)), meter(end(d), pct(end(d), 1)), pct(100 * (1 - sum(d.unmet) / sum(USES.flatMap((u) => d.demand[u]))), 1)]))
      + `<h4 class="panel-title gap">${t('ops_reliability')}</h4><p class="panel-note">${t('ops_weights', { p: O.weights.potable, e: O.weights.ecological, i: O.weights.irrigation, mode: t(`buffer_${P.buffer_mode}`).split(' · ')[0].toLowerCase(), b: O.assume[`buffer_penalty_${P.buffer_mode}`] })}</p>`
      + facts(USES.map((u) => [t(`use_${u}`), pct(s[`${u}_reliability_pct`], 1)]));

    mount(out, strip + cols('5fr 7fr', panel(t('ops_map'), map, { note: t('ops_map_caption') }), panel(t('ops_status'), status))
      + `<section class="panel"><h3 class="panel-title">${t('ops_alloc_title')}</h3>${segmented('ops-scope', t('ops_scope'), [['BASIN', t('basin_total')], ...O.reservoirIds.map((id) => [id, short[id]])], state.scope)}<div id="ops-alloc"></div></section>`
      + panel(t('ops_traj'), cols('1fr 1fr 1fr', ...plan.dams.map((d) => trajectory(d, plan))))
      + expander(t('ops_table'), '<div id="ops-table"></div>'));
    const scoped = () => {
      const dams = plan.dams.filter((d) => state.scope === 'BASIN' || d.id === state.scope);
      mount(out.querySelector('#ops-alloc'), allocation(dams, plan));
      mount(out.querySelector('#ops-table'), assumptions(dams, plan));
    };
    out.onchange = ({ target }) => { if (target.name === 'ops-scope') { state.scope = target.value; scoped(); } };
    scoped();
  }

  const day0 = (iso) => { const d = new Date(`${iso}T00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
  function allocation(dams, plan) {
    const T = plan.dates.map((_, i) => i), total = (get) => T.map((i) => sum(dams.map((d) => get(d)[i])));
    return chart(340, [
      ...USES.map((u) => ({ type: 'bar', x: plan.dates, y: total((d) => d.delivered[u]), name: t(`use_${u}`), marker: { color: USE_COLORS[u], line: { color: C.surface, width: 1 } }, customdata: total((d) => d.demand[u]), hovertemplate: `%{y:.3f} ${t('hover_of')} %{customdata:.3f} Mm³` })),
      { type: 'bar', x: plan.dates, y: total((d) => d.unmet).map((v) => (v > 1e-6 ? v : null)), name: t('use_deficit'), marker: { color: rgba(C.critical, 0.2), line: { color: C.critical, width: 1 }, pattern: { shape: '/', fgcolor: C.critical, size: 6, solidity: 0.35 } }, hovertemplate: '%{y:.3f} Mm³' },
    ], { barmode: 'stack', bargap: 0.18, hovermode: 'x unified', margin: { l: 8, r: 12, t: 52, b: 8 } }, t('ops_alloc_title'));
  }
  function trajectory(d, plan) {
    const y = [d.start, ...d.storage], top = Math.max(...y, d.buffer) * 1.15;
    return `<div><h4 class="group-title">${short[d.id]} <span class="note">${num(d.capacity)} Mm³ ${t('cap')}</span></h4>${chart(220, [{ type: 'scatter', x: [day0(plan.dates[0]), ...plan.dates], y, mode: 'lines', line: { width: 2, color: C.blue }, fill: 'tozeroy', fillcolor: rgba(C.blue, 0.15), hovertemplate: '%{y:,.1f} Mm³<extra></extra>', showlegend: false }], {
      hovermode: 'x unified', xaxis: { nticks: 4 }, yaxis: { range: [0, top], title: { text: 'Mm³', font: { size: 11 } } },
      shapes: [{ type: 'rect', xref: 'paper', x0: 0, x1: 1, y0: 0, y1: d.buffer, fillcolor: rgba(C.critical, 0.08), line: { width: 0 } }, { type: 'line', xref: 'paper', x0: 0, x1: 1, y0: d.buffer, y1: d.buffer, line: { color: C.critical, width: 1 } }],
      annotations: [{ xref: 'paper', x: 1, y: d.buffer, xanchor: 'right', yanchor: 'top', showarrow: false, text: `${t('buffer')} ${pct(plan.params.safety_buffer_pct)}`, font: { size: 10, color: C.text2 } }],
    }, `${short[d.id]}: ${t('ops_traj')}`)}</div>`;
  }
  function assumptions(dams, plan) {
    const head = [bi(['Date', 'Date']), t('col_reservoir'), bi(['Local inflow', 'Apport local']), bi(['From upstream', "Venant de l'amont"]), bi(['Evaporation', 'Évaporation']), ...USES.map((u) => t(u)), t('use_deficit'), bi(['Extra release', 'Lâcher supplémentaire']), bi(['Storage', 'Stock']), t('storage_pct')];
    const body = dams.flatMap((d) => plan.dates.map((date, i) => [day(date), short[d.id], ...[d.inflow, d.upstreamIn, d.evap, ...USES.map((u) => d.delivered[u]), d.unmet, d.excess].map((v) => num(v[i], 3)), num(d.storage[i], 1), num(100 * d.storage[i] / d.capacity, 1)]));
    return `<p class="note">${bi(['Volumes in Mm³ per day.', 'Volumes en Mm³ par jour.'])}</p>${table(head, body, 'tall')}<ul>${Object.entries(O.demands).map(([id, D]) => `<li><b>${short[id]}</b>: ${t('potable').toLowerCase()} ${num(D.potable_mm3, 2)}, irrigation ${num(D.irrigation_base_mm3, 2)} (${esc(D.irrigation_perimeter)}), ${t('ecological').toLowerCase()} ${num(D.ecological_mm3, 2)} Mm³/${bi(['day', 'j'])}</li>`).join('')}<li>${bi([`Irrigation × ET0 / ${num(O.assume.et0_reference_mm)} mm × cap; evaporation = ${num(O.assume.open_water_kc, 2)} × ET0 × lake area at the start`, `Irrigation × ET0 / ${num(O.assume.et0_reference_mm)} mm × plafond ; évaporation = ${num(O.assume.open_water_kc, 2)} × ET0 × surface du lac au départ`])}</li></ul>`;
  }
  update();
}
