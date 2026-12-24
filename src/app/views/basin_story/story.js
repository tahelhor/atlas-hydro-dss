// Atlas basin story - animated, narrated 3D view of the drought scenario (Three.js).
// Mounted once by Streamlit (components v2). Each rerun calls the default export again with
// new `data`; the scene is kept and animated towards the new state instead of being rebuilt.

const TERRAIN = /*__TERRAIN__*/null;
const THREE_VERSION = '0.180.0';
const URLS = [
  `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/+esm`,
  `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/examples/jsm/controls/OrbitControls.js/+esm`,
];
let libsPromise = null;
const loadLibs = () => (libsPromise ||= Promise.all(URLS.map((u) => import(u))));

const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// tap-water hours/day ramp (same encoding as the monthly calendar heatmap)
const STOPS = [[12, '#B83A26'], [17, '#DE8468'], [20.5, '#E6E3DA'], [22.5, '#86B7DB'], [24, '#2A6FA8']];
const NEUTRAL = '#C7D8CE';
const DURATIONS = { basin: 7500, drought: 16500, who: 9500, flows: 10500, change: 10000 };
const LEVER_STEP = 3400;
const STORE_KEY = 'atlas-basin-story-v1';

export default function (component) {
  const { data, parentElement } = component;
  const root = parentElement.querySelector('.atlas-story');
  if (!root || !data) return undefined;
  if (!root.__app) {
    root.__app = createApp(root, data).catch((err) => {
      console.error('Atlas basin story failed:', err);
      showError(root, data);
      return null;
    });
  }
  root.__app.then((app) => app && app.update(data));
  return () => {
    const pending = root.__app;
    root.__app = null;
    if (pending) pending.then((app) => app && app.dispose());
  };
}

function showError(root, data) {
  root.querySelector('.loading')?.classList.add('gone');
  const box = root.querySelector('.error');
  if (box) { box.textContent = data?.copy?.error || '3D view unavailable.'; box.style.display = 'block'; }
}

