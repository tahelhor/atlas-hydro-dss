"""Atlas Hydro-Climate DSS - bilingual executive dashboard (Streamlit).

Run:  uv run streamlit run src/app/dashboard.py

The page opens on the river's long profile with live dam levels, then five tabs: water crisis
(problems, causes, solutions), solutions simulator (12-month LP, 3D story), 30-day operations
(reservoir LP), river forecast, data and sources.
"""

from __future__ import annotations

import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import polars as pl  # noqa: E402
import streamlit as st  # noqa: E402

from src import bootstrap, warehouse  # noqa: E402
from src.app import i18n  # noqa: E402
from src.app.i18n import t  # noqa: E402
from src.app.river_profile import profile_svg  # noqa: E402
from src.app.ui import GOOD, WARNING, inject_css, kpi  # noqa: E402
from src.app.views import crisis, hydrology, operations, qa, simulator  # noqa: E402
from src.config import DB_PATH, RESERVOIR_IDS, RESERVOIRS  # noqa: E402
from src.models.regional_planner import available_years  # noqa: E402
from src.models.water_optimizer import OptimizationResult, ScenarioParams, optimize  # noqa: E402
from src.region.diagnostics import (  # noqa: E402
    hydro_year_table, load_climate_monthly, load_discharge_monthly,
)
from src.region.relief import LAKE_NODES  # noqa: E402
from src.region.knowledge import KnowledgeBase, knowledge_base  # noqa: E402

st.set_page_config(page_title="Atlas Hydro-DSS · Béni Mellal–Khénifra", page_icon=":material/water_drop:", layout="wide")
inject_css()


# =========================================================================== data
@st.cache_data(ttl=600, show_spinner=False)
def load_data(db_mtime: float) -> dict:
    tables = warehouse.existing_tables()
    out = {
        "hydro": warehouse.load_hydro(),
        "runs": warehouse.load_run_log(),
        "counts": warehouse.table_row_counts(),
        "completeness": warehouse.completeness_by_node(),
        "rejections": warehouse.load_rejections(),
        "history_log": warehouse.load_history_log(),
        "climate": None, "discharge": None,
    }
    if {"fact_climate_monthly", "fact_discharge_monthly"} <= tables:
        out["climate"] = load_climate_monthly()
        out["discharge"] = load_discharge_monthly()
    return out


@st.cache_data(show_spinner=False, max_entries=256)
def run_ops(_hydro: pl.DataFrame, data_key: float, params: ScenarioParams) -> OptimizationResult:
    return optimize(_hydro, params)


@st.fragment
def simulator_fragment(discharge: pl.DataFrame, climate: pl.DataFrame, years: list[int],
                       data_key: float) -> None:
    """The solutions simulator reruns on its own: moving a solution slider no longer rebuilds
    the other four tabs (≈15 charts), only the simulator and its 3D story."""
    simulator.render(discharge, climate, years, data_key)


@st.cache_resource(show_spinner=False)
def load_kb() -> tuple[KnowledgeBase | None, str | None]:
    try:
        return knowledge_base(), None
    except Exception as exc:  # surfaced in the QA tab, never crashes the app
        return None, f"{type(exc).__name__}: {exc}"[:300]


# =========================================================================== masthead
masthead = st.container()
with masthead:
    title_col, lang_col = st.columns([5, 1])
    with lang_col:
        st.segmented_control("Language / Langue", list(i18n.LANGS), default="en", key="lang",
                             format_func=i18n.LANGS.get, label_visibility="collapsed")
    if st.session_state.get("lang") is None:  # segmented control can be cleared
        st.session_state["lang"] = "en"
    headline = st.container()


@st.cache_resource(ttl=3600, show_spinner=False)
def provision_data(_hour: str) -> list[str]:
    """Build or refresh the warehouse at most once per hour per server process (hosted runs ship
    without the database). Concurrent sessions wait on the same call instead of racing."""
    return bootstrap.ensure_warehouse()


_status = bootstrap.warehouse_status()
_first_start = _status["live_age_h"] is None or _status["history_age_days"] is None
try:
    with st.spinner(t("boot_first") if _first_start else t("boot_refresh"), show_time=True):
        provision_data(datetime.now(timezone.utc).strftime("%Y-%m-%dT%H"))
