// The JavaScript models must give the same results as the Python ones (test/fixtures, written by export_data.py --golden).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import loadHighs from 'highs';
import { transformNode, checkRows } from '../src/live.js';
import { solveOperations } from '../src/operations.js';
import { amplification, defaults, droughtStreak, prepareHistory, solvePlan, yearInputs, yearTable } from '../src/planner.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const site = read('../data/site.json'), hist = prepareHistory(read('../data/history.json'));
const highs = await loadHighs();
const near = (a, b, tol, label) => assert.ok(Math.abs(a - b) <= tol, `${label}: ${a} (web) vs ${b} (Python)`);

test('live data transform matches Python', () => {
  const raw = read('fixtures/raw.json'), want = read('fixtures/hydro.json');
  const got = checkRows(site.ops.nodes.flatMap((n) => transformNode(site.ops.api, site.ops.historyDays, n.node_id, raw[n.node_id].glofas, raw[n.node_id].weather)));
  const key = (r) => r.node_id + r.date;
  const mine = new Map(got.rows.map((r) => [key(r), r]));
  assert.equal(got.rows.length, want.length);
  for (const w of want) for (const [c, v] of Object.entries(w)) {
    const g = mine.get(key(w))[c];
    if (typeof v === 'number') near(g, v, 1e-9, key(w) + c); else assert.equal(g, v, key(w) + c);
  }
});

test('bad live rows are set aside with a reason', () => {
  const good = read('fixtures/hydro.json')[0];
  const got = checkRows([good, { ...good, date: 'x', precipitation_mm: -1 }, { ...good, date: 'y', river_discharge_m3s: null }]);
  assert.equal(got.rows.length, 1);
  assert.deepEqual(got.rejections.map((r) => r.date), ['x', 'y']);
});

test('30-day plan matches Python', () => {
  const hydro = read('fixtures/hydro.json');
  for (const w of read('fixtures/ops.json')) {
    const got = solveOperations(site.ops, highs, hydro, w.params), name = JSON.stringify(w.params);
    assert.equal(got.status, w.status, name);
    for (const [k, v] of Object.entries(got.summary)) near(v, w.summary[k], 1e-3, `${name} ${k}`);
    // several daily schedules can be equally good, so compare the score of the plan, not each day
    near(got.objective, w.objective, 1e-6 * Math.max(1, Math.abs(w.objective)), `${name} score`);
  }
});

test('drought diagnostics match Python', () => {
  const w = read('fixtures/diagnostics.json'), table = yearTable(hist, site.ref);
  assert.deepEqual(hist.years, w.available);
  table.forEach((r, i) => { near(r.precipAnom, w.years[i].precip_anom_pct, 1e-6, r.hy); near(r.tempAnom, w.years[i].temp_anom_c, 1e-6, r.hy); });
  const streak = droughtStreak(table), amp = amplification(table, streak.slice(1));
  assert.deepEqual(streak, w.streak);
  near(amp.inflow, w.amp.inflow_anom_pct, 1e-6, 'inflow'); near(amp.snow, w.amp.snow_anom_pct, 1e-6, 'snow');
});

test('12-month plan matches Python for every reference scenario', () => {
  for (const w of read('fixtures/planner.json')) {
    const got = solvePlan(site.planner, highs, yearInputs(site.planner, hist, w.year), w.fills, { ...defaults(site.planner), ...w.levers });
    const name = `${w.preset} ${JSON.stringify(w.levers)}`;
    for (const [k, v] of Object.entries(got.summary)) near(v, w.summary[k], 1e-3 * Math.max(1, Math.abs(w.summary[k])), `${name} ${k}`);
    got.province.forEach((p, i) => { for (const k of Object.keys(p)) if (typeof p[k] === 'number') near(p[k], w.province[i][k], 1e-3 * Math.max(1, Math.abs(w.province[i][k])), `${name} ${p.province_id} ${k}`); });
  }
});
