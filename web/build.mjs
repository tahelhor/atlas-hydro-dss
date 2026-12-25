// Builds the static site into dist/. Every file under assets/ has a content hash in its name.
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const STORY = here('../src/app/views/basin_story/');
rmSync(here('dist'), { recursive: true, force: true });
mkdirSync(here('dist/assets'), { recursive: true });

// The 3D story is shared with the Streamlit app: here the terrain and Three.js come from this site, not a CDN.
const swap = (text, from, to) => { if (!text.includes(from)) throw new Error(`story.js changed: "${from}" not found`); return text.replace(from, to); };
const story = {
  name: 'story',
  setup(b) {
    b.onResolve({ filter: /^story:/ }, ({ path }) => ({ path: path.slice(6), namespace: 'story' }));
    b.onLoad({ filter: /.*/, namespace: 'story' }, ({ path }) => {
      let contents = readFileSync(`${STORY}story.${path}`, 'utf8');
      if (path === 'js') {
        contents = swap(contents, '/*__TERRAIN__*/null', readFileSync(here('../data/reference/bmk_terrain.json'), 'utf8'));
        contents = swap(contents, 'Promise.all(URLS.map((u) => import(u)))', "Promise.all([import('three'), import('three/examples/jsm/controls/OrbitControls.js')])");
      }
      if (path === 'css') contents = contents.replaceAll('"Schibsted Grotesk"', '"Schibsted Grotesk Variable"').replaceAll('"Newsreader"', '"Newsreader Variable"');
      return { contents, loader: path === 'js' ? 'js' : 'text', resolveDir: here('.') };
    });
  },
};
const common = {
  bundle: true, minify: true, format: 'esm', target: 'es2022', outdir: here('dist/assets'), publicPath: '/assets/', metafile: true, splitting: true,
  entryNames: '[name]-[hash]', chunkNames: '[name]-[hash]', assetNames: '[name]-[hash]', external: ['node:*', 'module'],
  loader: { '.json': 'file', '.wasm': 'file', '.woff2': 'file' }, plugins: [story], logLevel: 'warning', define: { global: 'globalThis' },
};
const outputs = (r) => Object.entries(r.metafile.outputs).map(([path, o]) => ({ url: `/assets/${path.split('/').at(-1)}`, ...o }));

const worker = await build({ ...common, entryPoints: [here('src/solver.worker.js')] });
const workerUrl = outputs(worker).find((o) => o.entryPoint).url;
const app = await build({ ...common, entryPoints: [here('src/main.js')], define: { ...common.define, WORKER_URL: JSON.stringify(workerUrl) } });
const main = outputs(app).find((o) => o.entryPoint?.endsWith('main.js'));
writeFileSync(here('dist/index.html'), readFileSync(here('index.html'), 'utf8').replace('%JS%', main.url).replace('%CSS%', `/assets/${main.cssBundle.split('/').at(-1)}`));
if (existsSync(here('public'))) cpSync(here('public'), here('dist'), { recursive: true });
for (const o of [...outputs(worker), ...outputs(app)].filter((o) => o.bytes > 60000)) console.log(`${(o.bytes / 1024).toFixed(0).padStart(6)} kB  ${o.url}`);
