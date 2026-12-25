// Design kit: colours, page blocks (as HTML strings) and charts. Same look as src/app/ui.py.
import { esc, lang } from './format.js';

export const C = {
  surface: '#FFFFFF', ground: '#E8EEED', text: '#12303A', text2: '#47616A', muted: '#5F747C', grid: '#D9E2E3',
  blue: '#1B6CA8', orange: '#C96F1A', aqua: '#2F9A6E', good: '#2F7D4F', warning: '#A86A08', serious: '#C2571F', critical: '#B83A26',
  divBlue: '#2A6FA8', divMid: '#E6E3DA', snow: '#8FB3CC',
};
export const USE_COLORS = { potable: C.blue, irrigation: C.orange, ecological: C.aqua };
export const STRESS = [[0, '#F5E6DE'], [0.5, '#DE9A7D'], [0.75, '#C25B3E'], [1, '#8A2A1A']];
// tap-water hours, 12 -> 24 h (neutral at 20.5 h). Same stops as STOPS in basin_story/story.js.
export const HOURS_SCALE = [[0, '#B83A26'], [0.417, '#DE8468'], [0.708, '#E6E3DA'], [0.875, '#86B7DB'], [1, '#2A6FA8']];
export const rgba = (hex, a) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join()},${a})`;

// ---------------------------------------------------------------- blocks
export const pageHead = (title, lead = '', first = false) => `<div class="page-head${first ? ' lead-page' : ''}"><h1>${title}</h1>${lead ? `<p>${lead}</p>` : ''}</div>`;
export const section = (topic, claim, lead) => `<div class="section"><h2>${topic}</h2><p class="claim">${claim}</p><p>${lead}</p></div>`;
export const panel = (title, body, { note = '', cls = '' } = {}) => `<section class="panel ${cls}">${title ? `<h3 class="panel-title">${title}</h3>` : ''}${note ? `<p class="panel-note">${note}</p>` : ''}${body}</section>`;
export const cols = (template, ...items) => `<div class="cols" style="--cols:${template}">${items.join('')}</div>`;
export const facts = (items, { stack = false, perRow = 0 } = {}) => `<div class="facts${stack ? ' stack' : ''}" style="--n:${perRow || items.length}">${items.map(([label, value, sub = '']) => `<div class="fact"><div class="fact-label">${label}</div><div class="fact-value">${value}</div><div class="fact-sub">${sub}</div></div>`).join('')}</div>`;
export const row = (title, body, meta = '', open = false) => `<details${open ? ' open' : ''}><summary><span class="row-title">${title}</span><span class="row-meta">${meta}</span></summary><div class="row-body">${body}</div></details>`;
export const rows = (items) => `<div class="rows">${items.join('')}</div>`;
export const expander = (title, body, cls = '', open = false) => `<details class="expander ${cls}"${open ? ' open' : ''}><summary>${title}</summary><div class="expander-body">${body}</div></details>`;
export const severity = (level, label) => `<span class="sev" style="--sev:${[C.muted, C.warning, C.serious, C.critical][level]}">${label}</span>`;
export const segmented = (name, label, options, value) => `<div class="segmented" role="radiogroup" aria-label="${esc(label)}">${options.map(([v, text]) => `<label><input type="radio" name="${name}" value="${v}"${v === value ? ' checked' : ''}><span>${text}</span></label>`).join('')}</div>`;
export const slider = (name, label, { min, max, step }, value, shown, help = '') => `<div class="slider"><div class="slider-top"><label for="${name}">${label}</label>${help ? `<button type="button" class="help" aria-expanded="false" aria-controls="${name}-help" aria-label="${lang() === 'fr' ? 'Aide' : 'Help'}">?</button>` : ''}<output id="${name}-out">${shown}</output></div><input type="range" id="${name}" name="${name}" min="${min}" max="${max}" step="${step}" value="${value}" aria-valuetext="${esc(shown)}"${help ? ` aria-describedby="${name}-help"` : ''}>${help ? `<p class="note" id="${name}-help" hidden>${help}</p>` : ''}</div>`;
export const table = (head, body, cls = '') => `<div class="table-wrap ${cls}" tabindex="0"><table><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
export const meter = (value, text) => `<span class="meter"><i style="width:${Math.max(0, Math.min(100, value))}%"></i></span><span class="meter-text">${text}</span>`;

/** The few Markdown marks used in the shared texts: bold, italic, code, lists, paragraphs. */
export function markdown(text) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>').replace(/`(.+?)`/g, '<code>$1</code>');
  return text.split('\n\n').map((p) => (p.startsWith('- ') ? `<ul>${p.split('\n').map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>` : `<p>${inline(p)}</p>`)).join('');
}

// ---------------------------------------------------------------- figures
let queue = [], nextId = 0;
const observer = new ResizeObserver((entries) => {
  for (const { target, contentRect } of entries) {
    const w = Math.round(contentRect.width);
    if (w && target.__w !== w) { target.__w = w; target.__draw?.(target, w); }
  }
});
/** A figure drawn once its box is on the page and again when its width changes: draw(element, width). */
export function figure(height, draw, label = '') {
  const id = `fig-${++nextId}`;
  queue.push([id, draw]);
  return `<div class="figure" id="${id}" style="min-height:${height}px"${label ? ` role="img" aria-label="${esc(label)}"` : ''}></div>`;
}
/** Put HTML on the page, then draw the figures it contains. */
export function mount(el, html) {
  for (const old of el.querySelectorAll('.figure')) { observer.unobserve(old); if (old.__plot) plotly().then((P) => P.purge(old)); }
  el.innerHTML = html;
  const mine = queue; queue = [];
  for (const [id, draw] of mine) { const box = document.getElementById(id); if (box) { box.__draw = draw; observer.observe(box); } }
}

let plotlyPromise;
export const plotly = () => (plotlyPromise ??= import('./plotly.js').then((m) => m.default));

const FONT = 'Schibsted Grotesk Variable, Segoe UI, sans-serif';
const XAXIS = { showgrid: false, linecolor: C.grid, tickcolor: C.grid, zeroline: false, automargin: true };
const YAXIS = { gridcolor: C.grid, gridwidth: 1, zeroline: false, linecolor: C.grid, automargin: true };
export function chart(height, data, layout = {}, label = '') {
  const { xaxis, yaxis, ...rest } = layout;
  const full = {
    height, paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)', separators: lang() === 'fr' ? ',\u202f' : '.,',
    font: { color: C.text2, size: 13, family: FONT }, margin: { l: 8, r: 12, t: 24, b: 8 },
    hoverlabel: { bgcolor: C.surface, bordercolor: C.grid, font: { color: C.text } }, dragmode: false,
    legend: { orientation: 'h', yanchor: 'bottom', y: 1.01, x: 0, bgcolor: 'rgba(0,0,0,0)', font: { color: C.text2 } },
    ...rest, xaxis: { ...XAXIS, fixedrange: true, ...xaxis }, yaxis: { ...YAXIS, fixedrange: true, ...yaxis },
  };
  const config = { displayModeBar: false, locale: lang() };
  return figure(height, async (el, width) => {
    const P = await plotly();
    if (!el.isConnected) return;
    el.__plot = true;
    await P.react(el, data, { ...full, width }, config);
  }, label);
}
/** Vertical or horizontal reference line for a chart layout. */
export const vline = (x) => ({ type: 'line', x0: x, x1: x, y0: 0, y1: 1, yref: 'paper', line: { color: C.muted, width: 1 } });
