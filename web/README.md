# Web version (Cloudflare)

The same five pages as the Streamlit app, as a static site: <https://atlas-water.pages.dev>.
There is no server to keep awake. Both water models run in the visitor's browser (HiGHS compiled to WebAssembly, in a
web worker), which also downloads the live river and weather data from Open-Meteo and keeps it for 6 hours. If Open-Meteo
can't be reached, the site shows the saved copy in `data/live.json` with a notice.

```bash
uv run python web/export_data.py --golden   # from the repo root: settings, texts, archive, reference results
cd web
npm install
npm test          # the JavaScript models and texts must match the Python ones
npm run deploy    # build into dist/ and publish (needs `npx wrangler login` once)
```

- **Python stays the source** of settings, texts and sourced facts: change them there, export again, test, deploy.
- `src/planner.js`, `src/operations.js`, `src/live.js` and `src/story_data.js` are versions of Python modules (named at
  the top of each file). Change both together; the tests compare them.
- The 3D story is not copied: the build takes it from `src/app/views/basin_story/`.
- Export again each September, when a new hydrological year is complete, to add it to the simulator.
