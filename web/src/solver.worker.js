// Runs both water models off the main thread, so sliders stay smooth. Results are cached per scenario.
import loadHighs from 'highs';
import wasmUrl from 'highs/runtime';
import historyUrl from '../data/history.json';
import siteUrl from '../data/site.json';
import { solveOperations } from './operations.js';
import { defaults, prepareHistory, solvePlan, yearInputs } from './planner.js';

const json = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); });
const ready = Promise.all([loadHighs({ locateFile: () => wasmUrl }), json(siteUrl), json(historyUrl)])
  .then(([highs, site, history]) => ({ highs, site, hist: prepareHistory(history) }));
const cache = new Map(), inputs = new Map();
let hydro = null;

const cached = (key, make) => {
  if (cache.size > 600) cache.clear();
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
};

const jobs = {
  live({ rows }) { hydro = rows; for (const key of cache.keys()) if (key.startsWith('ops')) cache.delete(key); },
  operations({ site, highs }, { params }) { return cached(`ops${JSON.stringify(params)}`, () => solveOperations(site.ops, highs, hydro, params)); },
  plan({ site, highs, hist }, { year, fills, levers }) {
    const P = site.planner, normal = defaults(P);
    if (!inputs.has(year)) inputs.set(year, yearInputs(P, hist, year));
    const inp = inputs.get(year);
    const run = (lv) => cached(`plan${JSON.stringify([year, fills, Object.keys(P.levers).map((k) => lv[k])])}`, () => solvePlan(P, highs, inp, fills, lv));
    // each active solution is also solved alone: its own effect for the 3D story
    const active = Object.keys(P.levers).filter((k) => levers[k] !== normal[k]);
    const singles = Object.fromEntries(active.map((k) => [k, { summary: run({ ...normal, [k]: levers[k] }).summary }]));
    return { inp, base: run(normal), sol: run(levers), singles };
  },
};

self.onmessage = async ({ data: { id, job, args } }) => {
  try {
    const env = await ready;
    self.postMessage({ id, result: job === 'live' ? jobs.live(args) : jobs[job](env, args) });
  } catch (err) { self.postMessage({ id, error: String(err?.message ?? err) }); }
};
