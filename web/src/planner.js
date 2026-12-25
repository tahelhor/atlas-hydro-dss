// 12-month drought planner. JavaScript version of src/models/regional_planner.py (same linear program):
// change both together; test/models.test.js compares them.
import { LP } from './lp.js';

const T = [...Array(12).keys()];
const sum = (a) => a.reduce((x, y) => x + y, 0);
const mean = (a) => sum(a) / a.length;
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const PROVINCE_ORDER = (climate) => Object.keys(climate);

export const defaults = (P) => Object.fromEntries(Object.entries(P.levers).map(([k, s]) => [k, s.default]));
export const isBaseline = (P, lv) => Object.entries(P.levers).every(([k, s]) => lv[k] === s.default);

// ---------------------------------------------------------------- archive
const hyOf = (ym) => { const [y, m] = ym.split('-').map(Number); return m >= 9 ? y + 1 : y; };

/** { hy: { col: [12 monthly values, Sept → Aug] } }, complete years only. */
function byYear(series, cols) {
  const out = {};
  series.month.forEach((ym, i) => {
    const y = (out[hyOf(ym)] ??= Object.fromEntries(cols.map((c) => [c, []])));
    for (const c of cols) y[c].push(series[c][i]);
  });
  for (const y of Object.keys(out)) if (out[y][cols[0]].length !== 12) delete out[y];
  return out;
}

const CLIMATE = ['precip_mm', 'snow_cm', 'tmean_c', 'et0_mm'];

export function prepareHistory(history) {
  const map = (o, cols) => Object.fromEntries(Object.entries(o).map(([k, s]) => [k, byYear(s, cols)]));
  const climate = map(history.climate, CLIMATE), discharge = map(history.discharge, ['volume_mm3']);
  const all = [...Object.values(climate), ...Object.values(discharge)];
  const years = Object.keys(all[0]).filter((y) => all.every((s) => s[y])).map(Number).sort((a, b) => a - b);
  return { climate, discharge, years };
}

export function yearInputs(P, hist, year) {
  const { climate, discharge } = hist;
  const [r0, r1] = P.refYears;
  const ref = (o) => Object.keys(o).filter((y) => y >= r0 && y <= r1);
  const massira = discharge.DAM_AL_MASSIRA;
  const cal = P.inflowNormal / mean(ref(massira).map((y) => sum(massira[y].volume_mm3)));
  const vol = (node) => discharge[node][year].volume_mm3.map((v) => v * cal);
  const h = vol('DAM_AHMED_EL_HANSALI'), b = vol('DAM_BIN_EL_OUIDANE'), m = vol('DAM_AL_MASSIRA');
  const ids = PROVINCE_ORDER(climate);
  const annual = (p, y) => climate[p][y] && sum(climate[p][y].precip_mm);
  const normal = Object.fromEntries(ids.map((p) => [p, mean(ref(climate[p]).map((y) => annual(p, y)))]));
  const factor = (y) => Object.fromEntries(ids.map((p) => [p, climate[p][y] ? annual(p, y) / normal[p] : 1]));
  const col = (c) => Object.fromEntries(ids.map((p) => [p, climate[p][year][c]]));
  return {
    year,
    // GloFAS at Al Massira already includes the upstream rivers: keep the residual only
    inflow: { HANSALI: h, BIN_EL_OUIDANE: b, AL_MASSIRA: m.map((v, i) => Math.max(v - h[i] - b[i], 0)) },
    rain: factor(year), rainPrev: factor(year - 1), et0: col('et0_mm'), precip: col('precip_mm'),
    rainMm: mean(ids.map((p) => annual(p, year))), normalRainMm: mean(Object.values(normal)),
  };
}

// ---------------------------------------------------------------- demand and supply
const tapShare = (d, lv) => d.rural_tap_pct + (1 - d.rural_tap_pct) * lv.rural_connection_pct / 100;

