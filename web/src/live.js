// Live river and weather data: download, transform and check. JavaScript version of
// src/ingestion/fetch_hydro_climate.py and validator.py; test/models.test.js compares them.
const M3S_TO_MM3 = 0.0864;
const WEATHER = { precipitation_sum: 'precipitation_mm', snowfall_sum: 'snowfall_cm', temperature_2m_max: 'temperature_max_c', et0_fao_evapotranspiration: 'et0_fao_mm' };
const SOIL = 'soil_moisture_deep_m3m3';
const scale = (v) => (v === null ? null : v * M3S_TO_MM3);

function checkPayload(raw, block, vars) {
  const b = raw?.[block];
  if (!Array.isArray(b?.time) || !b.time.length) throw new Error(`no ${block} time axis`);
  for (const v of vars) if (!Array.isArray(b[v]) || b[v].length !== b.time.length) throw new Error(`${block} variable ${v} missing or misaligned`);
  for (let i = 1; i < b.time.length; i++) if (b.time[i] <= b.time[i - 1]) throw new Error('time axis is not sorted and unique');
  return b;
}

export function transformNode(api, historyDays, nodeId, glofasRaw, weatherRaw) {
  const g = checkPayload(glofasRaw, 'daily', api.glofasDaily);
  const w = checkPayload(weatherRaw, 'daily', api.weatherDaily);
  const h = checkPayload(weatherRaw, 'hourly', api.weatherHourly);
  const soil = new Map();
  h.time.forEach((ts, i) => {
    const v = h[api.weatherHourly[0]][i];
    if (v === null) return;
    const s = soil.get(ts.slice(0, 10)) ?? [0, 0];
    soil.set(ts.slice(0, 10), [s[0] + v, s[1] + 1]);
  });
  const weather = new Map(w.time.map((d, i) => [d, {
    ...Object.fromEntries(Object.entries(WEATHER).map(([from, to]) => [to, w[from][i]])),
    [SOIL]: soil.has(d) ? soil.get(d)[0] / soil.get(d)[1] : null,
  }]));
  const first = g.time[Math.min(historyDays, g.time.length - 1)];
  const carried = {};
  return g.time.map((date, i) => {
    const fc = date >= first;
    const hist = g.river_discharge[i], avg = g.river_discharge_mean[i];
    const flow = fc ? avg ?? hist : hist ?? avg;
    const p25 = g.river_discharge_p25[i], p75 = g.river_discharge_p75[i];
    const met = weather.get(date) ?? {};
    const row = {
      node_id: nodeId, date, is_forecast: fc, river_discharge_m3s: flow, discharge_p25_m3s: p25, discharge_p75_m3s: p75,
      inflow_mm3: scale(flow), inflow_p25_mm3: scale(p25), inflow_p75_mm3: scale(p75),
      weather_is_filled: fc && (met.et0_fao_mm ?? null) === null,
    };
    // weather ends after 16 days: later forecast days carry the last value and are flagged
    for (const c of [...Object.values(WEATHER), SOIL]) {
      if ((met[c] ?? null) !== null) carried[c] = met[c];
      row[c] = met[c] ?? (fc ? carried[c] ?? null : null);
    }
    return row;
  });
}

const BOUNDS = {
  river_discharge_m3s: [0, 20000], discharge_p25_m3s: [0, 20000], discharge_p75_m3s: [0, 20000],
  precipitation_mm: [0, 500], snowfall_cm: [0, 300], temperature_max_c: [-30, 60], et0_fao_mm: [0, 20], [SOIL]: [0, 1],
};

export function checkRows(rows) {
  const clean = [], rejections = [], warnings = [];
  for (const r of rows) {
    const why = [];
    if (r.river_discharge_m3s === null) why.push('river_discharge_m3s: missing');
    for (const [c, [a, b]] of Object.entries(BOUNDS)) {
      const v = r[c];
      if (v !== null && !(Number.isFinite(v) && v >= a && v <= b)) why.push(`${c}: ${v} outside [${a}, ${b}]`);
    }
    if (r.discharge_p25_m3s !== null && r.discharge_p75_m3s !== null && r.discharge_p25_m3s > r.discharge_p75_m3s + 1e-9) why.push('p25 above p75');
    if (why.length) rejections.push({ node_id: r.node_id, date: r.date, reason: why.join('; ') }); else clean.push(r);
  }
  for (let i = 1; i < clean.length; i++) {
    const a = clean[i - 1], b = clean[i];
    if (a.node_id === b.node_id && b.river_discharge_m3s > 50 && b.river_discharge_m3s > 10 * Math.max(a.river_discharge_m3s, 0.01)) warnings.push(`${b.node_id} ${b.date}`);
  }
  return { rows: clean, received: rows.length, rejections, warnings };
}

async function getJson(url, params) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${url}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { final: res.status < 500 && res.status !== 429 });
      return await res.json();
    } catch (err) {
      if (err.final || attempt === 3) throw err;
      await new Promise((ok) => setTimeout(ok, 500 * 2 ** (attempt - 1)));
    }
  }
}

export async function fetchLive(C) {
  const api = C.api;
  const rows = await Promise.all(C.nodes.map(async (n) => {
    const [g, w] = await Promise.all([
      getJson(api.glofasUrl, { latitude: n.glofas_lat, longitude: n.glofas_lon, daily: api.glofasDaily.join(), past_days: C.historyDays, forecast_days: api.glofasDays }),
      getJson(api.weatherUrl, { latitude: n.lat, longitude: n.lon, daily: api.weatherDaily.join(), hourly: api.weatherHourly.join(), past_days: C.historyDays, forecast_days: api.weatherDays, timezone: api.timezone }),
    ]);
    return transformNode(api, C.historyDays, n.node_id, g, w);
  }));
  const checked = checkRows(rows.flat());
  if (!C.nodes.every((n) => checked.rows.some((r) => r.node_id === n.node_id && r.is_forecast))) throw new Error('a measuring point has no usable forecast');
  return { fetched: new Date().toISOString(), ...checked };
}
