"""Export what the static web app needs from the Python project (run from the repo root):

    uv run python web/export_data.py            # settings, texts, archive, live snapshot -> web/data
    uv run python web/export_data.py --golden   # also the reference results the JS tests compare with

Python stays the single source of settings, texts and sourced facts; the web app never repeats them.
"""

from __future__ import annotations

import asyncio
import dataclasses
import json
import sys
from datetime import date, datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import httpx  # noqa: E402
import polars as pl  # noqa: E402

from src import config, warehouse  # noqa: E402
from src.app import i18n  # noqa: E402
from src.app.region_map import provinces as fixed_provinces  # noqa: E402
from src.app.views import crisis, operations, simulator, simulator_map  # noqa: E402
from src.ingestion import fetch_hydro_climate as etl  # noqa: E402
from src.ingestion.validator import GloFASPayload, WeatherPayload, validate_rows  # noqa: E402
from src.models import regional_planner as rp, water_optimizer as wo  # noqa: E402
from src.region import planner_config as pc  # noqa: E402
from src.region.diagnostics import (  # noqa: E402
    REF_END, REF_START, amplification, drought_streak, hydro_year_table, load_climate_monthly, load_discharge_monthly,
)
from src.region.knowledge import knowledge_base  # noqa: E402
from src.region.provinces import PROVINCES  # noqa: E402
from src.region.relief import relief  # noqa: E402

WEB = Path(__file__).resolve().parent
OUT, FIX = WEB / "data", WEB / "test" / "fixtures"


