// Drawn maps of the region: province shapes, rivers, dams. No tiles to download.
import { esc } from './format.js';
import { C } from './ui.js';

const my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * (180 / Math.PI);

/** Draws into `el`. bounds: { lon: [a, b], lat: [a, b] }; layers get the projection and return SVG. */
export function drawMap(el, width, height, { lon, lat }, layers) {
  const s = Math.min(width / (lon[1] - lon[0]), height / (my(lat[1]) - my(lat[0])));
  const dx = (width - s * (lon[1] - lon[0])) / 2, dy = (height - s * (my(lat[1]) - my(lat[0]))) / 2;
  const xy = ([a, b]) => [dx + s * (a - lon[0]), dy + s * (my(lat[1]) - my(b))];
  const path = (pts) => 'M' + pts.map((p) => xy(p).map((v) => v.toFixed(1)).join()).join('L');
  el.innerHTML = `<svg class="map-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${layers.map((f) => f(xy, path)).join('')}</svg><div class="map-tip" hidden></div>`;
  const tip = el.querySelector('.map-tip');
  const show = (e) => {
    const target = e.target.closest('[data-tip]');
    tip.hidden = !target;
    if (!target) return;
    tip.textContent = target.dataset.tip;
    const box = el.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
    tip.style.left = `${Math.max(0, Math.min(x + 12, width - tip.offsetWidth))}px`;
    tip.style.top = `${Math.max(0, y > height / 2 ? y - tip.offsetHeight - 10 : y + 14)}px`;
  };
  el.onpointermove = show; el.onpointerdown = show; el.onpointerleave = () => { tip.hidden = true; };
}

export const provinceShapes = (geojson, fill = () => C.ground, tip = null) => (xy, path) => geojson.features.map((f) => {
  const id = f.properties.province_id;
  const d = f.geometry.coordinates.flat().map((ring) => path(ring) + 'Z').join('');
  return `<path d="${d}" fill="${fill(id)}" stroke="${C.surface}" stroke-width="1.5" fill-rule="evenodd" data-province="${id}"${tip ? ` data-tip="${esc(tip(id))}"` : ''}/>`;
}).join('');
export const rivers = (courses, width) => (xy, path) => Object.values(courses).map((c) => `<path d="${path(c)}" fill="none" stroke="${C.blue}" stroke-width="${width}" stroke-linejoin="round" pointer-events="none"/>`).join('');
/** items: { at: [lon, lat], text, sub?, color?, size?, anchor?, dx?, dy?, water? } */
export const labels = (items) => (xy) => items.map((l) => {
  const [x, y] = xy(l.at), tx = x + (l.dx ?? 0), ty = y + (l.dy ?? 0);
  return `<text x="${tx}" y="${ty}" text-anchor="${l.anchor ?? 'middle'}" fill="${l.color ?? C.text}" font-size="${l.size ?? 13}" class="${l.water ? 'map-water' : 'map-label'}" pointer-events="none">${esc(l.text)}${l.sub ? `<tspan x="${tx}" dy="1.25em" class="map-sub">${esc(l.sub)}</tspan>` : ''}</text>`;
}).join('');
export const dots = (items) => (xy) => items.map((d) => {
  const [x, y] = xy(d.at);
  return `<circle cx="${x}" cy="${y}" r="${d.r}" fill="${d.color}" stroke="${C.surface}" stroke-width="1.5"${d.tip ? ` data-tip="${esc(d.tip)}"` : ''}/>`;
}).join('');