except Exception as exc:  # no usable data and the APIs are unreachable
    st.error(t("boot_failed") + f"\n\n`{type(exc).__name__}: {str(exc)[:200]}`\n\n"
             "`uv run python -m src.ingestion.fetch_hydro_climate`\n\n"
             "`uv run python -m src.ingestion.fetch_climate_history`")
    st.stop()

data_key = DB_PATH.stat().st_mtime
data = load_data(data_key)
hydro: pl.DataFrame = data["hydro"]
kb, kb_error = load_kb()

tab_crisis, tab_sim, tab_ops, tab_hydro, tab_qa = st.tabs(
    [t("tab_crisis"), t("tab_sim"), t("tab_ops"), t("tab_hydro"), t("tab_qa")])

# The 30-day sliders sit in their own tab but also drive the header, so they are read first.
with tab_ops:
    params = operations.controls()
result = run_ops(hydro, data_key, params)

# =========================================================================== header: river profile + live figures
fc_dates = hydro.filter(pl.col("is_forecast"))["date"]
title_col.markdown(
    f'<p class="mast-name">{t("app_name")}</p><h1 class="mast-title">{t("app_title")}</h1>'
    f'<p class="mast-sub">{t("app_sub", date=f"{fc_dates.min():%d/%m/%Y}")}</p>', unsafe_allow_html=True)

if not result.is_optimal:
    headline.error(t("infeasible", s=result.solver_status))
    st.stop()

s = result.summary
total_cap = sum(n.capacity_mm3 for n in RESERVOIRS)
mean_et0 = hydro.filter(pl.col("is_forecast") & pl.col("node_id").is_in(RESERVOIR_IDS))["et0_fao_mm"].mean()
levels = {}
for lake, node_id in LAKE_NODES.items():
    d = result.daily.filter(pl.col("node_id") == node_id).sort("day")
    levels[lake] = (100 * d["storage_start_mm3"][0] / d["capacity_mm3"][0], d["storage_pct"][-1])
labels = {lake: operations.SHORT_NAME[node_id] for lake, node_id in LAKE_NODES.items()}
headline.markdown(
    '<div class="profile">' + "".join(
        f'<div class="{cls}">{profile_svg(levels, labels, i18n.lang(), compact=cls == "narrow")}</div>'
        for cls in ("wide", "narrow")) + "</div>", unsafe_allow_html=True)

k = headline.container(key="headline_facts").columns(5)
kpi(k[0], t("kpi_storage"), f"{s['initial_storage']:,.0f} Mm³",
    t("kpi_storage_sub", pct=100 * s["initial_storage"] / total_cap, cap=total_cap))
delta = s["final_storage"] - s["initial_storage"]
kpi(k[1], t("kpi_day30"), f"{s['final_storage']:,.0f} Mm³",
    f"{'▲' if delta >= 0 else '▼'} {abs(delta):,.1f} Mm³, {100 * s['final_storage'] / total_cap:.1f}%")
kpi(k[2], t("kpi_inflow"), f"{s['local_inflow']:,.1f} Mm³",
    t("kpi_inflow_sub", fc=params.inflow_forecast, shock=params.inflow_shock_pct))
kpi(k[3], t("kpi_et0"), f"{mean_et0:.2f} mm/{'j' if i18n.lang() == 'fr' else 'day'}",
    t("kpi_et0_sub", evap=s["evaporation"]))
color = GOOD if result.status == "Optimal" else WARNING
kpi(k[4], t("kpi_status"), f'<span style="color:{color}">{t("status_" + result.status)}</span>',
    t("kpi_status_sub", unmet=s["unmet"], share=s["unmet_share_pct"]))

has_history = data["climate"] is not None and data["discharge"] is not None
history_msg = ("Run `uv run python -m src.ingestion.fetch_climate_history` to load the 1991-today "
               "climate & river archive.")

with tab_crisis:
    if kb is None:
        st.error(f"Knowledge base invalid: {kb_error}")
    elif not has_history:
        st.info(history_msg)
    else:
        crisis.render(kb, hydro_year_table(data["climate"], data["discharge"]))

with tab_sim:
    if not has_history:
        st.info(history_msg)
    else:
        years = available_years(data["discharge"], data["climate"])
        simulator_fragment(data["discharge"], data["climate"], years, data_key)

with tab_ops:
    operations.render(result, params, hydro)

with tab_hydro:
    hydrology.render(hydro)

with tab_qa:
    qa.render(data, kb, kb_error)
