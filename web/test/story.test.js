// The 3D story texts must say what the Python version says, in both languages.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import loadHighs from 'highs';
import { fill, num, pct, setLang } from '../src/format.js';
import { defaults, prepareHistory, solvePlan, yearInputs } from '../src/planner.js';
import { buildStory } from '../src/story_data.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const site = read('../data/site.json'), hist = prepareHistory(read('../data/history.json'));
const highs = await loadHighs();
// Python writes French numbers the English way; compare them without separators and spacing
const sorted = (o) => (Array.isArray(o) ? o.map(sorted) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, sorted(o[k])])) : o);
const loose = (o) => JSON.stringify(sorted(o)).replace(/[\s\u00a0\u202f]/g, '').replace(/(\d),(\d{3})/g, '$1$2').replace(/(\d),(\d)/g, '$1.$2');

test('numbers follow the language', () => {
  setLang('en');
  assert.deepEqual([num(2676.4), num(-0.04, 1), num(22.5), num(3.2, 1, true), pct(12)], ['2,676', '0.0', '22', '+3.2', '12%']);
  assert.equal(fill('{a:,.0f} of {b:+.1f} {c}', { a: 1234.5, b: 2, c: 'x' }), '1,234 of +2.0 x');
  setLang('fr');
  assert.deepEqual([num(2676.4), num(3.25, 1), pct(12)], ['2\u202f676', '3,2', '12\u00a0%']);
});

test('story texts match Python in English and French', () => {
  const golden = read('fixtures/planner.json'), cache = new Map();
  const diffs = [];
  for (const w of golden) {
    const inp = yearInputs(site.planner, hist, w.year);
    const run = (lv) => { const key = JSON.stringify([w.preset, lv]); if (!cache.has(key)) cache.set(key, solvePlan(site.planner, highs, inp, w.fills, { ...defaults(site.planner), ...lv })); return cache.get(key); };
    const singles = Object.fromEntries(Object.entries(w.levers).map(([k, v]) => [k, run({ [k]: v })]));
    for (const lang of ['en', 'fr']) {
      setLang(lang);
      const got = buildStory(site, inp, run({}), run(w.levers), { ...defaults(site.planner), ...w.levers }, singles);
      const want = lang === 'en' ? w.payload.en : JSON.parse(JSON.stringify(w.payload.fr).replace(/(\d) d"/g, '$1 j"')); // days are "j" in French
      got.chapters.forEach((c, i) => { if (loose(c) !== loose(want.chapters[i])) diffs.push([lang, w.preset, JSON.stringify(w.levers), loose(c), loose(want.chapters[i])]); });
      got.levers.forEach((l, i) => { if (loose(l) !== loose(want.levers[i])) diffs.push([lang, w.preset, l.key, loose(l), loose(want.levers[i])]); });
      assert.equal(got.worst, want.worst);
      assert.deepEqual(got.rainMonthly, want.rainMonthly);
    }
  }
  assert.equal(diffs.length, 0, `${diffs.length} differences, first ones:\n${diffs.slice(0, 6).map((d) => d.join('\n')).join('\n\n')}`);
});
