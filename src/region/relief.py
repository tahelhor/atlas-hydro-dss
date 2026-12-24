"""Read access to the baked relief file (built by ``src.region.build_terrain``)."""

from __future__ import annotations

import json
from functools import cache

from src.config import DATA_DIR

TERRAIN_PATH = DATA_DIR / "reference" / "bmk_terrain.json"
LAKE_NODES = {"HANSALI": "DAM_AHMED_EL_HANSALI", "BIN_EL_OUIDANE": "DAM_BIN_EL_OUIDANE", "AL_MASSIRA": "DAM_AL_MASSIRA"}


@cache
def relief() -> dict:
    return json.loads(TERRAIN_PATH.read_text(encoding="utf-8"))


def lake_sites() -> dict[str, list[float]]:
    """Node id -> [lon, lat] of the mapped reservoir."""
    return {LAKE_NODES[k]: v for k, v in relief()["lake_centers"].items()}
