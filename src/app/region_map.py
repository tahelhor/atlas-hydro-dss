"""Drawn maps of the region (province outlines, rivers): no tiles to download, so they show at once,
follow the page colours and always fit the space they get."""

from __future__ import annotations

from functools import lru_cache

import plotly.graph_objects as go

from src.app.ui import BLUE, FONT, GRID, MUTED, SURFACE, SURFACE_2, TEXT
from src.region.provinces import province_geojson
from src.region.relief import relief


def _ring_area(ring: list) -> float:
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:]))


@lru_cache(maxsize=1)
def provinces() -> dict:
    """Province shapes with clockwise outer rings, the order d3 (Plotly geo) needs to fill them."""
    features = []
    for f in province_geojson()["features"]:
        g = f["geometry"]
        polygons = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        fixed = [[ring if (_ring_area(ring) < 0) == (i == 0) else ring[::-1] for i, ring in enumerate(poly)]
                 for poly in polygons]
        features.append({"type": "Feature", "id": f["id"], "properties": f["properties"],
                         "geometry": {"type": "MultiPolygon", "coordinates": fixed}})
    return {"type": "FeatureCollection", "features": features}


def province_layer(z: list | None = None, colorscale=None, **kw) -> go.Choropleth:
    """The five provinces, flat grey by default or coloured by ``z`` (same order as the features)."""
    gj = provinces()
    ids = [f["id"] for f in gj["features"]]
    flat = z is None
    return go.Choropleth(
        geojson=gj, locations=ids, featureidkey="id", z=[0] * len(ids) if flat else z,
        colorscale=[[0, SURFACE_2], [1, SURFACE_2]] if flat else colorscale,
        marker=dict(line=dict(color=SURFACE, width=1.5)), showscale=False,
        **({"hoverinfo": "skip"} if flat else {}), **kw)


def river_layers(width: float = 2.0) -> list[go.Scattergeo]:
    return [go.Scattergeo(lon=[p[0] for p in course], lat=[p[1] for p in course], mode="lines",
                          line=dict(width=width, color=BLUE), hoverinfo="skip", showlegend=False)
            for course in relief()["rivers"].values()]


def map_layout(fig: go.Figure, height: int, lon: tuple[float, float], lat: tuple[float, float]) -> go.Figure:
    fig.update_layout(
        template="none", height=height, margin=dict(l=0, r=0, t=0, b=0), showlegend=False, dragmode=False,
        paper_bgcolor="rgba(0,0,0,0)", font=dict(color=MUTED, size=12, family=FONT),
        hoverlabel=dict(bgcolor=SURFACE, bordercolor=GRID, font=dict(color=TEXT)),
        geo=dict(visible=False, projection=dict(type="mercator"), bgcolor="rgba(0,0,0,0)",
                 lonaxis=dict(range=list(lon)), lataxis=dict(range=list(lat))),
    )
    return fig
