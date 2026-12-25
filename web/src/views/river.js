// River forecast: 92 days of flow and the 30-day ensemble forecast at each measuring point.
import { bi, esc, fill } from '../format.js';
import { C, USE_COLORS, chart, cols, markdown, mount, pageHead, panel, rgba, vline } from '../ui.js';

export function render(el, { site, live, state }) {
  const t = (key, vars) => fill(bi(site.strings[key]), vars), nodes = site.ops.nodes;
  state.node ??= 'DAM_AL_MASSIRA';
  mount(el, `<div class="head-row">${pageHead(t('h_page'), t('h_lead'))}<label class="field">${t('node')}<select id="river-node">${nodes.map((n) => `<option value="${n.node_id}"${n.node_id === state.node ? ' selected' : ''}>${esc(n.name)}</option>`).join('')}</select></label></div><div id="river-charts"></div>`);
  const draw = () => {
    const h = live.rows.filter((r) => r.node_id === state.node).sort((a, b) => (a.date < b.date ? -1 : 1));
    const hist = h.filter((r) => !r.is_forecast), fc = h.filter((r) => r.is_forecast), today = fc[0].date;
    const x = (a) => a.map((r) => r.date), y = (a, c) => a.map((r) => r[c]), line = [...hist.slice(-1), ...fc];
    const top = { l: 8, r: 12, t: 44, b: 8 }, unit = ' m³/s';
    const flow = chart(380, [
      { type: 'scatter', x: x(fc), y: y(fc, 'discharge_p25_m3s'), mode: 'lines', line: { width: 0, color: rgba(C.blue, 0.5) }, name: 'p25', showlegend: false, hovertemplate: `%{y:.2f}${unit}` },
      { type: 'scatter', x: x(fc), y: y(fc, 'discharge_p75_m3s'), mode: 'lines', line: { width: 0, color: rgba(C.blue, 0.5) }, fill: 'tonexty', fillcolor: rgba(C.blue, 0.2), name: 'p75', showlegend: false, hovertemplate: `%{y:.2f}${unit}` },
      { type: 'scatter', x: [null], y: [null], mode: 'markers', marker: { size: 12, symbol: 'square', color: rgba(C.blue, 0.2) }, name: t('h_band') },
      { type: 'scatter', x: x(hist), y: y(hist, 'river_discharge_m3s'), mode: 'lines', line: { width: 2, color: C.text2 }, name: t('h_hist'), hovertemplate: `%{y:.2f}${unit}` },
      { type: 'scatter', x: x(line), y: y(line, 'river_discharge_m3s'), mode: 'lines', line: { width: 2, color: C.blue, dash: 'dot' }, name: t('h_fc'), hovertemplate: `%{y:.2f}${unit}` },
    ], { hovermode: 'x unified', margin: { ...top, t: 64 }, yaxis: { rangemode: 'tozero' }, shapes: [vline(today)], annotations: [{ x: today, y: 1, yref: 'paper', xanchor: 'left', yanchor: 'top', text: t('h_forecast'), showarrow: false, font: { color: C.muted, size: 11 } }] }, t('h_page'));
    const met = chart(270, [
      { type: 'bar', x: x(h), y: y(h, 'precipitation_mm'), name: t('precip'), marker: { color: C.blue, cornerradius: 2 }, hovertemplate: '%{y:.1f} mm' },
      { type: 'scatter', x: x(h), y: y(h, 'et0_fao_mm'), name: 'FAO-56 ET0', mode: 'lines', line: { width: 2, color: USE_COLORS.irrigation }, hovertemplate: '%{y:.2f} mm' },
    ], { hovermode: 'x unified', bargap: 0.25, margin: top, shapes: [vline(today)] }, t('h_drivers'));
    const soil = chart(270, [{ type: 'scatter', x: x(h), y: y(h, 'soil_moisture_deep_m3m3'), mode: 'lines', line: { width: 2, color: USE_COLORS.ecological }, name: t('h_soil_series'), hovertemplate: '%{y:.3f} m³/m³' }], { hovermode: 'x unified', showlegend: false, shapes: [vline(today)] }, t('h_soil'));
    const name = nodes.find((n) => n.node_id === state.node).name;
    mount(el.querySelector('#river-charts'), panel(t('h_title', { name: esc(name) }), flow) + cols('1fr 1fr', panel(t('h_drivers'), met), panel(t('h_soil'), soil))
      + `<div class="note">${markdown(t('h_caption').replace(/ \([^()]*`weather_is_filled`\)/, ''))}</div>`);
  };
  el.querySelector('select').onchange = ({ target }) => { state.node = target.value; draw(); };
  draw();
}
