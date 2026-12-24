"""Bake the static relief used by the 3D basin map and the river profile (run once, by hand).

    uv run python -m src.region.build_terrain [osm_cache_dir]

Sources: Terrain Tiles on AWS (terrarium encoding, ~260 m at zoom 9) and OpenStreetMap
(river courses, reservoir outlines, via Overpass). Output: ``data/reference/bmk_terrain.json``.
The app only reads that file; it never calls these services.
"""

from __future__ import annotations

import base64
import heapq
import io
import json
import math
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx
import numpy as np
from PIL import Image

from src.config import DATA_DIR

OUT = DATA_DIR / "reference" / "bmk_terrain.json"
WEST, EAST, SOUTH, NORTH = -8.35, -5.05, 31.2, 33.6
COLS, ROWS, ZOOM = 340, 290, 9
TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
OVERPASS = "https://overpass-api.de/api/interpreter"
_BOX = "(31.3,-8.4,33.4,-5.1)"
QUERIES = {
    "rivers": f"[out:json][timeout:50];way[waterway=river]{_BOX};out tags geom;",
    "lakes": f"[out:json][timeout:50];relation[natural=water]{_BOX};out geom;",
}
LAKES = {"HANSALI": "Hansali", "BIN_EL_OUIDANE": "Ouidane", "AL_MASSIRA": "Massira"}