function potableDemand(P, lv) {
  const eff = Math.min(P.efficiency + lv.leak_reduction_pts / 100, 0.95);
  return Object.fromEntries(P.demands.map((d) => {
    const tap = tapShare(d, lv);
    const litres = d.urban_pop * P.urbanLpcd + d.rural_pop * (tap * P.ruralLpcd + (1 - tap) * P.noTapLpcd);
    const annual = litres * 365 / 1e9 / eff * (1 - lv.demand_saving_pct / 100);
    return [d.demand_id, T.map((m) => annual * P.potableFactor[m] * P.monthDays[m] / 365)];
  }));
}

function irrigationDemand(P, inp, lv) {
  return Object.fromEntries(P.irrigation.map((q) => {
    const eff = q.efficiency_surface + lv.drip_conversion_pct / 100 * Math.max(q.efficiency_drip - q.efficiency_surface, 0);
    const et0 = inp.et0[q.climate_province], p = inp.precip[q.climate_province];
    return [q.demand_id, T.map((m) => q.area_ha * Math.max(q.kc[m] * et0[m] - 0.75 * p[m], 0) * 1e-5 / eff)];
  }));
}

function exportDemand(P, lv) {
  let left = lv.desal_mm3;
  return Object.fromEntries(P.exports.map((e) => {
    let annual = e.annual_mm3;
    if (e.desal_substitutable) {
      const cut = Math.min(left, e.demand_id.startsWith('EXP_POT') ? annual : Math.min(annual, P.desalIrrCap));
      annual -= cut; left -= cut;
    }
    return [e.demand_id, T.map((m) => annual * e.monthly_profile[m])];
  }));
}

const kindOf = (id) => (id.startsWith('POT_') ? 'potable' : id.startsWith('IRR_') ? 'irrigation'
  : id.startsWith('EXP_POT') ? 'export_potable' : 'export_irrigation');

