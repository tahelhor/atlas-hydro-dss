// Solutions simulator: replay a real year, pull solution levers, compare with business as usual.
import { bi, esc, fill, k as thousands, lang, lever, num, pct } from '../format.js';
import { defaults, isBaseline } from '../planner.js';
import { buildStory } from '../story_data.js';
import { C, HOURS_SCALE, chart, cols, expander, facts, markdown, mount, pageHead, panel, rgba, row, rows, segmented, slider } from '../ui.js';

const plain = (s) => s.replace(/[\u{1F000}-\u{1FFFF}\u2600-\u27BF\uFE0F]+ ?/gu, ''); // no emoji in the interface
const VIEWS = ['hours', 'cuts', 'destinations', 'dams', 'cause'];

export function render(el, { site, hist, solve, state }) {
  const P = site.planner, S = site.sim, sim = state.sim;
  const l = (key, vars) => fill(bi(S[key]), vars);
  const name = (r) => site.provinces.find((p) => p.province_id === r.province_id).name_fr;
  const usePreset = (id) => { sim.preset = id; sim.year = P.presets[id].year; sim.fills = P.presets[id].fill.map(Math.round); };
  sim.levers ??= defaults(P);
  if (!sim.year) usePreset('today_drought');
  sim.view ??= 'hours';

  // ---------------------------------------------------------------- page
  const yearRange = { min: 0, max: hist.years.length - 1, step: 1 };
  const controls = () => `<div class="presets">${Object.entries(P.presets).map(([id, p]) => `<button type="button" class="btn${sim.preset === id ? ' on' : ''}" data-preset="${id}" aria-pressed="${sim.preset === id}">${esc(plain(bi(p.label)))}</button>`).join('')}</div>
    ${slider('sim-year', l('year'), yearRange, hist.years.indexOf(sim.year), String(sim.year), l('archive'))}
    ${expander(l('fill'), P.reservoirs.map((r, i) => slider(`fill-${i}`, r.name, { min: 1, max: 100, step: 1 }, sim.fills[i], pct(sim.fills[i]))).join(''), 'dams')}
    <p class="note" id="sim-start"></p>
    <h3 class="panel-title gap">${l('levers')}</h3>
    <div class="presets"><button type="button" class="btn" data-set="package">${l('package')}</button><button type="button" class="btn" data-set="reset">${l('reset')}</button></div>
    ${Object.entries(P.leverGroups).map(([g, title]) => expander(`${esc(plain(bi(title)))}<span class="count" data-count="${g}"></span>`,
      Object.entries(P.levers).filter(([, s]) => s.group === g).map(([key, s]) => slider(key, bi(site.simShort[key]), s, sim.levers[key], lever(s.fmt, sim.levers[key]), `${esc(plain(bi(s.title)))}. ${esc(bi(s.help))}`)).join(''), '', g === 'potable')).join('')}`;
  mount(el, `${pageHead(l('title'), l('lead'))}<div class="sim"><section class="panel sim-controls"><h3 class="panel-title">${l('scenario')}</h3><div id="sim-form">${controls()}</div></section>
    <div class="sim-results"><div id="sim-outcomes"></div><div><h3 class="panel-title">${l('map_title')}</h3><p class="panel-note">${l('map_intro')}</p></div><div id="sim-story"><p class="note">${bi(site.story.copy.loading)}</p></div></div></div>
    <div id="sim-details"></div>${expander(l('how'), markdown(bi(P.assumptions).replace('PuLP + HiGHS', 'HiGHS')))}`);
  const $ = (q) => el.querySelector(q), form = $('#sim-form');

  // ---------------------------------------------------------------- controls
  const sync = () => {
    const set = (id, value, shown) => { const i = form.querySelector(`[id="${id}"]`); i.value = value; i.setAttribute('aria-valuetext', shown); form.querySelector(`[id="${id}-out"]`).textContent = shown; };
    set('sim-year', hist.years.indexOf(sim.year), String(sim.year));
    sim.fills.forEach((v, i) => set(`fill-${i}`, v, pct(v)));
    for (const [key, s] of Object.entries(P.levers)) set(key, sim.levers[key], lever(s.fmt, sim.levers[key]));
    for (const c of form.querySelectorAll('[data-count]')) {
      const specs = Object.entries(P.levers).filter(([, s]) => s.group === c.dataset.count);
      c.textContent = `${specs.filter(([key, s]) => sim.levers[key] !== s.default).length} / ${specs.length}`;
    }
    for (const b of form.querySelectorAll('[data-preset]')) { const on = b.dataset.preset === sim.preset; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    $('#sim-start').innerHTML = P.reservoirs.map((r, i) => `${r.name} ${pct(sim.fills[i])}`).join(', ') + (sim.preset ? `<br>${esc(bi(P.presets[sim.preset].note))}` : '');
  };
  form.addEventListener('input', ({ target }) => {
    const v = Number(target.value);
    if (target.id === 'sim-year') { sim.year = hist.years[v]; sim.preset = null; } else if (target.id.startsWith('fill-')) { sim.fills[Number(target.id.slice(5))] = v; sim.preset = null; } else sim.levers[target.id] = v;
    sync(); update();
  });
  form.addEventListener('click', ({ target }) => {
    const b = target.closest('button');
    if (!b || !(b.dataset.preset || b.dataset.set)) return;
    if (b.dataset.preset) usePreset(b.dataset.preset); else sim.levers = { ...defaults(P), ...(b.dataset.set === 'package' ? site.fullPackage : {}) };
    sync(); update();
  });

  // ---------------------------------------------------------------- results
  const story = { box: $('#sim-story'), api: null };
  let busy = false, again = false, last = null;
  async function update() { // while a calculation runs, only the latest setting is kept
    if (busy) { again = true; return; }
    busy = true;
    try {
      do {
        again = false;
        const levers = { ...sim.levers };
        const res = await solve('plan', { year: sim.year, fills: [...sim.fills], levers });
        if (!el.isConnected || el.__version !== version) return;
        last = { ...res, levers, baseline: isBaseline(P, levers) };
        showOutcomes(); showDetails(); await showStory();
      } while (again);
    } catch (err) {
      console.error(err);
      mount($('#sim-outcomes'), panel('', `<p class="notice">${bi(['The calculation failed. Reload the page to try again.', 'Le calcul a échoué. Rechargez la page pour réessayer.'])}</p>`));
    } finally { busy = false; }
  }
  const version = (el.__version = Symbol('simulator'));

  function delta(a, b, show, higherIsBetter) {
    const d = b - a, text = show(Math.abs(d));
    if (!/[1-9]/.test(text)) return `<span class="note">${l('same')}</span>`;
    return `<span class="${(d > 0) === higherIsBetter ? 'delta-good' : 'delta-bad'}">${d > 0 ? '▲' : '▼'} ${text}</span>`;
  }
  function showOutcomes() {
    const { inp, base: { summary: b }, sol: { summary: s }, baseline } = last;
    const change = (key, show, better) => (baseline ? '' : delta(b[key], s[key], show, better));
    const d = lang() === 'fr' ? ' j' : ' d', days = (v) => num(v, 1) + d, vol = (v) => `${num(v)} Mm³`, h = (v) => `${num(v, 1)} h`;
    mount($('#sim-outcomes'), panel(l(baseline ? 'outcomes_base' : 'outcomes'), facts([
      [l('k_hours'), h(s.avg_hours_per_day), change('avg_hours_per_day', h, true)],
      [l('k_severe'), thousands(s.people_severe), `${l('k_severe_sub')}<br>${change('people_severe', thousands, false)}`],
      [l('k_break'), days(s.breakdown_days_exposed), `${l('k_break_sub', { n: s.people_exposed / 1e3 }).replace(' k ', lang() === 'fr' ? '\u00a0k ' : 'k ')}<br>${change('breakdown_days_exposed', days, false)}`],
      [l('k_notap'), thousands(s.people_no_tap), change('people_no_tap', thousands, false)],
      [l('k_irr'), pct(s.irrigation_pct), change('irrigation_pct', (v) => `${num(v)} pts`, true)],
      [l('k_aq'), vol(s.aquifer_overdraft), change('aquifer_overdraft', vol, false)],
    ], { perRow: 3 }), { note: l('year_facts', { r: inp.rainMm, ra: s.rain_anomaly_pct, q: s.inflow_total }), cls: 'outcomes' }));
  }
  async function showStory() {
    const data = buildStory(site, last.inp, last.base, last.sol, last.levers, last.singles);
    if (!story.api) {
      const { mountStory } = await import('../story_host.js');
      if (el.__version !== version) return;
      story.api = mountStory(story.box);
      el.__cleanup = () => story.api.dispose();
    }
    story.api.update(data);
  }

  function showDetails() {
    const { base, sol, baseline } = last, scenario = l(baseline ? 'bau' : 'with');
    const heading = (s) => `<h4 class="group-title">${s}</h4>`;
    const views = {
      hours: () => cols('1fr 1fr', `<div>${heading(l('hours_chart'))}${hoursChart(base, sol, baseline)}</div>`, `<div>${heading(l('calendar', { w: scenario }))}${calendar(sol)}</div>`),
      cuts: () => heading(l('break_chart')) + cutsChart(base, sol, baseline),
      destinations: () => heading(l('flows', { w: scenario })) + sankey(sol),
      dams: () => heading(l(baseline ? 'storage_base' : 'storage')) + storageChart(base, sol, baseline),
      cause: () => causes(base, sol, baseline),
    };
    const box = $('#sim-details'), focused = box.contains(document.activeElement);
    mount(box, panel(l('detail'), `<div class="callout">${baseline ? l('no_change') : narrative(base, sol)}</div>${segmented('sim-view', l('detail'), VIEWS.map((v) => [v, l(v)]), sim.view)}${views[sim.view]()}`));
    if (focused) box.querySelector('input:checked').focus();
    box.onchange = ({ target }) => { if (target.name === 'sim-view') { sim.view = target.value; showDetails(); } };
  }

  function narrative(base, sol) {
    const d = sol.summary.avg_hours_per_day - base.summary.avg_hours_per_day;
    const how = d >= 0.05 ? ['longer', 'plus longtemps'] : d <= -0.05 ? ['for less time', 'moins longtemps'] : ['for about the same time', 'à peu près aussi longtemps'];
    const gains = sol.province.map((r, i) => [r.hours_per_day - base.province[i].hours_per_day, r, base.province[i]]).filter(([g]) => g > 0.05).sort((a, b) => b[0] - a[0]).slice(0, 2);
    const places = gains.map(([, r, b]) => `<b>${name(r)}</b> (${num(b.hours_per_day, 1)} → ${num(r.hours_per_day, 1)} h)`).join(bi([' and ', ' et ']));
    return bi([`With your solutions, taps run ${how[0]} on average.`, `Avec vos solutions, l’eau coule ${how[1]} en moyenne.`])
      + (places ? bi([` The biggest gains are in ${places}.`, ` Les gains les plus forts concernent ${places}.`]) : '');
  }
  function hoursChart(base, sol, baseline) {
    const order = base.province.map((b, i) => ({ b, s: sol.province[i] })).sort((x, y) => y.b.hours_per_day - x.b.hours_per_day);
    const names = order.map(({ b }) => name(b)), data = [];
    if (!baseline) data.push({ type: 'scatter', x: order.flatMap(({ b, s }) => [b.hours_per_day, s.hours_per_day, null]), y: names.flatMap((n) => [n, n, null]), mode: 'lines', line: { color: C.grid, width: 6 }, hoverinfo: 'skip', showlegend: false });
    const add = (key, after) => data.push({
      type: 'scatter', x: order.map((o) => o[key].hours_per_day), y: names, name: l(after ? 'with' : 'bau'), mode: after || baseline ? 'markers+text' : 'markers',
      marker: { size: 13, color: after ? C.aqua : C.serious, symbol: after ? 'diamond' : 'circle', line: { color: C.surface, width: 2 } },
      text: order.map((o) => `${num(o[key].hours_per_day, 1)} h`), textposition: 'middle right', textfont: { color: C.text, size: 11 }, cliponaxis: false,
      customdata: order.map((o) => [o[key].worst_month_hours, o[key].months_rationed, o[key].population]),
      hovertemplate: `%{y}: %{x:.1f} h<br>min %{customdata[0]:.1f} h, %{customdata[1]} ${bi(['months', 'mois'])}<br>%{customdata[2]:,}<extra></extra>`,
    });
    add('b', false); if (!baseline) add('s', true);
    const lo = Math.min(...order.flatMap(({ b, s }) => [b.hours_per_day, s.hours_per_day]));
    return chart(330, data, { showlegend: true, margin: { t: 56, r: 54, b: 34, l: 4 }, xaxis: { range: [Math.max(0, lo - 2), 24.5], ticksuffix: ' h', showgrid: true, gridcolor: C.grid, nticks: 5 } }, l('hours_chart'));
  }
  function calendar(sol) {
    const pot = sol.monthly.filter((m) => m.kind === 'potable'), z = pot.map((m) => m.ratio.map((r) => 24 * r));
    return chart(330, [{ type: 'heatmap', x: P.monthLabels.map(bi), y: pot.map((m) => name(P.demands.find((d) => d.demand_id === m.id))), z, zmin: 12, zmax: 24, xgap: 2, ygap: 2, colorscale: HOURS_SCALE, showscale: false, hovertemplate: '%{y}, %{x}: %{z:.1f} h<extra></extra>', text: z.map((r) => r.map((v) => num(v))), texttemplate: '%{text}', textfont: { size: 10 } }], { xaxis: { tickangle: -60, dtick: 1 }, yaxis: { showgrid: false } }, l('calendar', { w: '' }));
  }
  function cutsChart(base, sol, baseline) {
    const bar = (res, key, color, show) => ({ type: 'bar', x: res.province.map(name), y: res.province.map((r) => r.breakdown_days_exposed), name: l(key), marker: { color, cornerradius: 3 }, ...(show ? { texttemplate: '%{y:.1f}', textposition: 'outside' } : {}), cliponaxis: false, hovertemplate: `%{x}: %{y:.1f}${bi([' d', ' j'])}<extra></extra>` });
    return chart(330, [bar(base, 'bau', C.serious, baseline), ...(baseline ? [] : [bar(sol, 'with', C.aqua, true)])], { showlegend: true, margin: { l: 8, r: 12, t: 44, b: 8 }, barmode: 'group', bargap: 0.35, bargroupgap: 0.08 }, l('break_chart'));
  }
  function sankey(sol) {
    const links = new Map(), kinds = Object.keys(site.useGroups), colorOf = new Map();
    const add = (from, to, v) => { const key = JSON.stringify([from, to]); links.set(key, (links.get(key) ?? 0) + v); };
    for (const kind of kinds) {
      const use = bi(site.useGroups[kind]), group = sol.monthly.filter((m) => m.kind === kind), total = {};
      for (const m of group) for (const [src, v] of Object.entries(m.from)) total[src] = (total[src] ?? 0) + v.reduce((a, b) => a + b, 0);
      for (const [src, v] of Object.entries(total)) {
        if (v < 0.5) continue;
        const label = bi(site.sourceNames[src] ?? site.springsName);
        colorOf.set(label, src === 'AQUIFER_TADLA' ? C.aqua : /HANSALI|OUIDANE|MASSIRA|HASSAN/.test(src) ? C.blue : C.orange);
        add(label, use, v);
      }
      const short = group.flatMap((m) => m.short).reduce((a, b) => a + b, 0);
      if (short > 0.5) { colorOf.set(l('unmet'), C.critical); add(l('unmet'), use, short); }
    }
    const pairs = [...links.keys()].map((key) => JSON.parse(key)), nodes = [...new Set(pairs.map((p) => p[0])), ...new Set(pairs.map((p) => p[1]))];
    return chart(420, [{
      type: 'sankey', arrangement: 'snap', textfont: { color: C.text, size: 12 }, valueformat: ',.0f', valuesuffix: ' Mm³',
      node: { label: nodes, pad: 16, thickness: 16, line: { color: C.surface, width: 1 }, color: nodes.map((n) => colorOf.get(n) ?? C.muted), hovertemplate: '%{label}: %{value}<extra></extra>' },
      link: { source: pairs.map((p) => nodes.indexOf(p[0])), target: pairs.map((p) => nodes.indexOf(p[1])), value: [...links.values()], color: pairs.map((p) => (p[0] === l('unmet') ? rgba(C.critical, 0.35) : rgba(C.muted, 0.2))), hovertemplate: '%{source.label} → %{target.label}: %{value}<extra></extra>' },
    }], {}, l('flows', { w: '' }));
  }
  function storageChart(base, sol, baseline) {
    const color = { HANSALI: C.blue, BIN_EL_OUIDANE: C.orange, AL_MASSIRA: C.aqua }, x = P.monthLabels.map(bi);
    return chart(320, sol.storage.flatMap((r, i) => [
      ...(baseline ? [] : [{ type: 'scatter', x, y: base.storage[i].fill, mode: 'lines', showlegend: false, name: `${r.name} (${l('bau')})`, line: { color: color[r.id], width: 1.5, dash: 'dot' }, hovertemplate: '%{y:.0f}%' }]),
      { type: 'scatter', x, y: r.fill, mode: 'lines+markers', name: r.name, line: { color: color[r.id], width: 2.5 }, marker: { size: 7 }, hovertemplate: '%{y:.0f}%' },
    ]), { hovermode: 'x unified', margin: { l: 8, r: 12, t: 44, b: 8 }, yaxis: { ticksuffix: '%', rangemode: 'tozero' } }, l('storage_base'));
  }
  function causes(base, sol, baseline) {
    const s = sol.summary, b = base.summary, cap = P.reservoirs.reduce((a, r) => a + r.capacity_mm3, 0);
    const active = Object.entries(P.levers).filter(([key, spec]) => sim.levers[key] !== spec.default).map(([key, spec]) => row(esc(plain(bi(spec.title))), esc(bi(spec.help)), lever(spec.fmt, sim.levers[key])));
    const block = (title, body) => `<div><h4 class="panel-title">${title}</h4>${body}</div>`;
    return `<h4 class="group-title">${l('story_title')}</h4>` + cols('1fr 1fr 1fr',
      block(l('story_pressure'), facts([[l('story_rain'), pct(100 + s.rain_anomaly_pct)], [l('story_inflow'), pct(100 * s.inflow_total / P.inflowNormal)], [l('story_storage'), pct(100 * s.start_storage / cap)]], { stack: true })),
      block(l('story_response'), active.length ? rows(active) : `<p class="note">${l('story_no_levers')}</p>`),
      block(l('story_impact'), baseline ? `<p class="note">${l('same')}</p>` : `<p class="note">${l('story_bau_label')}</p>${facts([[l('story_service'), `${num(b.avg_hours_per_day, 1)} ${l('story_hours_suffix')}`], [l('story_severe'), thousands(b.people_severe)]], { stack: true })}`));
  }

  sync(); update();
}
