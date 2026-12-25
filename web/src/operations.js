// 30-day reservoir plan. JavaScript version of src/models/water_optimizer.py (same linear program):
// change both together; test/models.test.js compares them.
import { LP } from './lp.js';

export const USES = ['potable', 'ecological', 'irrigation'];
const sum = (a) => a.reduce((x, y) => x + y, 0);

/** Fill gaps from rejected rows with the previous value, then the next one. */
function filled(values) {
  const out = [...values];
  for (let i = 1; i < out.length; i++) out[i] ??= out[i - 1];
  for (let i = out.length - 2; i >= 0; i--) out[i] ??= out[i + 1];
  return out.map((v) => v ?? 0);
}

export function solveOperations(C, highs, hydro, params) {
  const p = { ...C.defaults, ...params }, A = C.assume, R = C.reservoirIds;
  const fc = hydro.filter((r) => r.is_forecast && R.includes(r.node_id));
  const dates = [...new Set(fc.map((r) => r.date))].sort().slice(0, C.horizon);
  if (!dates.length) throw new Error('no forecast rows');
  const T = dates.map((_, i) => i), last = T.length - 1;
  const at = new Map(fc.map((r) => [`${r.node_id}|${r.date}`, r]));
  const column = (id, get) => filled(dates.map((d) => { const r = at.get(`${id}|${d}`); return r ? get(r) ?? null : null; }));
  const inflowOf = (r) => ({ p25: r.inflow_p25_mm3, p75: r.inflow_p75_mm3 }[p.inflow_forecast] ?? r.inflow_mm3);
  const shock = 1 + p.inflow_shock_pct / 100;
  const q = Object.fromEntries(R.map((r) => [r, column(r, inflowOf).map((v) => v * shock)]));

  const lp = new LP(), res = {};
  for (const r of R) {
    const node = C.nodes.find((n) => n.node_id === r), D = C.demands[r], cap = node.capacity_mm3;
    const s0 = Math.min(node.baseline_storage_mm3 * p.initial_storage_pct / 100, cap);
    const area = node.surface_area_full_km2 * (s0 / cap) ** (2 / 3);
    const et0 = column(r, (x) => x.et0_fao_mm);
    const up = C.upstreamOf[r];
    const demand = {
      potable: T.map(() => D.potable_mm3), ecological: T.map(() => D.ecological_mm3),
      irrigation: et0.map((e) => D.irrigation_base_mm3 * (e / A.et0_reference_mm) * p.irrigation_cap_pct / 100),
    };
    res[r] = {
      cap, s0, up, demand, buffer: p.safety_buffer_pct / 100 * cap,
      evap: et0.map((e) => A.open_water_kc * e * area / 1000),
      // GloFAS at Al Massira already contains the upstream rivers: local inflow is the residual
      inflow: up.length ? q[r].map((v, t) => Math.max(v - sum(up.map((u) => q[u][t])), 0)) : q[r],
      x: Object.fromEntries(USES.map((u) => [u, T.map((t) => lp.variable(0, demand[u][t]))])),
      excess: T.map(() => lp.variable()),
      S: T.map(() => lp.variable(A.min_storage_pct / 100 * cap, cap)),
      short: T.map(() => lp.variable()), deep: T.map(() => lp.variable()),
    };
  }
  const deepExtra = C.weights.irrigation * (A.irrigation_deep_cut_multiplier - 1);
  for (const r of R) {
    const v = res[r];
    for (const t of T) {
      const terms = [[v.S[t], 1], [v.excess[t], 1], ...USES.map((u) => [v.x[u][t], 1])];
      if (t) terms.push([v.S[t - 1], -1]);
      for (const u of v.up) terms.push([res[u].x.ecological[t], -1], [res[u].excess[t], -1]);
      lp.constrain(terms, '=', (t ? 0 : v.s0) + v.inflow[t] - v.evap[t]);
      lp.constrain([[v.S[t], 1], [v.short[t], 1]], '>=', v.buffer);
      lp.constrain([[v.deep[t], 1], [v.x.irrigation[t], 1]], '>=', (1 - A.irrigation_hedge_share) * v.demand.irrigation[t]);
      for (const u of USES) lp.minimize(v.x[u][t], -C.weights[u]);
      lp.minimize(v.deep[t], deepExtra); lp.minimize(v.excess[t], A.excess_release_penalty);
      lp.minimize(v.short[t], A.buffer_daily_penalty + (t === last ? A[`buffer_penalty_${p.buffer_mode}`] : 0));
    }
  }
  const { status, objective, value } = lp.solve(highs);
  if (status !== 'Optimal') return { status: 'Infeasible', solver: status };

  const dams = R.map((r) => {
    const v = res[r], S = v.S.map(value);
    const delivered = Object.fromEntries(USES.map((u) => [u, v.x[u].map(value)]));
    const excess = v.excess.map(value);
    return {
      id: r, capacity: v.cap, start: v.s0, buffer: v.buffer, storage: S, demand: v.demand, delivered, excess,
      inflow: v.inflow, evap: v.evap, breach: v.short.map(value),
      unmet: T.map((t) => sum(USES.map((u) => Math.max(v.demand[u][t] - delivered[u][t], 0)))),
    };
  });
  for (const d of dams) d.upstreamIn = T.map((t) => sum(res[d.id].up.map((u) => { const o = dams.find((x) => x.id === u); return o.delivered.ecological[t] + o.excess[t]; })));

  const all = (get) => sum(dams.flatMap(get));
  const totalDemand = all((d) => USES.flatMap((u) => d.demand[u]));
  const s = {
    unmet: all((d) => d.unmet), evaporation: all((d) => d.evap), local_inflow: all((d) => d.inflow),
    initial_storage: sum(dams.map((d) => d.start)), final_storage: sum(dams.map((d) => d.storage[last])),
    terminal_buffer_breach_mm3: sum(dams.map((d) => d.breach[last])),
  };
  s.unmet_share_pct = totalDemand ? 100 * s.unmet / totalDemand : 0;
  for (const u of USES) { const D = all((d) => d.demand[u]); s[`${u}_reliability_pct`] = D ? 100 * all((d) => d.delivered[u]) / D : 100; }
  const penalty = sum(R.flatMap((r) => USES.map((u) => C.weights[u] * sum(res[r].demand[u]))));
  const warn = s.unmet_share_pct > A.deficit_tolerance_pct || s.terminal_buffer_breach_mm3 > 1e-6;
  return { status: warn ? 'Deficit Warning' : 'Optimal', solver: status, objective: objective + penalty, params: p, dates, dams, summary: s };
}