// ---------------------------------------------------------------- solve
export function solvePlan(P, highs, inp, fills, lv) {
  const W = P.weights, lp = new LP();
  const demand = { ...potableDemand(P, lv), ...irrigationDemand(P, inp, lv), ...exportDemand(P, lv) };
  const ids = Object.keys(demand);
  const links = [...P.demands, ...P.irrigation, ...P.exports].flatMap((d) => d.links);
  const flows = links.map((lk) => T.map((t) => {
    const frac = P.monthDays[t] / 365;
    const cap = lk.interconnect ? lv.interconnection_mm3 * lk.share * frac : lk.cap_mm3_yr === null ? Infinity : lk.cap_mm3_yr * frac;
    return lp.variable(0, cap);
  }));
  const from = (source, t, c = 1) => links.flatMap((lk, i) => (lk.source_id === source ? [[flows[i][t], c]] : []));
  const to = (d, t) => links.flatMap((lk, i) => (lk.demand_id === d ? [[flows[i][t], 1]] : []));

  for (const d of ids) {
    const k = kindOf(d);
    for (const t of T) {
      const short = lp.variable(), deep = lp.variable();
      lp.constrain([...to(d, t), [short, 1]], '=', demand[d][t]);
      lp.constrain([[deep, 1], [short, -1]], '>=', -W.tranche_share[k] * demand[d][t]);
      lp.minimize(short, W.use[k]); lp.minimize(deep, W.deep_extra[k]);
    }
  }

  const res = {};
  P.reservoirs.forEach((r, i) => {
    const s0 = clamp(r.capacity_mm3 * fills[i] / 100, r.dead_mm3, r.capacity_mm3);
    const area = r.area_full_km2 * (s0 / r.capacity_mm3) ** (2 / 3);
    res[r.res_id] = {
      s0, evap: T.map((t) => 1.05 * inp.et0[r.climate_province][t] * area / 1000),
      S: T.map(() => lp.variable(r.dead_mm3, r.capacity_mm3)),
      eco: T.map((t) => lp.variable(0, r.eco_mm3_yr * P.monthDays[t] / 365)),
      rel: T.map(() => lp.variable()),
      slack: T.map(() => lp.variable()), // a near-empty lake cannot evaporate below its dead storage
    };
  });
  for (const r of P.reservoirs) {
    const v = res[r.res_id];
    for (const t of T) {
      const terms = [[v.S[t], 1], ...from(r.res_id, t), [v.eco[t], 1], [v.rel[t], 1], [v.slack[t], -1]];
      if (t) terms.push([v.S[t - 1], -1]);
      for (const u of r.upstream) terms.push([res[u].eco[t], -1], [res[u].rel[t], -1]);
      lp.constrain(terms, '=', (t ? 0 : v.s0) + inp.inflow[r.res_id][t] - v.evap[t]);
      lp.minimize(v.eco[t], -W.ecological); lp.minimize(v.rel[t], W.release); lp.minimize(v.slack[t], 1000);
    }
    const end = lp.variable();
    lp.constrain([[v.S[11], 1], [end, 1]], '>=', r.carryover_pct / 100 * r.capacity_mm3);
    lp.minimize(end, W.carryover);
  }

  for (const t of T) {
    for (const s of P.springs) {
      // springs respond to rainfall with a one-year memory (karst storage)
      const f = clamp(0.5 * (inp.rain[s.province_id] ?? 1) + 0.5 * (inp.rainPrev[s.province_id] ?? 1), 0.15, 1.4) ** s.elasticity;
      lp.constrain(from(s.source_id, t), '<=', s.normal_mm3_yr * f * P.monthDays[t] / 365);
    }
    lp.constrain(from('REUSE', t), '<=', lv.reuse_mm3 * P.monthDays[t] / 365);
  }
  const A = P.aquifer, pumping = T.flatMap((t) => from(A.source_id, t));
  const recharge = A.recharge_mm3_yr * clamp(inp.rain[A.climate_province] ?? 1, 0.2, 1.6);
  const overdraft = lp.variable(0, A.max_overdraft_mm3_yr * lv.groundwater_cap_pct / 100);
  lp.constrain([...pumping, [overdraft, -1]], '<=', recharge);
  lp.constrain(pumping, '<=', A.max_pumping_mm3_yr);
  lp.minimize(overdraft, W.overdraft);

  const { status, value } = lp.solve(highs);
  if (status !== 'Optimal') throw new Error(`regional planner: ${status}`);

  // -------------------------------------------------------------- results
  const monthly = ids.map((d) => {
    const from_ = {};
    links.forEach((lk, i) => {
      if (lk.demand_id !== d) return;
      const row = (from_[lk.source_id] ??= Array(12).fill(0));
      for (const t of T) row[t] += value(flows[i][t]);
    });
    const delivered = T.map((t) => sum(Object.values(from_).map((r) => r[t])));
    return {
      id: d, kind: kindOf(d), demand: demand[d], from: from_, delivered,
      short: T.map((t) => Math.max(demand[d][t] - delivered[t], 0)),
      ratio: T.map((t) => (demand[d][t] > 0 ? clamp(delivered[t] / demand[d][t], 0, 1) : 1)),
    };
  });
  const storage = P.reservoirs.map((r) => {
    const v = res[r.res_id], S = v.S.map(value);
    return {
      id: r.res_id, name: r.name, start: v.s0, storage: S, fill: S.map((x) => 100 * x / r.capacity_mm3),
      upstream: T.map((t) => sum(r.upstream.map((u) => value(res[u].eco[t]) + value(res[u].rel[t])))),
    };
  });
  const province = P.demands.map((d) => provinceRow(P, d, monthly.find((m) => m.id === d.demand_id), lv));
  return { monthly, storage, province, summary: summary(P, monthly, storage, province, value(overdraft), inp) };
}

function provinceRow(P, d, m, lv) {
  const droughtHours = 24 * sum(m.ratio) / 12;
  const exposed = d.exposed_share * (1 - lv.backup_source_pct / 100);
  const outage = Math.max(d.outage_hours - d.autonomy_hours - lv.storage_autonomy_h, 0);
  const days = exposed * d.outage_events_yr * outage / 24;
  const pop = d.population;
  return {
    demand_id: d.demand_id, province_id: d.province_id, population: pop,
    hours_per_day: Math.max(droughtHours - 24 * days / 365, 0),
    worst_month_hours: 24 * Math.min(...m.ratio), months_rationed: m.ratio.filter((r) => r < P.rationed).length,
    breakdown_days: days, people_exposed: pop * exposed, breakdown_days_exposed: exposed > 0 ? days / exposed : 0,
    people_severe: m.ratio.some((r) => r < P.severe) ? pop : 0,
    people_no_tap: d.rural_pop * (1 - tapShare(d, lv)) + d.urban_pop * (1 - d.urban_tap_pct),
  };
}