# --------------------------------------------------------------------------- elevation
def _px(lon: np.ndarray, lat: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    n = 256 * 2**ZOOM
    r = np.radians(lat)
    return (lon + 180) / 360 * n, (1 - np.arcsinh(np.tan(r)) / math.pi) / 2 * n


def load_dem() -> tuple[np.ndarray, int, int]:
    x, y = _px(np.array([WEST, EAST]), np.array([NORTH, SOUTH]))
    tx = range(int(x[0] // 256), int(x[1] // 256) + 1)
    ty = range(int(y[0] // 256), int(y[1] // 256) + 1)
    with httpx.Client(timeout=30) as client, ThreadPoolExecutor(8) as pool:
        def get(t):
            r = client.get(TILES.format(z=ZOOM, x=t[0], y=t[1]))
            r.raise_for_status()
            a = np.asarray(Image.open(io.BytesIO(r.content)).convert("RGB"), dtype=np.float64)
            return t, a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        dem = np.zeros((256 * len(ty), 256 * len(tx)))
        for (i, j), a in pool.map(get, [(i, j) for i in tx for j in ty]):
            r0, c0 = (j - ty[0]) * 256, (i - tx[0]) * 256
            dem[r0:r0 + 256, c0:c0 + 256] = a
    return dem, tx[0] * 256, ty[0] * 256


def sampler(dem, ox, oy):
    def at(lon, lat):
        x, y = _px(np.asarray(lon, float), np.asarray(lat, float))
        return dem[np.clip((y - oy).astype(int), 0, dem.shape[0] - 1),
                   np.clip((x - ox).astype(int), 0, dem.shape[1] - 1)]
    return at


def grid(at) -> np.ndarray:
    """Mean of 3x3 samples per cell, rows north -> south."""
    lon, lat = np.linspace(WEST, EAST, COLS), np.linspace(NORTH, SOUTH, ROWS)
    dx, dy = (EAST - WEST) / (COLS - 1) / 3, (NORTH - SOUTH) / (ROWS - 1) / 3
    acc = sum(at(*np.meshgrid(lon + i * dx, lat + j * dy)) for i in (-1, 0, 1) for j in (-1, 0, 1))
    return np.clip(np.rint(acc / 9), 0, 65535).astype("<u2")


# --------------------------------------------------------------------------- OpenStreetMap
def overpass(name: str, cache: Path | None) -> list[dict]:
    if cache and (cache / f"{name}.json").exists():
        return json.loads((cache / f"{name}.json").read_text(encoding="utf-8"))["elements"]
    r = httpx.post(OVERPASS, data={"data": QUERIES[name]}, timeout=90, headers={"User-Agent": "geo-bake/1.0"})
    r.raise_for_status()
    return r.json()["elements"]


def km(a, b) -> float:
    return math.hypot((a[0] - b[0]) * 111.32 * math.cos(math.radians((a[1] + b[1]) / 2)), (a[1] - b[1]) * 110.57)


def river_graph(ways: list[dict]) -> dict:
    graph: dict = {}
    ends = []
    for w in ways:
        p = [(round(g["lon"], 6), round(g["lat"], 6)) for g in w["geometry"]]
        for a, b in zip(p, p[1:]):
            d = km(a, b)
            graph.setdefault(a, []).append((b, d))
            graph.setdefault(b, []).append((a, d))
        ends += [p[0], p[-1]]
    ends = list(dict.fromkeys(ends))
    for i, a in enumerate(ends):  # bridge mapping gaps (reservoirs, unmapped reaches), heavily penalised
        for b in ends[i + 1:]:
            if abs(a[0] - b[0]) < 0.13 and abs(a[1] - b[1]) < 0.13:
                d = 5 * km(a, b)
                graph[a].append((b, d))
                graph[b].append((a, d))
    return graph


def route(graph, start, goal):
    s, g = (min(graph, key=lambda n: km(n, p)) for p in (start, goal))
    dist, prev, heap = {s: 0.0}, {}, [(0.0, s)]
    while heap:
        d, n = heapq.heappop(heap)
        if n == g:
            break
        if d > dist[n]:
            continue
        for m, w in graph[n]:
            if d + w < dist.get(m, math.inf):
                dist[m], prev[m] = d + w, n
                heapq.heappush(heap, (d + w, m))
    path = [g]
    while path[-1] != s:
        path.append(prev[path[-1]])
    return path[::-1]


def simplify(p, tol):
    """Douglas-Peucker in degrees (iterative)."""
    keep, stack = {0, len(p) - 1}, [(0, len(p) - 1)]
    a = np.array(p)
    while stack:
        i, j = stack.pop()
        if j - i < 2:
            continue
        v, w = a[j] - a[i], a[i + 1:j] - a[i]
        n = np.hypot(*v)
        d = np.abs(v[0] * w[:, 1] - v[1] * w[:, 0]) / n if n > 1e-9 else np.hypot(w[:, 0], w[:, 1])
        k = int(d.argmax())
        if d[k] > tol:
            k += i + 1
            keep.add(k)
            stack += [(i, k), (k, j)]
    return [[round(float(x), 4), round(float(y), 4)] for x, y in a[sorted(keep)]]


def rings(rel: dict, role: str) -> list[list]:
    parts = [[(g["lon"], g["lat"]) for g in m["geometry"]] for m in rel["members"]
             if m.get("geometry") and (m.get("role") or "outer") == role]
    out = []
    while parts:
        r = parts.pop()
        while r[0] != r[-1]:
            hit = next((i for i, q in enumerate(parts) if r[-1] in (q[0], q[-1])), None)
            if hit is None:
                break
            q = parts.pop(hit)
            r += (q if q[0] == r[-1] else q[::-1])[1:]
        if r[0] == r[-1]:
            out.append(r)
    return out


def main() -> None:
    cache = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    dem, ox, oy = load_dem()
    at = sampler(dem, ox, oy)
    ways = [e for e in overpass("rivers", cache) if e["type"] == "way"]
    graph = river_graph(ways)
    lakes, sites = {}, {}
    rels = [e for e in overpass("lakes", cache) if e["type"] == "relation"]
    for key, word in LAKES.items():
        rel = next(e for e in rels if word.lower() in e["tags"].get("name", "").lower())
        outer = max(rings(rel, "outer"), key=len)
        lakes[key] = [simplify(outer, 0.0012)]
        sites[key] = tuple(np.mean(outer, axis=0).round(4).tolist())

    # The rivers are routed through the mapped lakes, not the dam coordinates of src/config.py:
    # those of Ahmed El Hansali fall ~20 km away from its reservoir.
    source, khenifra = (-5.41, 33.05), (-5.669, 32.94)
    hansali, bin_, massira = (sites[k] for k in LAKES)
    main_stem = [p for a, b in ((source, khenifra), (khenifra, hansali), (hansali, massira))
                 for p in route(graph, a, b)]
    stem = set(main_stem)
    abid = route(graph, (-5.62, 32.27), bin_) + route(graph, bin_, massira)
    abid = abid[: next(i for i, p in enumerate(abid) if p in stem) + 1]
    confluence = abid[-1]

    # longitudinal profile of the main stem: 200 points, forced to fall downstream (DEM noise in gorges)
    a = np.array(main_stem)
    seg = np.array([0.0] + [km(p, q) for p, q in zip(main_stem, main_stem[1:])]).cumsum()
    s = np.linspace(0, seg[-1], 200)
    z = np.minimum.accumulate(at(np.interp(s, seg, a[:, 0]), np.interp(s, seg, a[:, 1])))
    marks = {name: round(float(seg[int(np.argmin([km(p, q) for q in main_stem]))]), 1) for name, p in
             (("KHENIFRA", khenifra), ("HANSALI", hansali), ("CONFLUENCE", confluence), ("AL_MASSIRA", massira))}
    elev = grid(at)
    data = {
        "bounds": [WEST, SOUTH, EAST, NORTH], "cols": COLS, "rows": ROWS,
        "elevation": base64.b64encode(elev.tobytes()).decode(),
        "rivers": {"oum_er_rbia": simplify(main_stem, 0.002), "el_abid": simplify(abid, 0.002)},
        "lakes": lakes, "lake_centers": sites,
        "profile": {"km": [round(float(v), 1) for v in s], "m": [round(float(v)) for v in z], "marks": marks},
        "attribution": "Terrain Tiles (Mapzen / AWS; SRTM and others) · © OpenStreetMap contributors (ODbL)",
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    print(f"{OUT.name}: {OUT.stat().st_size / 1024:.0f} kB, relief {elev.min()}-{elev.max()} m, "
          f"stem {seg[-1]:.0f} km, marks {marks}")
    print({k: len(v) for k, v in data["rivers"].items()}, {k: [len(r) for r in v] for k, v in lakes.items()})
    print("profile", data["profile"]["m"][::20])


if __name__ == "__main__":
    main()