async function createApp(root, firstData) {
  root.querySelector('.loading-text').textContent = firstData.copy.loading;
  const [THREE, { OrbitControls }] = await loadLibs();
  const $ = (sel) => root.querySelector(sel);
  const events = new AbortController();
  const listen = (el, type, fn) => el.addEventListener(type, fn, { signal: events.signal });
  const stage = $('.stage');
  const compass = $('.needle');

  // ------------------------------------------------------------------ renderer & scene
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  stage.appendChild(renderer.domElement);
  const labels = document.createElement('div');
  labels.className = 'labels';
  stage.appendChild(labels);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf4f7f6);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 4000);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.07, minDistance: 140, maxDistance: 3000,
    minPolarAngle: 0.015, maxPolarAngle: 1.3, autoRotateSpeed: 0.025 });

  scene.add(new THREE.AmbientLight(0xffffff, 1.43));
  const sun = new THREE.DirectionalLight(0xfff9ee, 2.95);
  sun.position.set(-460, -295, 370);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  Object.assign(sun.shadow.camera, { left: -370, right: 370, bottom: -370, top: 370, near: 10, far: 1150 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.56;
  sun.shadow.bias = -0.00018;
  scene.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000),
    new THREE.ShadowMaterial({ opacity: 0.14, color: 0x12303a }));
  ground.position.z = -9.05;
  ground.receiveShadow = true;
  scene.add(ground);

  // ------------------------------------------------------------------ state
  const S = { data: null, hash: null, chapter: 0, playing: !REDUCED, chapterT0: 0, pausedAt: 0,
    view: 'before', month: -1, focus: null, leverIdx: -1, card: null, visible: true, disposed: false,
    timers: [], lastMonthStep: -2 };
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE_KEY) || 'null');
    if (saved && Number.isInteger(saved.chapter)) {
      Object.assign(S, { chapter: saved.chapter, view: saved.view || 'before', playing: false });
    }
  } catch { /* storage unavailable: start the story from the beginning */ }
  const persist = () => {
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify({ chapter: S.chapter, view: S.view })); } catch { /* ignore */ }
  };

  // ------------------------------------------------------------------ projection (lon/lat -> scene)
  // Snap the crop outward to DEM samples. Keep the original stride for decoding.
  const { bounds: [w, s, e, n], cols: stride, rows: sourceRows } = TERRAIN;
  const dx = (e-w)/(stride-1), dy = (n-s)/(sourceRows-1);
  const left = Math.floor((-7.95-w)/dx), right = Math.ceil((-5.10-w)/dx);
  const top = Math.floor((n-33.55)/dy), bottom = Math.ceil((n-31.28)/dy);
  const cols = right-left+1, rows = bottom-top+1;
  const west = w+left*dx, east = w+right*dx, north = n-top*dy, south = n-bottom*dy;
  const k = 180, kx = k * Math.cos((north + south) * Math.PI / 360);
  const P = { cLon: (west + east) / 2, cLat: (north + south) / 2, k, kx,
    w: (east - west) * kx, h: (north - south) * k };
  const polysOf = g => g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  const metres = k * 7.5 / 111000;  // relief exaggeration, stated in the legend (legend_schematic)
  const bytes = new DataView(Uint8Array.from(atob(TERRAIN.elevation), c => c.charCodeAt(0)).buffer);
  const heights = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    heights[j*cols+i] = metres * bytes.getUint16(2*((j+top)*stride+left+i), true);
  }
  // Match PlaneGeometry's SW–NE diagonal, including at the last row and column.
  function surface(x, y) {
    const u = clamp(x / P.w + 0.5, 0, 1) * (cols - 1);
    const v = clamp(0.5 - y / P.h, 0, 1) * (rows - 1);
    const i = Math.min(Math.floor(u), cols - 2), j = Math.min(Math.floor(v), rows - 2);
    const a = u - i, b = v - j, n = j * cols + i;
    return a + b <= 1
      ? heights[n] * (1 - a - b) + heights[n + 1] * a + heights[n + cols] * b
      : heights[n + cols + 1] * (a + b - 1) + heights[n + 1] * (1 - b) + heights[n + cols] * (1 - a);
  }
  const heightAt = (lon, lat) => surface((lon - P.cLon) * kx, (lat - P.cLat) * k);
  const pt = (lon, lat, z = 0) => new THREE.Vector3((lon - P.cLon) * P.kx, (lat - P.cLat) * P.k, z);
  const toLonLat = (v) => [v.x / P.kx + P.cLon, v.y / P.k + P.cLat];
  function inRing(lon, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  const provinceAt = (lon, lat) => {
    for (const p of S.data.provinces) if (polysOf(p.geometry).some((poly) => inRing(lon, lat, poly[0]) && !poly.some((ring, i) => i && inRing(lon, lat, ring)))) return p.id;
    return null;
  };

  // ------------------------------------------------------------------ animation helpers
  const anims = new Map();
  function animate(key, dur, apply, delay = 0) {
    if (REDUCED || dur <= 0) { apply(1); anims.delete(key); return; }
    anims.set(key, { t0: performance.now() + delay, dur, apply });
  }
  function stepAnims(now) {
    for (const [key, a] of anims) {
      const k = clamp((now - a.t0) / a.dur, 0, 1);
      a.apply(ease(k));
      if (k >= 1) anims.delete(key);
    }
  }
  const schedule = (ms, fn) => S.timers.push({ at: performance.now() + (REDUCED ? 0 : ms), fn });
  function disposeObject(obj) {
    obj.traverse((o) => {
      o.geometry?.dispose?.();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      mats.forEach((m) => m.dispose?.());
    });
  }
  function clearGroup(group) {
    for (const child of [...group.children]) { group.remove(child); disposeObject(child); }
  }
  const names = [];
  let dirty = true, measure = true;
  const label = (cls, parent, z) => {
    const el = document.createElement('div');
    el.className = 'lbl ' + cls;
    labels.appendChild(el);
    const obj = new THREE.Object3D();
    obj.position.z = z;
    parent.add(obj);
    const item = { el, obj, x: 0, y: 0, w: 0, h: 0 };
    names.push(item);
    return item;
  };
  const labelOffsets = [0, -0.38, 0.38];
  const projected = new THREE.Vector3(), occupied = [];
  function layoutNames() {
    occupied.length = 0;
    for (const { group, H, box } of dams.values()) {
      const v = projected.copy(group.position).project(camera);
      const x = (1+v.x)*width/2, y = (1-v.y)*height/2;
      v.copy(group.position);
      v.z += H;
      const radius = 2 + 9 * camera.projectionMatrix.elements[5] * height / (2*Math.max(1,-v.applyMatrix4(camera.matrixWorldInverse).z));
      v.applyMatrix4(camera.projectionMatrix);
      const u = (1+v.x)*width/2, w = (1-v.y)*height/2;
      box.x = Math.min(x,u)-radius; box.y = Math.min(y,w)-radius;
      box.w = Math.abs(x-u)+2*radius; box.h = Math.abs(y-w)+2*radius;
      occupied.push(box);
    }
    if (measure) {
      for (const n of names) { n.w = n.el.offsetWidth + 8; n.h = n.el.offsetHeight + 5; }
      measure = false;
    }
    for (const n of names) {
      const v = projected.setFromMatrixPosition(n.obj.matrixWorld).project(camera);
      const x = (1 + v.x) * width / 2 - n.w / 2;
      const y = (1 - v.y) * height / 2;
      let placed = false;
      if (n.obj.visible && n.obj.parent.visible && Math.abs(v.z) < 1 && x > -n.w / 2 && x + n.w / 2 < width) {
        const dam = n.el.classList.contains('dam');
        const gap = dam ? 4 + 9 * height * camera.projectionMatrix.elements[5] /
          (2*Math.max(1,-projected.setFromMatrixPosition(n.obj.matrixWorld).applyMatrix4(camera.matrixWorldInverse).z)) : 4;
        // only right above or below the point: further away, a name reads as the neighbour's
        for (let i = 0; i < (dam ? 9 : 6); i++) {
          const offset = labelOffsets[i % 3];
          n.x = clamp(x + offset*n.w, 2, width - n.w - 2);
          const row = Math.floor(i/3);
          n.y = dam ? y-gap-(row+1)*n.h : y + (row%2 ? gap : -gap-n.h) + (row < 2 ? 0 : row === 2 ? -n.h : n.h);
          if (n.y < 2 || n.y + n.h > height - 2) continue;
          let overlap = false;
          for (const b of occupied) {
            if (n.x < b.x + b.w && n.x + n.w > b.x && n.y < b.y + b.h && n.y + n.h > b.y) {
              overlap = true; break;
            }
          }
          if (overlap) continue;
          occupied.push(n);
          n.el.style.transform = `translate(${Math.round(n.x + 4)}px,${Math.round(n.y + 2)}px)`;
          placed = true;
          break;
        }
      }
      n.el.style.visibility = placed ? 'visible' : 'hidden';
    }
  }
  const rampColor = (h) => {
    if (h == null) return new THREE.Color(NEUTRAL);
    const v = clamp(h, 12, 24);
    for (let i = 1; i < STOPS.length; i++) {
      if (v <= STOPS[i][0]) {
        const [h0, c0] = STOPS[i - 1]; const [h1, c1] = STOPS[i];
        return new THREE.Color(c0).lerp(new THREE.Color(c1), (v - h0) / (h1 - h0));
      }
    }
    return new THREE.Color(STOPS[STOPS.length - 1][1]);
  };
  const provs = new Map(), pickables = [], textures = [];
  const tints = Array.from({ length: 5 }, () => new THREE.Color(NEUTRAL));
  const river = { reveal: 1 };
  const uniforms = {
    tints: { value: tints }, snow: { value: 0 }, reveal: { value: 1 }, clockTime: { value: 0 },
  };
  // Two RGB masks give each province its own antialiased channel, even in mipmaps.
  // The sixth channel carries boundaries. Water stores coverage, distance and lakes.
  function atlas(name) {
    const canvas = document.createElement('canvas');
    canvas.width = 2048; canvas.height = 1760;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.scale(canvas.width / P.w, canvas.height / P.h);
    ctx.translate(P.w / 2, P.h / 2);
    ctx.scale(1, -1);
    ctx.lineJoin = ctx.lineCap = 'round';
    const texture = new THREE.CanvasTexture(canvas);
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    uniforms[name] = { value: texture };
    textures.push(texture);
    return ctx;
  }
  function path(rings) {
    const shape = new Path2D();
    for (const ring of rings) {
      ring.forEach(([lon, lat], i) => {
        const v = pt(lon, lat);
        if (i) shape.lineTo(v.x, v.y); else shape.moveTo(v.x, v.y);
      });
      shape.closePath();
    }
    return shape;
  }
  function buildWater() {
    const ctx = atlas('waterMap');
    for (const [key, line] of Object.entries(TERRAIN.rivers)) {
      const points = line.map(([x, y]) => pt(x, y));
      const lengths = [0];
      for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], s = lengths[i] / lengths.at(-1);
        ctx.strokeStyle = 'rgb(255,' + Math.round(255 * s) + ',0)';
        ctx.lineWidth = 1.05 + 1.25 * s;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      const anchor = new THREE.Object3D();
      const main = key === 'oum_er_rbia';
      anchor.position.copy(points[Math.floor(points.length * (main ? 0.42 : 0.66))]);
      anchor.position.z = surface(anchor.position.x, anchor.position.y);
      scene.add(anchor);
      label('water', anchor, 1).el.textContent = main ? 'Oum Er-Rbia' : 'Oued El Abid';
    }
    ctx.fillStyle = '#0000ff';
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = '#0000ac';
    for (const rings of Object.values(TERRAIN.lakes)) {
      const lake = path(rings);
      ctx.stroke(lake);
      ctx.fill(lake, 'evenodd');
    }
  }
  function reliefMaterial(d) {
    const plain = pt(d.tadla.lon, d.tadla.lat);
    uniforms.fields = { value: 0 };
    uniforms.plainCenter = { value: new THREE.Vector2(plain.x, plain.y) };
    const material = new THREE.MeshStandardMaterial({ roughness: 1 });
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = 'attribute float occlusion; varying float shade; varying vec3 sheetPos; varying vec2 sheetUV;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          shade = occlusion;
          sheetPos = position;
          sheetUV = uv;`);
      shader.fragmentShader = `
        varying float shade;
        varying vec3 sheetPos;
        varying vec2 sheetUV;
        uniform sampler2D regionsA, regionsB, waterMap;
        uniform vec3 tints[5];
        uniform vec2 plainCenter;
        uniform float fields, snow, reveal, clockTime;
        float isoline(float h, float weight) {
          float pixel = max(fwidth(h), 0.00001);
          float dist = abs(fract(h + 0.5) - 0.5);
          return (1.0 - smoothstep(0.0, pixel * weight, dist)) * (1.0 - smoothstep(0.25, 0.65, pixel));
        }
      ` + shader.fragmentShader.replace('#include <color_fragment>', `
        vec3 a = texture2D(regionsA, sheetUV).rgb;
        vec3 b = texture2D(regionsB, sheetUV).rgb;
        vec3 hydro = texture2D(waterMap, sheetUV).rgb;
        float inside = clamp(a.r + a.g + a.b + b.r + b.g, 0.0, 1.0);
        vec3 paper = vec3(0.84, 0.855, 0.807);
        vec3 ink = a.r*tints[0] + a.g*tints[1] + a.b*tints[2] + b.r*tints[3] + b.g*tints[4];
        vec3 land = paper * (1.0 - inside) + ink;
        float m = sheetPos.z / ${metres};
        land = mix(land, vec3(1.0), snow * smoothstep(2450.0, 3350.0, m));
        float contour = max(0.24 * isoline(m/250.0, 0.9), 0.6 * isoline(m/1000.0, 1.3));
        float lightness = dot(land, vec3(0.213,0.715,0.072));
        vec3 pencil = mix(vec3(0.56,0.48,0.37), vec3(0.30,0.09,0.027), smoothstep(0.14,0.36,lightness));
        land = mix(land, pencil, contour * mix(0.65,1.0,inside) * mix(0.45,1.0,smoothstep(0.14,0.36,lightness)));
        vec2 farm = mat2(0.94,-0.34,0.34,0.94) * (sheetPos.xy - plainCenter);
        float plain = fields * inside * (1.0 - smoothstep(530.0,610.0,m))
          * (1.0 - smoothstep(0.58,1.0,length(farm/vec2(66.0,34.0))));
        float furrow = isoline(farm.x/5.5,0.95);
        land = mix(land, vec3(0.11,0.37,0.065), plain * (0.27 + 0.55*furrow));
        land = mix(land, vec3(0.025,0.064,0.075), 0.8*b.b);
        float along = hydro.g / max(0.001, hydro.r);
        float dash = smoothstep(0.68,0.96,sin(along*155.0-clockTime*2.4));
        vec3 stream = mix(vec3(0.006,0.135,0.36), vec3(0.35,0.77,0.96), 0.63*dash);
        land = mix(land, stream, hydro.r * step(along,reveal));
        diffuseColor.rgb = mix(land, vec3(0.018,0.28,0.54), hydro.b);
      `).replace('#include <opaque_fragment>', `
        // Retain the printed ramp on shaded slopes and soften the surrounding paper.
        outgoingLight = mix(diffuseColor.rgb, outgoingLight, mix(0.46, 0.72, inside));
        outgoingLight *= mix(1.0, shade, 0.55 + 0.45*inside);
        #include <opaque_fragment>`);
    };
    return material;
  }
  function buildProvinces(d) {
    const masks = [atlas('regionsA'), atlas('regionsB')], borders = [];
    d.provinces.forEach((p, i) => {
      const ctx = masks[Math.floor(i / 3)];
      ctx.fillStyle = ['#f00', '#0f0', '#00f'][i % 3];
      for (const poly of polysOf(p.geometry)) {
        const shape = path(poly);
        ctx.fill(shape, 'evenodd');
        borders.push(shape);
      }
      const pin = new THREE.Mesh(new THREE.SphereGeometry(1.7, 12, 8),
        new THREE.MeshBasicMaterial({ color: 0x12303a }));
      pin.position.copy(pt(p.lon, p.lat, heightAt(p.lon, p.lat) + 1));
      pin.userData = { kind: 'province', id: p.id };
      scene.add(pin);
      pickables.push(pin);
      provs.set(p.id, { p, color: tints[i], pin, el: label('', pin, 1).el, dim: 0 });
    });
    masks[1].globalCompositeOperation = 'lighter';
    masks[1].strokeStyle = '#00f';
    masks[1].lineWidth = 0.86;
    for (const shape of borders) masks[1].stroke(shape);
    buildWater();
    const geo = new THREE.PlaneGeometry(P.w, P.h, cols - 1, rows - 1);
    const pos = geo.attributes.position;
    for (let i = 0; i < heights.length; i++) pos.setZ(i, heights[i]);
    geo.computeVertexNormals();
    // Compare each vertex to two neighbourhoods, retaining broad valley shadows.
    const shade = new Float32Array(heights.length);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const idx = j*cols+i;
      let hollow = 0;
      for (const r of [2, 7]) {
        const mean = (heights[j*cols+Math.max(0,i-r)] + heights[j*cols+Math.min(cols-1,i+r)]
          + heights[Math.max(0,j-r)*cols+i] + heights[Math.min(rows-1,j+r)*cols+i]) / 4;
        hollow += (mean-heights[idx])/r;
      }
      shade[idx] = clamp(1 - 0.24*hollow - 0.22*(1-geo.attributes.normal.getZ(idx)), 0.60, 1.16);
    }
    geo.setAttribute('occlusion', new THREE.BufferAttribute(shade, 1));
    const terrain = new THREE.Mesh(geo, reliefMaterial(d));
    terrain.castShadow = terrain.receiveShadow = true;
    scene.add(terrain);

    const wall = [];
    function side(i, j) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const u = pos.getX(j), v = pos.getY(j), w = pos.getZ(j);
      wall.push(x,y,z, u,v,w, x,y,-7, x,y,-7, u,v,w, u,v,-7);
    }
    for (let i = 0; i < cols - 1; i++) {
      side(i, i + 1); side(pos.count - 1 - i, pos.count - 2 - i);
    }
    for (let i = 0; i < pos.count - cols; i += cols) {
      side(i + cols, i); side(i + cols - 1, i + 2 * cols - 1);
    }
    const walls = new THREE.BufferGeometry();
    walls.setAttribute('position', new THREE.Float32BufferAttribute(wall, 3));
    walls.computeVertexNormals();
    const strata = new THREE.MeshStandardMaterial({ color: 0xddd7c9 });
    strata.onBeforeCompile = shader => {
      shader.vertexShader = 'varying float level;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\n level = position.z;');
      shader.fragmentShader = 'varying float level;\n' + shader.fragmentShader.replace(
        '#include <color_fragment>', `
          diffuseColor.rgb *= level < -3.0 ? vec3(0.72,0.69,0.66)
            : level < 1.0 ? vec3(0.9,0.85,0.78)
            : level < 8.0 ? vec3(0.83,0.76,0.70) : vec3(1.0);`);
    };
    const sides = new THREE.Mesh(walls, strata);
    const base = new THREE.Mesh(new THREE.BoxGeometry(P.w, P.h, 2), new THREE.MeshStandardMaterial({ color: 0x94a6a6 }));
    base.position.z = -8;
    sides.castShadow = base.castShadow = true;
    scene.add(sides, base);
  }
  function provinceHours(p, view, month) {
    if (view === 'neutral') return null;
    return month < 0 ? p[view].annual : p[view].monthly[month];
  }
  function paintProvinces(view, month, dur = 900) {
    dirty = measure = true;
    const snow = month >= 3 && month <= 6 ? 0.62 * clamp(S.data.rainMonthly[month] / 80, 0, 1) : 0;
    const start = uniforms.snow.value;
    animate('snow', dur, k => { uniforms.snow.value = start + (snow - start) * k; });
    for (const [id, o] of provs) {
      const h = provinceHours(o.p, view, month);
      const toC = rampColor(h);
      if (o.dim) toC.lerp(new THREE.Color(0xe7ece9), 0.79);
      const fromC = o.color.clone();
      animate('prov-' + id, dur, k => o.color.lerpColors(fromC, toC, k));
      o.el.innerHTML = esc(o.p.name) + (h == null ? '' : `<span class="v">${h.toFixed(1)} h</span>`);
      o.el.classList.toggle('dim', !!o.dim);
      o.el.classList.toggle('focus', S.focus === id);
    }
  }

  // ------------------------------------------------------------------ reservoirs
  const dams = new Map();
  function buildDams(d) {
    for (const r of d.reservoirs) {
      const [lon, lat] = TERRAIN.lake_centers[r.id];
      const group = new THREE.Group(), H = 60;
      group.position.copy(pt(lon, lat, heightAt(lon, lat)));
      const tube = (radius, material, open = false) => {
        const geo = new THREE.CylinderGeometry(radius, radius, 1, 32, 1, open);
        geo.rotateX(Math.PI / 2); geo.translate(0, 0, 0.5);
        const mesh = new THREE.Mesh(geo, material);
        mesh.userData = { kind: 'dam', id: r.id };
        group.add(mesh); pickables.push(mesh);
        return mesh;
      };
      const glass = tube(6.8, new THREE.MeshBasicMaterial({
        color: 0xe0f5ff, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide,
      }), true);
      glass.scale.z = H;
      const water = tube(6.45, new THREE.MeshStandardMaterial({ color: 0x0877c5, roughness: 0.34 }));
      water.scale.z = 0.01;
      for (const z of [0, H]) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(6.85, 0.84, 8, 32),
          new THREE.MeshBasicMaterial({ color: 0x12303a }));
        rim.position.z = z;
        group.add(rim);
      }
      // Outline the cylinder silhouette regardless of the orbit heading.
      const outline = tube(6.95, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        vertexShader: `varying float facing;
          void main() {
            vec4 p = modelViewMatrix * vec4(position,1.);
            facing = dot(normalize(normalMatrix*normal),normalize(-p.xyz));
            gl_Position = projectionMatrix*p;
          }`,
        fragmentShader: `varying float facing;
          void main() {
            gl_FragColor = vec4(0.006,0.03,0.045,0.85*(1.-smoothstep(0.15,0.48,facing)));
            #include <colorspace_fragment>
          }`,
      }), true);
      outline.scale.z = H;
      outline.renderOrder = 2;
      scene.add(group);
      const lbl = label('water dam', group, H + 1);
      dams.set(r.id, { r, lon, lat, group, water, H, box: {}, el: lbl.el, lbl: lbl.obj, fill: 0 });
    }
  }
  function damFill(r, view, month) {
    if (view === 'neutral') return r.start;
    return month < 0 ? r[view][11] : r[view][month];
  }
  function setDams(view, month, dur = 900) {
    for (const [id, o] of dams) {
      const to = clamp(damFill(o.r, view, month), 0, 100);
      const from = o.fill;
      animate(`dam-${id}`, dur, (k) => { o.fill = from + (to - from) * k; o.water.scale.z = Math.max(0.01, (o.H * o.fill) / 100); });
      o.el.innerHTML = `${esc(o.r.name)}<span class="v">${to.toFixed(0)}%</span>`;
    }
  }

  const places = new THREE.Group();
  scene.add(places);
  let tadlaLbl = null, coastLbl = null;
  function buildPlaces(d) {
    const tadla = new THREE.Group();
    tadla.position.copy(pt(d.tadla.lon, d.tadla.lat, heightAt(d.tadla.lon, d.tadla.lat)));
    places.add(tadla);
    tadlaLbl = label('tag', tadla, 3);
    const coast = new THREE.Group();
    coast.position.copy(pt(west, d.coast.lat, heightAt(west, d.coast.lat)));
    const cone = new THREE.Mesh(new THREE.ConeGeometry(4.5, 11, 24), new THREE.MeshStandardMaterial({ color: 0xb83a26, emissive: 0x5a2410 }));
    cone.rotation.z = Math.PI / 2;
    cone.position.z = 3;
    const waves = new THREE.Mesh(new THREE.RingGeometry(9, 10.2, 48),
      new THREE.MeshBasicMaterial({ color: 0x1b6ca8, transparent: true, opacity: 0.45, side: THREE.DoubleSide }));
    coast.add(cone, waves);
    places.add(coast);
    coastLbl = label('tag', coast, 9);
    coastLbl.obj.position.y = -16;
  }

  // ------------------------------------------------------------------ rain
  let rain = null;
  function buildRain() {
    const N = 900, floor = new Float32Array(N), pos = new Float32Array(N*6), speed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = i*6;
      pos[a] = (Math.random()-0.5)*(P.w-4);
      pos[a+3] = pos[a]+1.6;
      pos[a+1] = pos[a+4] = (Math.random()-0.5)*P.h;
      floor[i] = surface(pos[a], pos[a+1]);
      pos[a+2] = floor[i]+Math.random()*115;
      pos[a+5] = pos[a+2]+7;
      speed[i] = 65+Math.random()*48;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    const obj = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      color: 0x1b6ca8, transparent: true, opacity: 0.44, depthWrite: false }));
    obj.visible = false;
    scene.add(obj);
    rain = { obj, geo, speed, floor, N };
  }
  function stepRain(dt) {
    if (!rain.obj.visible) return;
    const p = rain.geo.attributes.position;
    const mm = S.month >= 0 ? S.data.rainMonthly[S.month] : 0;
    const count = Math.round(rain.N * clamp(mm/90, 0, 1));
    for (let i = 0; i < count; i++) {
      let z = p.getZ(2*i) - rain.speed[i]*dt;
      if (z < rain.floor[i]) z = rain.floor[i]+115;
      p.setZ(2*i,z); p.setZ(2*i+1,z+7);
    }
    p.needsUpdate = true;
    rain.geo.setDrawRange(0, 2*count);
  }

  // ------------------------------------------------------------------ flows (dams -> towns / Tadla / downstream)
  const flowGroup = new THREE.Group();
  scene.add(flowGroup);
  const flowPick = [];
  const particles = [];
  const particleGeo = new THREE.SphereGeometry(1, 10, 8);
  const placeName = (id) => {
    if (dams.has(id)) return dams.get(id).r.name;
    if (provs.has(id)) return provs.get(id).p.name;
    return { TADLA: S.data.copy.tadla, COAST: S.data.copy.downstream, AQUIFER_TADLA: S.data.copy.aquifer }[id] || id;
  };
  function endpoint(id) {
    if (dams.has(id)) {
      const o = dams.get(id);
      const v = o.group.position.clone();
      v.z += o.H + 1;
      return v;
    }
    if (id === 'TADLA' || id === 'AQUIFER_TADLA') return pt(S.data.tadla.lon, S.data.tadla.lat, heightAt(S.data.tadla.lon, S.data.tadla.lat) + 1.5);
    if (id === 'COAST') return pt(west, S.data.coast.lat, heightAt(west, S.data.coast.lat) + 3);
    const p = provs.get(id).p;
    return pt(p.lon, p.lat, heightAt(p.lon, p.lat) + 2.5);
  }
  function arc(A, B, side = 0) {
    const offset = new THREE.Vector3(-(B.y - A.y), B.x - A.x, 0).normalize().multiplyScalar(side);
    const c1 = A.clone().lerp(B, 0.25).add(offset), c2 = A.clone().lerp(B, 0.75).add(offset);
    c1.z = c2.z = Math.max(A.z, B.z) + Math.max(20, A.distanceTo(B) * 0.25);
    const curve = new THREE.CubicBezierCurve3(A, c1, c2, B);
    const v = new THREE.Vector3();
    for (let i = 1; i < 128; i++) {
      const t = i / 128;
      curve.getPoint(t, v);
      const lift = Math.max(0, surface(v.x, v.y) + Math.min(5, 100*t*(1-t)) - v.z) / (3*t*(1-t));
      c1.z += lift; c2.z += lift;
    }
    return curve;
  }
  const routes = new Map();
  function buildFlows(view, month) {
    flowPick.length = particles.length = 0;
    for (const route of routes.values()) route.group.visible = false;
    if (view === 'neutral') return;
    const yearly = month < 0;
    for (const f of S.data.flows) {
      if (f.source === 'AQUIFER_TADLA' && f.destination === 'TADLA') continue;
      const vol = yearly ? f[view].reduce((a, b) => a + b, 0) : f[view][month];
      const annualised = yearly ? vol : vol * 12;
      if (annualised < 2) continue;
      const key = [f.source, f.destination, f.kind].join('/');
      let route = routes.get(key);
      if (!route) {
        const curve = arc(endpoint(f.source), endpoint(f.destination));
        const color = f.kind === 'export' ? 0xa86a08 : f.source === 'AQUIFER_TADLA' ? 0x2f7d4f : 0x1b6ca8;
        const geo = new THREE.TubeGeometry(curve, 56, 1, 8, false);
        const tube = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
          color, transparent: true, opacity: 0.8, roughness: 0.55, depthWrite: false }));
        const group = new THREE.Group();
        group.add(tube); flowGroup.add(group);
        const pm = new THREE.MeshBasicMaterial({ color: 0xf4f7f6 });
        const centers = curve.getSpacedPoints(56);
        route = { tube, curve, centers, group, pm, dots: [] };
        routes.set(key, route);
        const count = geo.index.count;
        animate('flow-' + key, 1100, k => geo.setDrawRange(0, Math.floor(count*k/3)*3));
      }
      const { tube, curve, centers, group, pm, dots } = route;
      group.visible = true;
      const r = clamp(0.52 + Math.sqrt(annualised) * 0.065, 0.55, 3.5);
      const { position, normal } = tube.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        const c = centers[Math.floor(i / 9)];
        position.setXYZ(i, c.x + r*normal.getX(i), c.y + r*normal.getY(i), c.z + r*normal.getZ(i));
      }
      position.needsUpdate = true;
      tube.geometry.computeBoundingSphere();
      tube.userData.tip = `${placeName(f.source)} → ${placeName(f.destination)}\n${vol.toFixed(1)} Mm³ · ${yearly ? S.data.copy.year : S.data.months[month]}`;
      flowPick.push(tube);
      const n = clamp(Math.round(annualised / 45), 2, 10);
      while (dots.length < n) {
        const s = new THREE.Mesh(particleGeo, pm);
        group.add(s); dots.push({ s, curve, phase: 0 });
      }
      dots.forEach((p, i) => {
        p.s.visible = i < n;
        p.phase = i / n;
        p.s.scale.setScalar(r * 1.18);
        if (p.s.visible) particles.push(p);
      });
    }
  }
  function stepParticles(t) {
    if (flowGroup.visible) for (const p of particles) p.curve.getPointAt((t * 0.09 + p.phase) % 1, p.s.position);
  }

  // ------------------------------------------------------------------ solution assets
  const leverGroup = new THREE.Group();
  scene.add(leverGroup);
  const leverUnits = new Map();
  let leverSig = null;
  const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.2, ...extra });
  function nearestDam(lon, lat) {
    let best = null;
    for (const o of dams.values()) {
      const dist = (o.lon - lon) ** 2 + (o.lat - lat) ** 2;
      if (o.r.inRegion && (!best || dist < best.dist)) best = { o, dist };
    }
    return best.o;
  }
  function unit(list, parent, lon, lat, dx = 0, dy = 0, off = 0) {
    const g = new THREE.Group();
    const base = pt(lon, lat);
    g.position.set(base.x + dx, base.y + dy, 0);
    parent.add(g);
    g.position.z = surface(g.position.x, g.position.y) + off;
    list.push(g);
    return g;
  }
  function tank(g, color = 0x2f7d4f, r = 2.6, h = 7) {
    const body = new THREE.CylinderGeometry(r * 0.92, r, h, 20); body.rotateX(Math.PI / 2); body.translate(0, 0, h / 2);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h*0.14, 24), mat(color));
    lid.rotation.x = Math.PI/2;
    lid.position.z = h;
    const band = new THREE.Mesh(new THREE.TorusGeometry(r*0.95, r*0.085, 8, 24), mat(0x1b6ca8));
    band.position.z = h*0.58;
    g.add(new THREE.Mesh(body, mat(0xd9e4df)), lid, band);
  }
  function house(g) {
    const home = new THREE.Mesh(new THREE.BoxGeometry(3.6, 3.4, 3), mat(0xd9d2ba, { roughness: 0.85, metalness: 0 }));
    home.position.z = 1.5;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.9, 2.2, 4), mat(0xb83a26, { roughness: 0.8, metalness: 0 }));
    roof.rotation.x = Math.PI / 2; roof.rotation.y = Math.PI / 4; roof.position.z = 4.1;
    const tap = new THREE.Mesh(new THREE.SphereGeometry(0.7, 10, 8), mat(0x2f7d4f, { }));
    tap.position.set(2.1, -1.9, 1);
    g.add(home, roof, tap);
  }
  function buildAsset(l, holder) {
    const units = [];
    const pipes = [];
    const d = S.data;
    const cities = d.provinces;
    const T = d.tadla;
    const tag = { userData: { lever: l.key } };
    if (l.anchor === 'cities' && l.key === 'storage_autonomy_h') {
      for (const c of cities) tank(unit(units, holder, c.lon, c.lat, -9, 4, 0));
    } else if (l.anchor === 'cities') {
      for (const c of cities) {
        const g = unit(units, holder, c.lon, c.lat, 9, -4, 0);
        const box = new THREE.Mesh(new THREE.BoxGeometry(4.4, 3.2, 1.4), mat(0xe6a94c, { metalness: 0.5 }));
        box.position.z = 0.8;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.3, 8, 28), new THREE.MeshBasicMaterial({ color: 0xa86a08 }));
        ring.position.z = 2;
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.75,0.75,10,16), mat(0x1b6ca8));
        pipe.rotation.z = Math.PI/2;
        pipe.position.z = 0.85;
        const dial = new THREE.Mesh(new THREE.CylinderGeometry(1.45,1.45,0.65,16), mat(0xffffff));
        dial.rotation.x = Math.PI/2;
        dial.position.z = 1.85;
        g.add(box, ring, pipe, dial);
      }
    } else if (l.anchor === 'homes') {
      for (const c of cities) for (const [dx, dy] of [[-12, -8], [-6, -12], [2, -11]]) house(unit(units, holder, c.lon, c.lat, dx, dy, 0));
    } else if (l.anchor === 'drops') {
      for (const c of cities) {
        for (const dx of [-3.5, 0, 3.5]) {
          const g = unit(units, holder, c.lon, c.lat, dx, 7, 7 + Math.abs(dx) * 0.3);
          const drop = new THREE.Mesh(new THREE.SphereGeometry(1.3, 14, 10), mat(0x2f7d4f, { }));
          drop.scale.set(0.75, 0.75, 1.6);
          g.add(drop);
        }
      }
    } else if (l.anchor === 'pipes_all' || l.anchor === 'pipes_mountain') {
      const targets = l.anchor === 'pipes_all' ? cities : cities.filter((c) => ['KHENIFRA', 'AZILAL', 'BENI_MELLAL'].includes(c.id));
      const color = l.anchor === 'pipes_all' ? 0xa86a08 : 0x1b6ca8;
      for (const c of targets) {
        const dam = nearestDam(c.lon, c.lat);
        const A = endpoint(dam.r.id); A.z += 1;
        const B = pt(c.lon, c.lat, heightAt(c.lon, c.lat) + 1.5);
        const side = l.anchor === 'pipes_all' ? -6 : 6;
        const curve = arc(A, B, side);
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, l.anchor === 'pipes_all' ? 1.0 : 1.5, 10, false),
          mat(color));
        tube.material.transparent = true;
        tube.userData = { ...tag.userData, centers: curve.getSpacedPoints(60) };
        holder.add(tube);
        pipes.push(tube);
      }
    } else if (l.anchor === 'tadla_drip') {
      for (let row = 0; row < 4; row++) for (let col = 0; col < 7; col++) {
        const g = unit(units, holder, T.lon, T.lat, (col - 3) * 7.4, (row - 1.5) * 5.2, 0.3);
        const plot = new THREE.Mesh(new THREE.BoxGeometry(6.4, 4, 0.7), mat(0xa6c96b, { metalness: 0 }));
        const line = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.3, 0.3), new THREE.MeshBasicMaterial({ color: 0xd4e3a2 }));
        line.position.z = 0.55;
        g.add(plot, line);
      }
    } else if (l.anchor === 'tadla_plant') {
      const g = unit(units, holder, T.lon, T.lat, 30, 16, 0);
      const base = new THREE.Mesh(new THREE.BoxGeometry(22, 13, 1.6), mat(0x426d6a, { metalness: 0 }));
      base.position.z = 0.8;
      g.add(base);
      for (let i = 0; i < 3; i++) {
        const t = new THREE.Group(); t.position.set(-6 + i * 6, 0, 1.6); tank(t, 0x8fd3c0, 2.4, 5); g.add(t);
      }
    } else if (l.anchor === 'tadla_wells') {
      for (const [dx, dy] of [[-26, -10], [-14, 14], [22, -14]]) {
        const g = unit(units, holder, T.lon, T.lat, dx, dy, 0);
        const well = new THREE.CylinderGeometry(1.1, 1.5, 8, 14); well.rotateX(Math.PI / 2); well.translate(0, 0, 4);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(3, 0.4, 8, 24), new THREE.MeshBasicMaterial({ color: 0xa7ddff }));
        ring.position.z = 8.5;
        g.add(new THREE.Mesh(well, mat(0x65b7d6, { metalness: 0.6 })), ring);
      }
    } else if (l.anchor === 'coast') {
      const g = new THREE.Group();
      g.position.copy(pt(west, d.coast.lat, 0));
      g.position.x += 18;
      g.position.y += 18;
      g.position.z = surface(g.position.x, g.position.y);
      holder.add(g);
      units.push(g);
      const hall = new THREE.Mesh(new THREE.BoxGeometry(12, 7, 4), mat(0xc3c2b7, { metalness: 0.3 }));
      hall.position.z = 2;
      g.add(hall);
      for (const dx of [-9, 9]) { const t = new THREE.Group(); t.position.set(dx, 0, 0); tank(t, 0x1b6ca8, 2.6, 6); g.add(t); }
    }
    for (const u of units) u.traverse((o) => { if (o.isMesh) o.userData = tag.userData; });
    return { holder, units, pipes };
  }
  function rebuildLevers() {
    const sig = S.data.levers.map(l => l.key).join('|');
    if (sig === leverSig) return false;
    leverSig = sig;
    for (const key of anims.keys()) if (key.startsWith('lv')) anims.delete(key);
    clearGroup(leverGroup);
    leverUnits.clear();
    S.data.levers.forEach((l, idx) => {
      const holder = new THREE.Group();
      leverGroup.add(holder);
      const built = buildAsset(l, holder);
      leverUnits.set(l.key, built);
    });
    return true;
  }
  function displayAssets(selected = null) {
    const solo = selected !== null;
    anims.delete('project');
    for (const [key, built] of leverUnits) {
      built.holder.visible = !solo || key === selected;
      if (!built.holder.visible) continue;
      const scale = !solo ? 0.86 : key === 'drip_conversion_pct' ? 1.1
        : key === 'rural_connection_pct' || key === 'desal_mm3' ? 1.48 : 1.95;
      // Reuse the same centreline and tube normals for both presentation sizes.
      for (const pipe of built.pipes) {
        const { position, normal } = pipe.geometry.attributes;
        const radius = solo ? 1.8 : 0.54;
        for (let i = 0; i < position.count; i++) {
          const c = pipe.userData.centers[Math.floor(i/11)];
          position.setXYZ(i, c.x+radius*normal.getX(i), c.y+radius*normal.getY(i), c.z+radius*normal.getZ(i));
        }
        position.needsUpdate = true;
        pipe.geometry.computeBoundingSphere();
        pipe.material.opacity = solo ? 1 : 0.54;
      }
      const draw = k => {
        for (const u of built.units) u.scale.setScalar(scale*(0.15+0.85*k));
        for (const pipe of built.pipes) {
          pipe.geometry.setDrawRange(0, Math.floor(pipe.geometry.index.count*k/3)*3);
        }
      };
      if (solo) animate('project', 650, draw);
      else draw(1);
    }
    dirty = true;
  }

  // ------------------------------------------------------------------ static copy & UI
  const card = $('.card');
  const narr = $('.narr');
  const monthInput = $('.month');
  function fillStaticCopy(d) {
    const c = d.copy;
    root.setAttribute('aria-roledescription', c.year === 'Année' ? 'Récit interactif en 3D' : 'Interactive 3D story');
    $('.attribution').textContent = TERRAIN.attribution.replaceAll(' · ', ', ');
    monthInput.setAttribute('aria-label', c.month);
    $('.l-service').textContent = c.legend_service;
    $('.l-dam').textContent = c.legend_dam;
    $('.l-flow').textContent = c.legend_flow;
    $('.l-schematic').textContent = c.legend_schematic.replaceAll(' · ', '. ');
    $('.prev').setAttribute('aria-label', c.prev); $('.prev').title = c.prev;
    $('.next').setAttribute('aria-label', c.next); $('.next').title = c.next;
    const [b, a] = root.querySelectorAll('.seg button');
    b.textContent = c.before; a.textContent = c.after;
    tadlaLbl.el.textContent = c.tadla;
    coastLbl.el.textContent = c.downstream;
    renderDots();
    updatePlayButton();
    updateMonthUI();
  }
  const chapterId = () => S.data.chapters[S.chapter].id;
  function renderNarration(animated = true) {
    clearTimeout(S.narrTimer);
    const ch = S.data.chapters[S.chapter];
    const write = () => {
      $('.kicker').textContent = S.data.copy.chapter.replace('{i}', S.chapter + 1).replace('{n}', S.data.chapters.length);
      $('.title').textContent = ch.title;
      $('.text').textContent = ch.text;
      $('.stats').innerHTML = ch.stats.map((s) => `<div class="stat ${esc(s.tone)}"><b>${esc(String(s.value).replace(/^(.+) → \1$/, '$1'))}</b><span>${esc(s.label)}</span></div>`).join('');
      narr.classList.remove('swap');
    };
    if (!animated || REDUCED) { write(); return; }
    narr.classList.add('swap');
    S.narrTimer = setTimeout(write, 260);
  }
  function renderDots() {
    const dots = $('.dots');
    if (dots.children.length !== S.data.chapters.length) {
      dots.innerHTML = S.data.chapters.map((c, i) => `<button type="button" role="tab" data-i="${i}">${i + 1}<span class="fill"></span></button>`).join('');
      dots.querySelectorAll('button').forEach((b) => listen(b, 'click', () => goTo(Number(b.dataset.i))));
    }
    dots.querySelectorAll('button').forEach((b, i) => {
      if (i === S.chapter) S.progress = b.querySelector('.fill');
      b.title = S.data.chapters[i].title;
      b.setAttribute('aria-label', S.data.chapters[i].title);
      b.setAttribute('aria-selected', String(i === S.chapter));
      b.classList.toggle('done', i < S.chapter);
      b.classList.toggle('on', i === S.chapter);
      b.querySelector('.fill').style.width = i < S.chapter ? '100%' : '0%';
    });
  }
  function updatePlayButton() {
    const btn = $('.play');
    const last = S.chapter === S.data.chapters.length - 1;
    btn.textContent = S.playing ? 'Ⅱ' : last ? '↺' : '▷';
    const lab = S.playing ? S.data.copy.pause : last ? S.data.copy.replay : S.data.copy.play;
    btn.title = lab; btn.setAttribute('aria-label', lab);
    $('.hint').textContent = S.playing ? '' : S.data.copy.drag.replaceAll(' · ', ', ');
  }
  function updateMonthUI() {
    monthInput.value = String(S.month);
    const id = chapterId();
    monthInput.disabled = S.playing && id === 'drought';
    const name = S.month < 0 ? S.data.copy.year : S.data.months[S.month];
    $('.month-label').textContent = name;
    const badge = $('.monthbadge');
    badge.classList.toggle('on', S.month >= 0);
    if (S.month >= 0) {
      const year = Number(S.data.replayYear || 0);  // Sep-Dec belong to the previous calendar year
      const y = S.month < 4 ? year - 1 : year;
      badge.innerHTML = `<small>${esc(S.view === 'after' && id !== 'drought' ? S.data.copy.after : S.data.copy.before)}</small>${esc(name)} ${y || ''}`;
    }
    root.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.view === S.view));
  }

  // ------------------------------------------------------------------ cards
  function showCard(html) { card.innerHTML = html; card.classList.add('on'); }
  function hideCard() { card.classList.remove('on'); S.card = null; }
  function leverCard() {
    const L = S.data.levers;
    const c = S.data.copy;
    if (!L.length) { showCard(`<div class="c-eyebrow">${esc(S.data.chapters[S.chapter].title)}</div><p class="c-build">${esc(c.no_levers_card)}</p>`); return; }
    const i = ((S.leverIdx % L.length) + L.length) % L.length;
    const l = L[i];
    if (chapterId() === 'plan') displayAssets(l.key);
    showCard(`<div class="c-eyebrow">${esc(l.title)}, ${esc(l.valueLabel)}</div>
      <div class="c-title">${esc(l.component)}</div><div class="c-where">${esc(l.location.replaceAll(' · ', ', '))}</div>
      <p class="c-build">${esc(l.build)}</p>
      <div class="c-impact"><span>${esc(l.metric)}, ${esc(c.before)}</span><b>${esc(l.before)}</b>
        <span>${esc(c.own_effect)}</span><b class="${l.improves ? 'good' : ''}">${esc(l.own)}</b>
        <span>${esc(c.package)}</span><b>${esc(l.package)}</b></div>
      <div class="c-progress">${L.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('')}</div>`);
  }
  function provinceCard(id) {
    const o = provs.get(id); if (!o) return;
    const p = o.p; const c = S.data.copy;
    // before → after only when the displayed value changes; green = better, orange = worse
    const row = (lab, b, a, { unit = '', dec = 1, higher = true, fmt = null } = {}) => {
      const show = fmt || ((v) => `${Number(v).toFixed(dec)}${unit}`);
      const B = show(b); const A = show(a);
      if (B === A) return `<span>${esc(lab)}</span><b>${B}</b>`;
      const col = (Number(a) > Number(b)) === higher ? '#2F7D4F' : '#B83A26';
      return `<span>${esc(lab)}</span><b>${B} → <span style="color:${col}">${A}</span></b>`;
    };
    const k = (v) => `${Math.round(v / 1000)}k`;
    S.card = id;
    showCard(`<div class="c-eyebrow">${esc(p.capital)}</div><div class="c-title">${esc(p.name)}</div>
      <div class="c-where">${Number(p.population).toLocaleString()} ${esc(c.residents)}, ${p.localShare}% ${esc(c.local_sources)}</div>
      <div class="c-impact">${row(c.hours, p.before.annual, p.after.annual)}${row(c.worst, p.before.worst, p.after.worst, { unit: ' h' })}
      ${row(c.breakdowns, p.before.breakdown, p.after.breakdown, { higher: false })}${row(c.no_tap, p.before.noTap, p.after.noTap, { higher: false, fmt: k })}</div>`);
  }

  // ------------------------------------------------------------------ chapters
  function viewFor(id) {
    if (id === 'basin') return 'neutral';
    if (id === 'change') return S.view;
    if (id === 'explore') return S.view;
    return 'before';
  }
  function preset(id) {
    // Degrees west of north and above the horizon. Keep the Atlas on the far side.
    const angles = {
      basin: [23, 29], drought: [15, 46], who: [20, 35], flows: [12, 44],
      plan: [18, 36], change: [14, 39], explore: [12, 42],
    };
    // Match the projected slab to the stage before fitting the frustum.
    const [bearing, elevation] = angles[id];
    const az = THREE.MathUtils.degToRad(bearing);
    const el = THREE.MathUtils.degToRad(clamp(elevation + (1.65 - camera.aspect) * 22, 26, 60));
    const dir = new THREE.Vector3(-Math.sin(az)*Math.cos(el), Math.cos(az)*Math.cos(el), Math.sin(el));
    const right = new THREE.Vector3().crossVectors(camera.up, dir).normalize();
    const up = new THREE.Vector3().crossVectors(dir, right);
    // Fit opposite frustum planes independently, including perspective at the near corners.
    const ty = Math.tan(THREE.MathUtils.degToRad(camera.fov/2)) * 0.96;
    const tx = ty * camera.aspect * 0.99;
    let l = 0, r = 0, b = 0, t = 0;
    const v = new THREE.Vector3();
    function include(x, y, z) {
      v.set(x, y, z);
      const depth = v.dot(dir);
      l = Math.max(l, depth - v.dot(right)/tx);
      r = Math.max(r, depth + v.dot(right)/tx);
      b = Math.max(b, depth - v.dot(up)/ty);
      t = Math.max(t, depth + v.dot(up)/ty);
    }
    for (const x of [-P.w/2, P.w/2]) for (const y of [-P.h/2, P.h/2]) include(x,y,-9);
    for (let j = 0; j < rows; j += 3) for (let i = 0; i < cols; i += 3) {
      include((i/(cols-1)-0.5)*P.w, (0.5-j/(rows-1))*P.h, heights[j*cols+i]);
    }
    // leave room above the dam gauges for their names
    for (const o of dams.values()) { o.lbl.updateWorldMatrix(true, false); v.setFromMatrixPosition(o.lbl.matrixWorld); include(v.x, v.y, v.z + 16); }
    const target = right.multiplyScalar((r-l)*tx/2).addScaledVector(up, (t-b)*ty/2);
    let dist = Math.max(l+r, b+t)/2;
    // Put the orbit pivot on the terrain without changing the fitted camera position.
    const shift = (12-target.z)/dir.z;
    target.addScaledVector(dir, shift);
    dist -= shift;
    if (id === 'who') {
      target.copy(provs.get(S.data.worst).pin.position);
      dist *= 0.61;
    }
    return { target, dist, dir };
  }
  function flyTo(pr, dur = 2300) {
    const fromP = camera.position.clone(); const fromT = controls.target.clone();
    const toT = pr.target.clone();
    const toP = toT.clone().add(pr.dir.clone().normalize().multiplyScalar(pr.dist));
    animate('camera', dur, (k) => { controls.target.copy(fromT).lerp(toT, k); camera.position.copy(fromP).lerp(toP, k); });
  }
  function applyVisuals(id, dur) {
    const view = viewFor(id);
    S.focus = id === 'who' ? S.data.worst : null;
    for (const [pid, o] of provs) o.dim = id === 'who' && pid !== S.data.worst ? 1 : 0;
    paintProvinces(view, S.month, dur);
    setDams(view, S.month, dur);
    uniforms.fields.value = ['flows','plan','change','explore'].includes(id) ? 1 : 0;
    flowGroup.visible = ['flows', 'change', 'explore'].includes(id);
    if (flowGroup.visible) buildFlows(view, S.month);
    $('.l-flow').parentElement.style.display = flowGroup.visible && flowPick.length ? '' : 'none';
    leverGroup.visible = id === 'plan' || (view === 'after' && ['change', 'explore'].includes(id));
    if (leverGroup.visible && id !== 'plan') displayAssets();
    places.children[1].visible = ['flows', 'change', 'explore'].includes(id);
    tadlaLbl.obj.visible = ['flows', 'plan'].includes(id);
    for (const o of dams.values()) o.lbl.visible = id !== 'who';
    rain.obj.visible = (id === 'drought' || id === 'explore') && S.month >= 0;
    $('.seg').style.visibility = ['change', 'explore'].includes(id) ? 'visible' : 'hidden';
    controls.autoRotate = id === 'drought' && S.playing && !REDUCED;
    if (id === 'plan') {
      S.leverIdx = clamp(S.leverIdx, 0, Math.max(0, S.data.levers.length-1));
      leverCard();
    }
    else if (S.card && provs.has(S.card)) provinceCard(S.card);
    else hideCard();
    updateMonthUI();
  }
  function goTo(i, { fly = true } = {}) {
    const n = S.data.chapters.length;
    S.chapter = clamp(i, 0, n - 1);
    S.chapterT0 = performance.now();
    S.pausedAt = 0;
    S.timers = [];
    S.leverIdx = -1;
    S.lastMonthStep = -2;
    S.card = null;
    const id = chapterId();
    if (id === 'drought') S.month = S.playing ? 0 : (S.month < 0 ? 0 : S.month);
    else if (id !== 'explore') S.month = -1;
    if (id === 'change' && !REDUCED) {
      S.view = 'after';
      applyVisuals('flows', 600);
      paintProvinces('before', -1, 600);
      schedule(1700, () => { if (chapterId() === 'change') applyVisuals('change', 2600); });
    } else {
      if (id === 'change') S.view = 'after';
      applyVisuals(id, 1100);
    }
    if (id !== 'basin') { anims.delete('river'); river.reveal = 1; }
    if (id === 'basin') { river.reveal = 0; animate('river', 3600, (k) => { river.reveal = k; }, 400); }
    if (fly) { S.manual = false; flyTo(preset(id)); }
    if (id === 'explore') S.playing = false;
    renderNarration(true);
    renderDots();
    updatePlayButton();
    persist();
  }
  function chapterDuration(id) {
    if (id === 'plan') return Math.max(5200, LEVER_STEP * Math.max(S.data.levers.length, 1) + 1200);
    return DURATIONS[id] || null;
  }
  function stepStory(now) {
    for (let i = S.timers.length - 1; i >= 0; i--) if (now >= S.timers[i].at) { const t = S.timers.splice(i, 1)[0]; t.fn(); }
    if (!S.playing) return;
    const id = chapterId();
    const elapsed = now - S.chapterT0;
    if (id === 'drought') {
      const m = clamp(Math.floor((elapsed - 1300) / 1200), 0, 11);
      if (elapsed > 1300 && m !== S.lastMonthStep) {
        S.lastMonthStep = m; S.month = m;
        paintProvinces('before', m, 950); setDams('before', m, 950);
        rain.obj.visible = true;
        updateMonthUI();
      }
    }
    if (id === 'plan' && S.data.levers.length) {
      const idx = Math.floor(Math.max(0, elapsed - 900) / LEVER_STEP);
      if (idx !== S.leverIdx && idx < S.data.levers.length) { S.leverIdx = idx; leverCard(); }
    }
    const dur = chapterDuration(id);
    const fill = S.progress;
    if (fill && dur && now - (S.progressTime || 0) > 100) {
      S.progressTime = now;
      fill.style.width = `${clamp((elapsed / dur) * 100, 0, 100)}%`;
    }
    if (dur && elapsed >= dur) goTo(S.chapter + 1);
  }
  function setPlaying(on) {
    const now = performance.now();
    if (on && S.chapter === S.data.chapters.length - 1) { S.playing = true; goTo(0); return; }
    if (on && !S.playing) S.chapterT0 = now - (S.pausedAt || 0);
    if (!on && S.playing) S.pausedAt = now - S.chapterT0;
    S.playing = on;
    controls.autoRotate = on && chapterId() === 'drought' && !REDUCED;
    updatePlayButton();
    updateMonthUI();
  }

  // ------------------------------------------------------------------ interaction
  listen($('.play'), 'click', () => setPlaying(!S.playing));
  listen($('.prev'), 'click', () => goTo(S.chapter - 1));
  listen($('.next'), 'click', () => goTo(S.chapter + 1));
  root.querySelectorAll('.seg button').forEach((b) => listen(b, 'click', () => {
    S.timers.length = 0;
    S.view = b.dataset.view;
    persist();
    applyVisuals(chapterId() === 'change' ? 'explore' : chapterId(), 900);
  }));
  listen(monthInput, 'input', () => {
    if (S.playing) setPlaying(false);
    S.month = Number(monthInput.value);
    const id = chapterId();
    const view = viewFor(id) === 'neutral' ? 'before' : viewFor(id);
    paintProvinces(view, S.month, 450); setDams(view, S.month, 450);
    if (flowGroup.visible) buildFlows(view, S.month);
    $('.l-flow').parentElement.style.display = flowGroup.visible && flowPick.length ? '' : 'none';
    rain.obj.visible = (id === 'drought' || id === 'explore') && S.month >= 0;
    updateMonthUI();
  });
  listen(root, 'keydown', (e) => {
    if (e.target === monthInput || e.target.tagName === "BUTTON") return;
    if (e.key === 'ArrowRight') { goTo(S.chapter + 1); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { goTo(S.chapter - 1); e.preventDefault(); }
    if (e.key === ' ') { setPlaying(!S.playing); e.preventDefault(); }
  });
  controls.addEventListener('start', () => {
    S.manual = true;
    anims.delete('camera');
    if (S.playing) setPlaying(false);
  });
  const tooltip = $('.tooltip');
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let hoverQueued = null;
  function pick(ev) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const objs = [...pickables, ...(flowGroup.visible ? flowPick : []), ...(leverGroup.visible ? leverGroup.children.filter(group => group.visible) : [])];
    const hit = raycaster.intersectObjects(objs, true)[0];
    // Traverse just the ray's intersection with the DEM envelope. No triangle scan.
    const ray = raycaster.ray;
    const v = projected;
    const dz = -ray.direction.z;
    if (dz <= 0) return { hit, rect };
    const end = Math.min(hit?.distance ?? Infinity, ray.origin.z / dz);
    const start = Math.max(0, (ray.origin.z - 65) / dz);
    for (let t = start; t <= end; t += 0.6) {
      ray.at(t, v);
      if (Math.abs(v.x) > P.w / 2 || Math.abs(v.y) > P.h / 2 || v.z > surface(v.x, v.y)) continue;
      const id = provinceAt(...toLonLat(v));
      return { hit: id ? { object: provs.get(id).pin } : null, rect };
    }
    return { hit, rect };
  }
  function tipFor(obj) {
    const u = obj.userData || {};
    const c = S.data.copy;
    const view = viewFor(chapterId()) === 'neutral' ? 'before' : viewFor(chapterId());
    if (u.kind === 'province') {
      const p = provs.get(u.id).p;
      return `${p.name}, ${p.capital}\n${c.before}: ${p.before.annual.toFixed(1)} ${c.hours}\n${c.after}: ${p.after.annual.toFixed(1)} ${c.hours}`;
    }
    if (u.kind === 'dam') {
      const o = dams.get(u.id);
      return `${o.r.name}${o.r.inRegion ? '' : ` (${c.outside})`}\n${c.legend_dam}: ${o.fill.toFixed(0)}% · ${view === 'after' ? c.after : c.before}`;
    }
    if (u.tip) return u.tip;
    if (u.lever) { const l = S.data.levers.find((x) => x.key === u.lever); return l ? `${l.component}\n${l.location}` : ''; }
    return '';
  }
  listen(renderer.domElement, 'pointermove', (ev) => {
    if (hoverQueued) return;
    hoverQueued = requestAnimationFrame(() => {
      hoverQueued = null;
      const { hit, rect } = pick(ev);
      const text = hit ? tipFor(hit.object) : '';
      if (text) {
        tooltip.textContent = text;
        tooltip.style.display = 'block';
        tooltip.style.left = `${clamp(ev.clientX - rect.left + 14, 8, rect.width - 270)}px`;
        tooltip.style.top = `${clamp(ev.clientY - rect.top + 14, 8, rect.height - 90)}px`;
      } else tooltip.style.display = 'none';
    });
  });
  listen(renderer.domElement, 'pointerleave', () => {
    // drop a hover still queued for the next frame, or it re-shows the tooltip after the pointer has left
    if (hoverQueued) { cancelAnimationFrame(hoverQueued); hoverQueued = null; }
    tooltip.style.display = 'none';
  });
  listen(renderer.domElement, 'click', (ev) => {
    const { hit } = pick(ev);
    const u = hit?.object?.userData || {};
    if (u.kind === 'province') { if (S.playing) setPlaying(false); provinceCard(u.id); }
    else if (u.lever && chapterId() !== 'plan') {
      const i = S.data.levers.findIndex((l) => l.key === u.lever);
      if (i >= 0) { S.leverIdx = i; leverCard(); }
    } else if (!hit && chapterId() !== 'plan') hideCard();
  });

  // ------------------------------------------------------------------ lifecycle
  let width = 0, height = 0, raf = 0, last = performance.now(), time = 0, lastPaint = 0;
  function resize() {
    width = Math.max(stage.clientWidth, 1);
    height = Math.max(stage.clientHeight, 1);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (S.data && !S.manual && width > 1 && S.lastAspect !== camera.aspect) {
      S.lastAspect = camera.aspect;
      flyTo(preset(chapterId()), 0);
    }
    dirty = measure = true;
  }
  const ro = new ResizeObserver(resize);
  ro.observe(stage);
  const io = new IntersectionObserver(entries => {
    S.visible = entries.some(e => e.isIntersecting);
    visibility();
  });
  io.observe(stage);
  function visibility() {
    const now = performance.now();
    if (!S.visible || document.hidden) {
      S.hiddenAt ??= now;
      cancelAnimationFrame(raf);
    } else if (S.hiddenAt != null) {
      const gap = now - S.hiddenAt;
      S.hiddenAt = null;
      S.chapterT0 += gap;
      for (const a of anims.values()) a.t0 += gap;
      for (const timer of S.timers) timer.at += gap;
      last = now;
      dirty = true;
      raf = requestAnimationFrame(loop);
    }
  }
  listen(document, 'visibilitychange', visibility);
  document.fonts?.ready.then(() => { dirty = measure = true; });
  controls.addEventListener('change', () => { dirty = true; });
  function loop(now) {
    if (S.disposed || S.hiddenAt != null) return;
    raf = requestAnimationFrame(loop);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (!REDUCED) time += dt;
    if (S.playing || S.timers.length) stepStory(now);
    const moving = anims.size > 0;
    if (moving) stepAnims(now);
    controls.update();
    // Keep orbit and transitions at display cadence. Limit quiet water animation.
    if (!dirty && !moving && (REDUCED || now - lastPaint < 40)) return;
    uniforms.reveal.value = river.reveal;
    uniforms.clockTime.value = time;
    stepParticles(time);
    stepRain(REDUCED ? 0 : Math.min(0.08, (now - lastPaint) / 1000));
    renderer.render(scene, camera);
    if (dirty) {
      layoutNames();
      // the default views look south, towards the Atlas: keep north visible
      const dx = controls.target.x - camera.position.x, dy = controls.target.y - camera.position.y;
      compass.style.transform = `rotate(${Math.atan2(-dx, dy)}rad)`;
    }
    dirty = false;
    lastPaint = now;
  }

  function update(d) {
    if (S.disposed || !d || d.hash === S.hash) return;
    const first = !S.data;
    S.hash = d.hash;
    S.data = d;
    if (first) {
      buildProvinces(d);
      buildDams(d);
      const priority = item => item.el.classList.contains('dam') ? 1 : item.el.classList.contains('water') ? 2 : 0;
      names.sort((a,b) => priority(a)-priority(b));
      buildPlaces(d);
      buildRain();
      rebuildLevers();
      fillStaticCopy(d);
      S.chapter = clamp(S.chapter, 0, d.chapters.length - 1);
      resize();
      const startAt = S.chapter;
      const pr = preset(chapterId());
      camera.position.copy(pr.target.clone().add(pr.dir.clone().normalize().multiplyScalar(pr.dist * 1.35)));
      controls.target.copy(pr.target);
      goTo(startAt);
      root.querySelector('.loading').classList.add('gone');
      raf = requestAnimationFrame(loop);
      return;
    }
    // new scenario or solutions: keep the chapter, animate everything to the new numbers.
    // Scene objects keep references to their data rows - point them at the new rows first.
    for (const p of d.provinces) if (provs.has(p.id)) provs.get(p.id).p = p;
    for (const r of d.reservoirs) if (dams.has(r.id)) dams.get(r.id).r = r;
    fillStaticCopy(d);
    rebuildLevers();
    const id = chapterId();
    renderNarration(false);
    applyVisuals(id, 900);
  }

  function dispose() {
    S.disposed = true;
    cancelAnimationFrame(raf);
    ro.disconnect(); io.disconnect();
    controls.dispose();
    disposeObject(scene);
    renderer.dispose();
    renderer.domElement.remove();
    labels.remove();
    if (hoverQueued) cancelAnimationFrame(hoverQueued);
    clearTimeout(S.narrTimer);
    for (const texture of textures) texture.dispose();
    sun.shadow.dispose();
    particleGeo.dispose();
    events.abort();
    anims.clear(); routes.clear();
  }

  return { update, dispose };
}