function summary(P, monthly, storage, province, overdraft, inp) {
  const total = (k, c) => sum(monthly.filter((m) => m.kind === k).flatMap((m) => m[c]));
  const irr = total('irrigation', 'demand');
  const pop = sum(province.map((p) => p.population));
  const weighted = (c) => sum(province.map((p) => p[c] * p.population));
  const add = (c) => sum(province.map((p) => p[c]));
  return {
    irrigation_pct: irr ? 100 * total('irrigation', 'delivered') / irr : 100,
    upstream_to_massira: sum(storage.find((s) => s.id === 'AL_MASSIRA').upstream),
    aquifer_overdraft: overdraft,
    start_storage: sum(storage.map((s) => s.start)),
    end_fill_pct: 100 * sum(storage.map((s) => s.storage[11])) / sum(P.reservoirs.map((r) => r.capacity_mm3)),
    inflow_total: sum(Object.values(inp.inflow).flat()),
    rain_anomaly_pct: 100 * (inp.rainMm / inp.normalRainMm - 1),
    people_severe: add('people_severe'), people_no_tap: add('people_no_tap'), people_exposed: add('people_exposed'),
    avg_hours_per_day: weighted('hours_per_day') / pop,
    breakdown_days_exposed: weighted('breakdown_days') / Math.max(add('people_exposed'), 1),
  };
}

// ---------------------------------------------------------------- drought diagnostics (src/region/diagnostics.py)
export function yearTable(hist, [r0, r1]) {
  const provinces = Object.values(hist.climate), flow = hist.discharge.DAM_AL_MASSIRA;
  const rows = Object.keys(provinces[0]).map(Number).sort((a, b) => a - b).map((hy) => {
    const got = provinces.map((p) => p[hy]).filter(Boolean);
    return {
      hy, precip: mean(got.map((g) => sum(g.precip_mm))), snow: mean(got.map((g) => sum(g.snow_cm))),
      temp: mean(got.map((g) => mean(g.tmean_c))), et0: mean(got.map((g) => sum(g.et0_mm))),
      inflow: flow[hy] ? sum(flow[hy].volume_mm3) : null,
    };
  });
  const ref = rows.filter((r) => r.hy >= r0 && r.hy <= r1);
  const m = (c) => mean(ref.map((r) => r[c]).filter((v) => v !== null));
  const base = { precip: m('precip'), snow: m('snow'), temp: m('temp'), et0: m('et0'), inflow: m('inflow') };
  const pct = (r, c) => (r[c] === null ? null : (r[c] / base[c] - 1) * 100);
  return rows.map((r) => ({
    ...r, precipAnom: pct(r, 'precip'), inflowAnom: pct(r, 'inflow'), snowAnom: pct(r, 'snow'), et0Anom: pct(r, 'et0'),
    tempAnom: r.temp - base.temp,
  }));
}

/** Longest run of years with river inflow more than 20% below normal: [length, first, last]. */
export function droughtStreak(table) {
  let best = [0, 0, 0], start = null, n = 0;
  for (const r of table) {
    if (r.inflowAnom === null) continue;
    if (r.inflowAnom < -20) { if (!n) start = r.hy; n += 1; if (n > best[0]) best = [n, start, r.hy]; } else n = 0;
  }
  return best;
}

export function amplification(table, [a, b]) {
  const sub = table.filter((r) => r.hy >= a && r.hy <= b);
  const m = (c) => mean(sub.map((r) => r[c]).filter((v) => v !== null));
  return { precip: m('precipAnom'), inflow: m('inflowAnom'), temp: m('tempAnom'), et0: m('et0Anom'), snow: m('snowAnom') };
}
