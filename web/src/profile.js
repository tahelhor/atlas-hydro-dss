// The river's long profile with live dam levels (SVG). JavaScript version of src/app/river_profile.py.
import { esc, lang, num, pct } from './format.js';

const INK = '#12303A', SECONDARY = '#47616A', WATER = '#1B6CA8', GROUND = '#EFE9DD', CONTOUR = '#9A5B34';
let clips = 0;

/** levels: { HANSALI: [now %, day 30 %], BIN_EL_OUIDANE: …, AL_MASSIRA: … } */
export function profileSvg(profile, levels, names, compact) {
  const fr = lang() === 'fr';
  const now = fr ? 'Aujourd’hui' : 'Now', future = fr ? 'J+30' : 'Day 30';
  const note = fr ? 'Hauteurs des barrages hors échelle.' : 'Dam heights are not to scale.';
  const desc = fr ? `Des sources de l’Atlas à ${names.AL_MASSIRA} via Khénifra. ${names.BIN_EL_OUIDANE} est sur l’affluent El Abid.`
    : `From the Atlas springs through Khénifra to ${names.AL_MASSIRA}. ${names.BIN_EL_OUIDANE} is on the El Abid tributary.`;
  const [width, height, left, right, base, scale] = compact ? [360, 439, 53, 343, 350, 0.25] : [1200, 306, 78, 1176, 245, 0.17];
  const size = compact ? 13 : 16, { km, m: metres, marks } = profile, total = km.at(-1);
  const x = (d) => left + (right - left) * d / total, y = (z) => base - scale * z;
  const station = (key) => {
    const d = marks[key], i = km.findIndex((v) => v >= d), f = (d - km[i - 1]) / (km[i] - km[i - 1]);
    return [x(d), y(metres[i - 1] + f * (metres[i] - metres[i - 1]))];
  };
  const out = [];
  const text = (a, b, value, { anchor = 'start', font = size, color = SECONDARY, water = false, bold = false } = {}) => out.push(`<text x="${a.toFixed(2)}" y="${b.toFixed(2)}" text-anchor="${anchor}" font-size="${font}" fill="${color}"${water ? ' class="map-water"' : ''}${bold ? ' font-weight="700"' : ''}>${esc(value)}</text>`);
  const line = (d, color, weight = 1) => out.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="${weight}"/>`);
  const dot = (a, b) => out.push(`<circle cx="${a.toFixed(2)}" cy="${b.toFixed(2)}" r="3.5" fill="white" stroke="${WATER}" stroke-width="2"/>`);
  const points = km.map((d, i) => [x(d), y(metres[i])]);
  const path = (pts) => 'M' + pts.map(([a, b]) => `${a.toFixed(2)},${b.toFixed(2)}`).join(' ');

  out.push(`<path d="${path(points)} V${base} H${left} Z" fill="${GROUND}"/><g opacity=".42">`);
  for (const f of [0.78, 0.52, 0.26]) line(path(points.map(([a, b]) => [a, base - f * (base - b)])), CONTOUR);
  out.push('</g>');
  for (const z of [1200, 800, 400]) { text(left - 8, y(z) + 5, `${z} m`, { anchor: 'end' }); line(`M${left - 4} ${y(z)} h8`, SECONDARY); }
  line(`M${left} ${base} H${right}`, CONTOUR);
  for (const d of [0, 100, 200, 300, total]) {
    const end = d === total;
    line(`M${x(d)} ${base} v5`, CONTOUR);
    text(end ? x(d) + 9 : x(d), base + 22, end ? `${num(d, Number.isInteger(d) ? 0 : 1)} km` : String(d), { anchor: end ? 'end' : 'middle' });
  }
  for (let i = 0; i < points.length - 1; i += 10) line(path(points.slice(i, i + 11)), WATER, 2 + i / 50);
  dot(...points[0]);
  text(left + 9, compact ? 22 : 26, fr ? 'Sources de l’Atlas' : 'Atlas springs');
  const [ka, kb] = station('KHENIFRA');
  dot(ka, kb); text(ka, kb - 14, 'Khénifra', { anchor: compact ? 'start' : 'middle' });
  text(compact ? 77 : 490, compact ? 72 : 142, 'Oum Er-Rbia', { font: compact ? 16 : 24, color: WATER, water: true });
  // The tributary is schematic: only its junction has a distance along the main river.
  const [cx, cy] = station('CONFLUENCE'), [bx, by] = compact ? [226, 116] : [772, 127], bend = compact ? cx : cx - 15;
  line(`M${bx - 52} ${by - 14} Q${bx - 31} ${by} ${bx} ${by} C${bend} ${by + 20} ${bend - 12} ${cy - 24} ${cx} ${cy}`, WATER, 3);
  dot(cx, cy);
  text(compact ? bx + 42 : bx + 104, compact ? by + 8 : by - 12, 'El Abid', { font: compact ? 16 : 21, color: WATER, water: true });

  const percent = (v) => pct(v, Math.abs(v - Math.round(v)) < 0.05 ? 0 : 1);
  const dam = (key, [a, b], tx, ty, anchor = 'start') => {
    const [current, projected] = levels[key].map((v) => Math.max(0, Math.min(100, v)));
    const [h, w] = compact ? [38, 33] : [54, 90], top = b - h, depth = h * current / 100, tick = b - h * projected / 100;
    const basin = `M${a - w} ${top} H${a} V${b} h${-w * 0.32} Z`, clip = `pool-${++clips}`;
    out.push(`<g data-dam="${key}"><clipPath id="${clip}"><path d="${basin}"/></clipPath><path d="${basin}" fill="#DFEBF1" stroke="#86B7DB"/><rect x="${a - w}" y="${b - depth}" width="${w}" height="${depth}" fill="${WATER}" clip-path="url(#${clip})"/><path d="M${a - 2} ${top - 3} h5 l3 ${h + 7} h-8 Z" fill="${INK}"/>`);
    line(`M${a - 8} ${tick} h19`, 'white', 5); line(`M${a - 8} ${tick} h19`, CONTOUR, 2.5);
    text(tx, ty, names[key], { anchor, font: compact ? 15 : 23, color: INK, water: true });
    text(tx, ty + (compact ? 21 : 30), percent(current), { anchor, font: compact ? 18 : 26, color: WATER, bold: true });
    out.push('</g>');
    return `${names[key]}. ${now} ${percent(current)}, ${future} ${percent(projected)}.`;
  };
  const [hx, hy] = station('HANSALI');
  const said = [dam('HANSALI', [hx, hy], hx + 16, hy - (compact ? 12 : 64)), dam('BIN_EL_OUIDANE', [bx, by], compact ? bx + 16 : bx, compact ? 42 : 29, 'middle')];
  if (compact) out.push(`<rect x="203" y="292" width="140" height="49" fill="${GROUND}"/>`);
  said.push(dam('AL_MASSIRA', station('AL_MASSIRA'), right - 6, compact ? 311 : 94, 'end'));
  const legend = base + 51, offset = left + 136;
  line(`M${left} ${legend - 5} h15`, WATER, 8); text(left + 24, legend, now);
  line(`M${offset} ${legend - 5} h18`, CONTOUR, 2.5); text(offset + 26, legend, future);
  text(compact ? left : right, compact ? legend + 24 : legend, note, { anchor: compact ? 'start' : 'end' });
  return `<svg role="img" viewBox="0 0 ${width} ${height}" stroke-linejoin="round" stroke-linecap="round"><title>${fr ? 'Profil en long de l’Oum Er-Rbia' : 'Oum Er-Rbia longitudinal profile'}</title><desc>${esc([desc, ...said, note].join(' '))}</desc>${out.join('')}</svg>`;
}