def plain(o):
    if dataclasses.is_dataclass(o):
        return plain({f.name: getattr(o, f.name) for f in dataclasses.fields(o)})
    if isinstance(o, dict):
        return {str(k): plain(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [plain(v) for v in o]
    if isinstance(o, (date, datetime)):
        return o.isoformat()
    return o


def write(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(plain(data), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{path.relative_to(WEB)}: {path.stat().st_size / 1024:.0f} kB")


def site() -> dict:
    r = relief()
    return {
        "exported": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "strings": i18n.STRINGS,
        "crisis": crisis.L,
        "sim": simulator.L, "simShort": simulator._SHORT, "sourceNames": simulator.SOURCE_NAMES,
        "springsName": simulator.SPRINGS_NAME, "useGroups": simulator.USE_GROUPS, "fullPackage": simulator.FULL_PACKAGE,
        "story": {"copy": simulator_map._COPY, "visuals": simulator_map._PROJECT_VISUALS,
                  "metrics": simulator_map._PROJECT_METRICS, "monthsFull": simulator_map._MONTHS_FULL,
                  "tadla": simulator_map.TADLA_CENTER, "coast": simulator_map.COAST},
        "planner": {
            "monthDays": pc.MONTH_DAYS, "monthLabels": pc.MONTH_LABELS, "potableFactor": pc.POTABLE_MONTHLY_FACTOR,
            "weights": pc.WEIGHTS, "inflowNormal": pc.INFLOW_NORMAL_MM3, "refYears": pc.INFLOW_REF_YEARS,
            "urbanLpcd": pc.URBAN_LPCD, "ruralLpcd": pc.CONNECTED_RURAL_LPCD, "noTapLpcd": pc.UNCONNECTED_LPCD,
            "efficiency": pc.NETWORK_EFFICIENCY, "demands": pc.DEMANDS, "springs": pc.SPRINGS,
            "irrigation": pc.IRRIGATION, "exports": pc.EXPORTS, "desalIrrCap": pc.DESAL_IRRIGATION_CAP_MM3,
            "reservoirs": pc.RESERVOIRS, "aquifer": pc.AQUIFER, "leverGroups": pc.LEVER_GROUPS, "levers": pc.LEVERS,
            "presets": pc.PRESETS, "assumptions": pc.ASSUMPTIONS_MD, "nodeOf": rp.RES_TO_NODE,
            "rationed": rp.RATIONED, "severe": rp.SEVERE,
        },
        "ops": {
            "nodes": config.NODES, "reservoirIds": config.RESERVOIR_IDS, "upstreamOf": config.UPSTREAM_OF,
            "weights": config.PRIORITY_WEIGHTS, "demands": config.DEMANDS, "assume": config.OPERATING_ASSUMPTIONS,
            "defaults": config.DEFAULT_SCENARIO, "horizon": config.HORIZON_DAYS, "historyDays": config.HISTORY_DAYS,
            "shortName": operations.SHORT_NAME,
            "api": {"glofasUrl": config.GLOFAS_URL, "glofasDaily": config.GLOFAS_DAILY_VARS,
                    "glofasDays": config.GLOFAS_FORECAST_DAYS, "weatherUrl": config.WEATHER_URL,
                    "weatherDaily": config.WEATHER_DAILY_VARS, "weatherHourly": config.WEATHER_HOURLY_VARS,
                    "weatherDays": config.WEATHER_FORECAST_DAYS, "timezone": config.TIMEZONE},
        },
        "ref": [REF_START, REF_END],
        "provinces": PROVINCES, "geojson": fixed_provinces(),
        "rivers": r["rivers"], "lakeCenters": r["lake_centers"], "profile": r["profile"],
        "kb": json.loads(knowledge_base().model_dump_json()),
    }


def series(df: pl.DataFrame, key: str, cols: list[str]) -> dict:
    out = {}
    for (k,), g in df.sort("month").group_by(key, maintain_order=True):
        out[k] = {"month": [m.isoformat()[:7] for m in g["month"]], **{c: g[c].to_list() for c in cols}}
    return dict(sorted(out.items()))


async def raw_payloads() -> dict:
    async with httpx.AsyncClient(timeout=config.HTTP_TIMEOUT_S) as c:
        async def one(n):
            return await asyncio.gather(etl.fetch_json(c, config.GLOFAS_URL, etl.glofas_params(n)),
                                        etl.fetch_json(c, config.WEATHER_URL, etl.weather_params(n)))
        got = await asyncio.gather(*(one(n) for n in config.NODES))
    return {n.node_id: {"glofas": g, "weather": w} for n, (g, w) in zip(config.NODES, got)}


def golden(raw: dict, hydro: pl.DataFrame, climate: pl.DataFrame, discharge: pl.DataFrame) -> None:
    write(FIX / "raw.json", raw)
    write(FIX / "hydro.json", hydro.to_dicts())
    ops = []
    for kw in ({}, {"inflow_forecast": "p25", "inflow_shock_pct": -50.0, "initial_storage_pct": 25.0},
               {"inflow_forecast": "p75", "irrigation_cap_pct": 120.0, "safety_buffer_pct": 40.0},
               {"buffer_mode": "hard", "safety_buffer_pct": 40.0, "initial_storage_pct": 45.0},
               {"initial_storage_pct": 150.0, "inflow_shock_pct": 50.0, "irrigation_cap_pct": 50.0}):
        res = wo.optimize(hydro, wo.ScenarioParams(**kw))
        ops.append({"params": kw, "status": res.status, "objective": res.objective, "summary": res.summary,
                    "daily": res.daily.select("node_id", "day", "storage_mm3", "unmet_deficit_mm3").to_dicts()})
    write(FIX / "ops.json", ops)

    full = simulator.FULL_PACKAGE
    plans = [{}, full, *({k: v} for k, v in full.items()),
             {"rural_connection_pct": 100, "groundwater_cap_pct": 0}, {"desal_mm3": 160, "demand_saving_pct": 20}]
    out = []
    for name, p in pc.PRESETS.items():
        inp = rp.build_year_inputs(p["year"], discharge, climate)
        fills = tuple(float(int(round(v))) for v in p["fill"])
        solved = {}

        def run(values: dict) -> rp.PlannerResult:
            key = json.dumps(values, sort_keys=True)
            if key not in solved:
                solved[key] = rp.solve(rp.PlannerScenario(p["year"], fills, rp.SolutionLevers(**values)), inp)
            return solved[key]

        for plan in plans:
            base, sol = run({}), run(plan)
            singles = {k: run({k: v}) for k, v in plan.items()}
            payload = {}
            for lang in ("en", "fr"):
                simulator_map.lang = lambda lang=lang: lang
                pl_ = simulator_map.build_payload(base, sol, rp.SolutionLevers(**plan), inp, singles)
                payload[lang] = {k: pl_[k] for k in ("chapters", "levers", "worst", "rainMonthly")}
                if lang == "en":
                    payload["data"] = {k: pl_[k] for k in ("reservoirs", "flows")}
                    payload["provinces"] = [{k: v for k, v in q.items() if k != "geometry"} for q in pl_["provinces"]]
            out.append({"preset": name, "year": p["year"], "fills": fills, "levers": plan, "summary": sol.summary,
                        "province": sol.province.to_dicts(), "storage": sol.storage["fill_pct"].to_list(),
                        "payload": payload})
    write(FIX / "planner.json", out)
    years = hydro_year_table(climate, discharge)
    streak = drought_streak(years)
    write(FIX / "diagnostics.json", {"years": years.to_dicts(), "streak": streak,
                                     "amp": amplification(years, streak[1:]), "available": rp.available_years(discharge, climate)})


def main() -> None:
    climate, discharge = load_climate_monthly(), load_discharge_monthly()
    write(OUT / "site.json", site())
    write(OUT / "history.json", {
        "climate": series(climate, "province_id", ["precip_mm", "snow_cm", "tmean_c", "et0_mm"]),
        "discharge": series(discharge, "node_id", ["volume_mm3"]),
        "updated": warehouse.load_history_log()["finished_at"][0],
    })
    raw = asyncio.run(raw_payloads())
    frame = etl.build_fact_frame({k: (GloFASPayload.model_validate(v["glofas"]), WeatherPayload.model_validate(v["weather"]))
                                  for k, v in raw.items()})
    clean, report = validate_rows(frame.to_dicts())
    hydro = pl.DataFrame(clean, schema=etl.FACT_SCHEMA)
    write(OUT / "live.json", {"fetched": datetime.now(timezone.utc).isoformat(timespec="seconds"), "rows": clean,
                              "received": report.rows_received, "rejections": report.rejections, "warnings": report.warnings})
    if "--golden" in sys.argv:
        golden(raw, hydro, climate, discharge)


if __name__ == "__main__":
    main()
