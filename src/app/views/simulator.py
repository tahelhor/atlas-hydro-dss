"""Solutions simulator: replay a real drought year, pull solution levers, compare to business as usual."""

from __future__ import annotations

import re

import plotly.graph_objects as go
import polars as pl
import streamlit as st

from src.app.i18n import lang
from src.app.ui import (
    AQUA, BLUE, CRITICAL, GRID, HOURS_SCALE, MUTED, ORANGE, SERIOUS, SURFACE, TEXT,
    base_layout, callout, esc, facts, page_head, panel, rgba, rows, row, show,
)
from src.models.regional_planner import (
    PlannerResult, PlannerScenario, SolutionLevers, YearInputs, build_year_inputs, solve,
)
from src.app.views.simulator_map import render as render_basin_story
from src.region.planner_config import (
    DEMANDS, INFLOW_NORMAL_MM3, LEVER_GROUPS, LEVERS, MONTH_LABELS, PRESETS, RESERVOIRS,
)
from src.region.provinces import PROVINCES_BY_ID

L = {
    "title": ("Solutions simulator", "Simulateur de solutions"),
    "lead": ("Replay a drought year and see how your choices affect water for 2.5 million people, "
             "Tadla farms and downstream users over 12 months.",
             "Rejouez une sécheresse et mesurez sur 12 mois les effets de vos choix pour 2,5 millions "
             "d’habitants, les fermes du Tadla et les usagers en aval."),
    "scenario": ("Your scenario", "Votre scénario"),
    "year": ("Climate year ending in August", "Année climatique finissant en août"),
    "archive": ("Recorded rainfall, heat and river flows.", "Pluie, chaleur et débits observés dans les archives."),
    "fill": ("Dam levels on 1 September", "Niveaux des barrages au 1er septembre"),
    "outcomes": ("Annual results compared with business as usual", "Résultats annuels par rapport au statu quo"),
    "outcomes_base": ("The year without new solutions", "L'année sans nouvelles solutions"),
    "detail": ("Results in detail", "Résultats en détail"),
    "hours": ("Hours of water", "Heures de service"),
    "cuts": ("Breakdowns", "Pannes"),
    "destinations": ("Where the water goes", "Répartition de l’eau"),
    "dams": ("Dam levels", "Niveaux des barrages"),
    "cause": ("Cause to effect", "Des causes aux effets"),
    "same": ("No change", "Sans changement"),
    "levers": ("Your solutions", "Vos solutions"),
    "reset": ("Reset all solutions", "Réinitialiser les solutions"),
    "package": ("Try a full package", "Essayer un plan complet"),
    "bau": ("business as usual", "statu quo"),
    "with": ("with your solutions", "avec vos solutions"),
    "k_hours": ("Running water, avg hours/day", "Eau au robinet, h/jour en moyenne"),
    "k_severe": ("Residents with severe rationing", "Habitants en rationnement sévère"),
    "k_severe_sub": ("a month below 18 h/day", "un mois sous 18 h/jour"),
    "k_break": ("Breakdown days per year", "Jours de panne par an"),
    "k_break_sub": ("for {n:,.0f} k residents on a single pipe/plant", "pour {n:,.0f} k habitants sur une seule conduite/station"),
    "k_notap": ("Residents without a tap", "Habitants sans robinet"),
    "k_irr": ("Tadla irrigation served", "Irrigation du Tadla servie"),
    "k_aq": ("Aquifer over-pumping", "Surexploitation de la nappe"),
    "hours_chart": ("Hours of running water per day, by province (annual average)",
                    "Heures d'eau courante par jour, par province (moyenne annuelle)"),
    "break_chart": ("Breakdown cuts: days without water per year (residents on a single pipe/plant)",
                    "Coupures de panne : jours sans eau par an (habitants sur une seule conduite/station)"),
    "calendar": ("Month-by-month water service, hours/day ({w})", "Service mois par mois, h/jour ({w})"),
    "flows": ("Where the water comes from and where it goes ({w}, Mm³/yr)",
              "D'où vient l'eau et où elle va ({w}, Mm³/an)"),
    "storage": ("Dam storage (% of capacity). Solid lines show your plan and dotted lines show business as usual.",
                "Remplissage (% de capacité). Les traits pleins montrent votre plan et les pointillés le statu quo."),
    "storage_base": ("Dam storage (% of capacity), business as usual", "Remplissage (% de capacité), statu quo"),
    "year_facts": ("Rainfall {r:.0f} mm ({ra:+.0f}% vs normal). River inflow {q:,.0f} Mm³.",
                   "Pluie de {r:.0f} mm ({ra:+.0f} % par rapport à la normale). Apports de {q:,.0f} Mm³."),
    "how": ("How the model works & its assumptions", "Fonctionnement du modèle & hypothèses"),
    "no_change": ("Switch on solutions to compare with business as usual - or try the full package.",
                  "Activez des solutions pour comparer au statu quo - ou essayez le plan complet."),
    "story_title": ("From drought pressure to household impact", "Du stress hydrique à l'impact sur les ménages"),
    "story_pressure": ("The situation", "La situation"),
    "story_response": ("Your response", "Votre réponse"),
    "story_impact": ("What changes", "Ce qui change"),
    "story_rain": ("Rainfall vs normal", "Pluie vs normale"),
    "story_inflow": ("River inflow vs normal", "Apports vs normale"),
    "story_storage": ("Dams at year start", "Barrages au début de l'année"),
    "story_no_levers": ("No solutions switched on yet.", "Aucune solution activée pour l'instant."),
    "story_service": ("Average tap supply", "Eau au robinet en moyenne"),
    "story_hours_suffix": ("h/day", "h/jour"),
    "story_severe": ("Residents facing severe rationing", "Habitants en rationnement sévère"),
    "story_bau_label": ("Without solutions", "Sans solutions"),
    "map_title": ("The basin story in 3D", "L'histoire du bassin en 3D"),
    "map_intro": ("Play the seven chapters or choose one. The map follows your sliders. Drag to rotate or select a province for details.",
                  "Lancez les sept chapitres ou choisissez-en un. La carte suit vos réglages. Glissez pour tourner ou sélectionnez une province."),
    "unmet": ("Unmet", "Non couvert"),
}
SOURCE_NAMES = {
    "HANSALI": ("Ahmed El Hansali dam", "Barrage Ahmed El Hansali"),
    "BIN_EL_OUIDANE": ("Bin El Ouidane dam", "Barrage Bin El Ouidane"),
    "AL_MASSIRA": ("Al Massira dam", "Barrage Al Massira"),
    "AQUIFER_TADLA": ("Tadla aquifer (wells)", "Nappe du Tadla (puits)"),
    "REUSE": ("Treated wastewater", "Eaux usées traitées"),
    "RIVER_KHENIFRA": ("Oum Er-Rbia at Khénifra", "Oum Er-Rbia à Khénifra"),
    "LOCAL_HASSAN_I": ("Hassan Iᵉʳ dam (Azilal)", "Barrage Hassan Iᵉʳ (Azilal)"),
}
SPRINGS_NAME = ("Springs & local wells", "Sources & puits locaux")
USE_GROUPS = {
    "potable": ("Drinking water, region", "Eau potable, région"),
    "irrigation": ("Tadla irrigation", "Irrigation du Tadla"),
    "export_potable": ("Cities downstream (export)", "Villes de l'aval (transfert)"),
    "export_irrigation": ("Doukkala irrigation (export)", "Irrigation des Doukkala (transfert)"),
}
FULL_PACKAGE = dict(leak_reduction_pts=12, storage_autonomy_h=24, backup_source_pct=60,
                    rural_connection_pct=50, interconnection_mm3=12, demand_saving_pct=8,
                    drip_conversion_pct=60, reuse_mm3=16, groundwater_cap_pct=50, desal_mm3=150)


EMOJI = re.compile("[\U0001F000-\U0001FFFF\u2600-\u27BF\uFE0F]+ ?")  # icons used by other outputs


def _l(key: str, **fmt) -> str:
    en, fr = L[key]
    s = fr if lang() == "fr" else en
    return s.format(**fmt) if fmt else s


def _bi(pair: tuple[str, str]) -> str:
    return EMOJI.sub("", pair[1] if lang() == "fr" else pair[0])


@st.cache_data(show_spinner=False, max_entries=64)
def _inputs(year: int, data_key: float, _discharge: pl.DataFrame, _climate: pl.DataFrame) -> YearInputs:
    return build_year_inputs(year, _discharge, _climate)


@st.cache_data(show_spinner=False, max_entries=512)
def _solve(scn: PlannerScenario, data_key: float, _inp: YearInputs) -> PlannerResult:
    """One LP solve, cached per scenario. The business-as-usual baseline only depends on the
    year and dam levels, so it is solved once and reused while solution sliders move."""
    return solve(scn, _inp)


def _results_for(year: int, fills: tuple[float, float, float], levers: SolutionLevers, data_key: float,
                 inp: YearInputs) -> tuple[PlannerResult, PlannerResult, dict[str, PlannerResult]]:
    base = _solve(PlannerScenario(year, fills, SolutionLevers()), data_key, inp)
    sol = base if levers.is_baseline else _solve(PlannerScenario(year, fills, levers), data_key, inp)
    # each active solution on its own (cached): its isolated effect for the 3D story cards
    singles = {}
    for key, spec in LEVERS.items():
        value = getattr(levers, key)
        if value != spec["default"]:
            singles[key] = _solve(PlannerScenario(year, fills, SolutionLevers(**{key: value})), data_key, inp)
    return base, sol, singles


def _apply_preset(name: str) -> None:
    p = PRESETS[name]
    st.session_state["sim_year"] = p["year"]
    for r, v in zip(RESERVOIRS, p["fill"]):
        st.session_state[f"sim_fill_{r.res_id}"] = int(round(v))
    st.session_state["sim_note"] = name


def _set_levers(values: dict) -> None:
    for k, spec in LEVERS.items():
        st.session_state[f"lv_{k}"] = values.get(k, spec["default"])


def render(discharge: pl.DataFrame, climate: pl.DataFrame, years_available: list[int],
           data_key: float) -> None:
    page_head(_l("title"), _l("lead"))
    left, right = st.columns([32, 68], gap="small")
    with left, panel("sim_scenario", _l("scenario"), stretch=True):
        if "sim_year" not in st.session_state:
            _apply_preset("today_drought")
        preset = st.session_state.get("sim_note")
        for i, (name, spec) in enumerate(PRESETS.items()):
            if i % 2 == 0:
                buttons = st.columns(2)
            buttons[i % 2].button(
                _bi(spec["label"]), key=f"preset_{name}", on_click=_apply_preset, args=(name,),
                width="stretch", disabled=spec["year"] not in years_available,
                type="primary" if preset == name else "secondary",
            )
        year = int(st.select_slider(_l("year"), options=years_available, key="sim_year",
                                    help=_l("archive"), on_change=_custom))
        with st.expander(_l("fill"), key="sim_dams"):
            fills = tuple(float(st.slider(r.name, 1, 100, step=1, format="%d%%",
                                          key=f"sim_fill_{r.res_id}", on_change=_custom))
                          for r in RESERVOIRS)
        st.caption(", ".join(f"{r.name} {v:.0f}%" for r, v in zip(RESERVOIRS, fills)))
        if preset in PRESETS:
            st.caption(_bi(PRESETS[preset]["note"]))
        inp = _inputs(year, data_key, discharge, climate)
        levers = _controls()
        base, sol, singles = _results_for(year, fills, levers, data_key, inp)
    with right:
        weather = _l("year_facts", r=inp.annual_rain_mm, ra=sol.summary["rain_anomaly_pct"],
                     q=sol.summary["inflow_total"])
        with panel("sim_outcomes", _l("outcomes_base" if levers.is_baseline else "outcomes"), weather):
            _outcomes(base, sol, levers.is_baseline)
        _heading(_l("map_title"))
        st.markdown(f'<p class="panel-note">{_l("map_intro")}</p>', unsafe_allow_html=True)
        render_basin_story(base, sol, levers, inp, singles)
    _details(base, sol, levers)
    with st.expander(_l("how"), key="sim_assumptions"):
        from src.region.planner_config import ASSUMPTIONS_MD
        st.markdown(_bi(ASSUMPTIONS_MD))


def _custom() -> None:
    st.session_state["sim_note"] = None


def _heading(title: str) -> None:
    st.markdown(f'<p class="panel-title">{esc(title)}</p>', unsafe_allow_html=True)


_SHORT = {
    "leak_reduction_pts": ("Fix leaks", "Réparer les fuites"),
    "storage_autonomy_h": ("Town storage", "Réserves urbaines"),
    "backup_source_pct": ("Backup water supply", "Source de secours"),
    "rural_connection_pct": ("Connect rural homes", "Raccorder les foyers ruraux"),
    "interconnection_mm3": ("Pipes from dams", "Conduites depuis les barrages"),
    "demand_saving_pct": ("Household savings", "Économies des ménages"),
    "drip_conversion_pct": ("Switch to drip irrigation", "Passer au goutte-à-goutte"),
    "reuse_mm3": ("Treated wastewater for farms", "Eaux usées traitées pour les fermes"),
    "groundwater_cap_pct": ("Allowed over-pumping", "Surpompage autorisé"),
    "desal_mm3": ("Casablanca desalination", "Dessalement à Casablanca"),
}


def _controls() -> SolutionLevers:
    _heading(_l("levers"))
    b1, b2 = st.columns(2)
    b1.button(_l("package"), on_click=_set_levers, args=(FULL_PACKAGE,), width="stretch")
    b2.button(_l("reset"), on_click=_set_levers, args=({},), width="stretch")
    values = {}
    for group, title in LEVER_GROUPS.items():
        specs = {k: v for k, v in LEVERS.items() if v["group"] == group}
        for name, spec in specs.items():
            st.session_state.setdefault(f"lv_{name}", spec["default"])
        count = sum(st.session_state[f"lv_{k}"] != v["default"] for k, v in specs.items())
        # Keep counts outside the label so the expander retains its identity.
        st.markdown(f'<div class="sim-count">{count} / {len(specs)}</div>', unsafe_allow_html=True)
        with st.expander(_bi(title), expanded=group == "potable", key=f"sim_group_{group}"):
            for name, spec in specs.items():
                values[name] = float(st.slider(
                    _bi(_SHORT[name]), spec["min"], spec["max"], format=spec["fmt"],
                    step=spec["step"], key=f"lv_{name}",
                    help=f'{_bi(spec["title"])}. {_bi(spec["help"])}',
                ))
    return SolutionLevers(**values)


def _delta(a: float, b: float, fmt: str, better_if_higher: bool = True, suffix: str = "") -> str:
    d = b - a
    if float(format(abs(d), fmt).replace(",", "")) == 0:  # too small to show
        return f'<span class="note">{_l("same")}</span>'
    good = (d > 0) == better_if_higher
    cls = "delta-good" if good else "delta-bad"
    arrow = "▲" if d > 0 else "▼"
    return f'<span class="{cls}">{arrow} {format(abs(d), fmt)}{suffix}</span>'


def _outcomes(base: PlannerResult, sol: PlannerResult, is_baseline: bool) -> None:
    b, s = base.summary, sol.summary

    def change(*args) -> str:  # nothing to compare until a solution is switched on
        return "" if is_baseline else _delta(*args)

    day = " j" if lang() == "fr" else " d"
    facts([
        (_l("k_hours"), f"{s['avg_hours_per_day']:.1f} h",
        change(b["avg_hours_per_day"], s["avg_hours_per_day"], ".1f", True, " h")),
        (_l("k_severe"), f"{s['people_severe'] / 1e3:,.0f} k",
        _l("k_severe_sub") + "<br>" + change(b["people_severe"] / 1e3, s["people_severe"] / 1e3, ",.0f", False, " k")),
        (_l("k_break"), f"{s['breakdown_days_exposed']:.1f}{day}",
        _l("k_break_sub", n=s["people_exposed"] / 1e3) + "<br>"
        + change(b["breakdown_days_exposed"], s["breakdown_days_exposed"], ".1f", False, day)),
        (_l("k_notap"), f"{s['people_no_tap'] / 1e3:,.0f} k",
        change(b["people_no_tap"] / 1e3, s["people_no_tap"] / 1e3, ",.0f", False, " k")),
        (_l("k_irr"), f"{s['irrigation_pct']:.0f}%",
        change(b["irrigation_pct"], s["irrigation_pct"], ".0f", True, " pts")),
        (_l("k_aq"), f"{s['aquifer_overdraft']:,.0f} Mm³",
        change(b["aquifer_overdraft"], s["aquifer_overdraft"], ",.0f", False, " Mm³"))
    ], per_row=3)


def _details(base: PlannerResult, sol: PlannerResult, levers: SolutionLevers) -> None:
    with panel("sim_details", _l("detail")):
        callout(_l("no_change") if levers.is_baseline else _narrative(base, sol))
        view = st.segmented_control(
            _l("detail"), ["hours", "cuts", "destinations", "dams", "cause"],
            default="hours", format_func=_l, label_visibility="collapsed", key="sim_detail",
        )
        scenario = _l("bau" if levers.is_baseline else "with")
        if view == "hours":
            annual, monthly = st.columns(2)
            with annual:
                _heading(_l("hours_chart"))
                _hours_dumbbell(base, sol)
            with monthly:
                _heading(_l("calendar", w=scenario))
                _calendar(sol)
        elif view == "cuts":
            _heading(_l("break_chart"))
            _breakdowns(base, sol)
        elif view == "destinations":
            _heading(_l("flows", w=scenario))
            _sankey(sol)
        elif view == "dams":
            _heading(_l("storage_base" if levers.is_baseline else "storage"))
            _storage(base, sol)
        else:
            _story(base, sol, levers)


def _story(base: PlannerResult, sol: PlannerResult, levers: SolutionLevers) -> None:
    _heading(_l("story_title"))
    pressure, response, impact = st.columns(3)
    s = sol.summary
    with pressure:
        _heading(_l("story_pressure"))
        facts([
            (_l("story_rain"), f"{100 + s['rain_anomaly_pct']:.0f}%", ""),
            (_l("story_inflow"), f"{100 * s['inflow_total'] / INFLOW_NORMAL_MM3:.0f}%", ""),
            (_l("story_storage"), f"{100 * s['start_storage'] / sum(r.capacity_mm3 for r in RESERVOIRS):.0f}%", ""),
        ], stack=True)
    with response:
        _heading(_l("story_response"))
        active = [row(_bi(spec["title"]), esc(_bi(spec["help"])), spec["fmt"] % getattr(levers, name))
                  for name, spec in LEVERS.items() if getattr(levers, name) != spec["default"]]
        if active:
            rows(active)
        else:
            st.caption(_l("story_no_levers"))
    with impact:
        _heading(_l("story_impact"))
        if levers.is_baseline:
            st.caption(_l("same"))
        else:
            # The current values and deltas are already in the strip above the map.
            b = base.summary
            st.caption(_l("story_bau_label"))
            facts([
                (_l("story_service"), f"{b['avg_hours_per_day']:.1f} {_l('story_hours_suffix')}", ""),
                (_l("story_severe"), f"{b['people_severe'] / 1000:,.0f} k", ""),
            ], stack=True)


def _narrative(base: PlannerResult, sol: PlannerResult) -> str:
    bp = {r["demand_id"]: r for r in base.province.iter_rows(named=True)}
    gains = sorted(((r["hours_per_day"] - bp[r["demand_id"]]["hours_per_day"], r)
                    for r in sol.province.iter_rows(named=True)), key=lambda x: -x[0])
    top = [r for gain, r in gains if gain > 0.05][:2]
    delta = sol.summary["avg_hours_per_day"] - base.summary["avg_hours_per_day"]
    direction = (("longer", "plus longtemps") if delta >= 0.05 else
                 ("for less time", "moins longtemps") if delta <= -0.05 else
                 ("for about the same time", "à peu près aussi longtemps"))
    text = _bi((f"With your solutions, taps run {_bi(direction)} on average.",
                f"Avec vos solutions, l’eau coule {_bi(direction)} en moyenne."))
    if top:
        places = _bi((" and ", " et ")).join(
            f"<b>{name}</b> ({bp[r['demand_id']]['hours_per_day']:.1f} → {r['hours_per_day']:.1f} h)"
            for name, r in zip(_province_names(top), top))
        text += _bi((f" The biggest gains are in {places}.", f" Les gains les plus forts concernent {places}."))
    return text


def _province_names(rows) -> list[str]:
    return [PROVINCES_BY_ID[r["province_id"]].name_fr for r in rows]


def _hours_dumbbell(base: PlannerResult, sol: PlannerResult) -> None:
    bp = {r["demand_id"]: r for r in base.province.iter_rows(named=True)}
    rows = sorted(sol.province.iter_rows(named=True), key=lambda r: -bp[r["demand_id"]]["hours_per_day"])
    names = _province_names(rows)
    fig = go.Figure()
    compare = sol is not base
    if compare:
        x, y = [], []
        for name, r in zip(names, rows):
            x.extend([bp[r["demand_id"]]["hours_per_day"], r["hours_per_day"], None])
            y.extend([name, name, None])
        fig.add_trace(go.Scatter(x=x, y=y, mode="lines", line=dict(color=GRID, width=6),
                                 hoverinfo="skip", showlegend=False))
    for after in range(1 + compare):
        series = rows if after else [bp[r["demand_id"]] for r in rows]
        fig.add_trace(go.Scatter(
            x=[r["hours_per_day"] for r in series], y=names, name=_l("with" if after else "bau"),
            mode="markers+text" if after or not compare else "markers",
            marker=dict(size=13, color=AQUA if after else SERIOUS, symbol="diamond" if after else "circle",
                        line=dict(color=SURFACE, width=2)),
            text=[f"{r['hours_per_day']:.1f} h" for r in series], textposition="middle right",
            textfont=dict(color=TEXT, size=11), cliponaxis=False,
            customdata=[[r["worst_month_hours"], r["months_rationed"], r["population"]] for r in series],
            hovertemplate="%{y}: %{x:.1f} h<br>min %{customdata[0]:.1f} h, %{customdata[1]} "
                          + _bi(("months", "mois")) + "<br>%{customdata[2]:,}<extra></extra>"))
    lo = min(r["hours_per_day"] for r in [*bp.values(), *rows])
    base_layout(fig, 330, showlegend=True, margin=dict(t=56, r=54, b=12, l=4),
                xaxis=dict(range=[max(0, lo - 2), 24.5], ticksuffix=" h", gridcolor=GRID, nticks=5))
    fig.update_layout(margin_b=34)  # the hour labels sit under the plot
    show(fig)


def _breakdowns(base: PlannerResult, sol: PlannerResult) -> None:
    fig = go.Figure()
    series = [(base, "bau", SERIOUS)]
    if sol is not base:
        series.append((sol, "with", AQUA))
    for result, label, color in series:
        data = list(result.province.iter_rows(named=True))
        fig.add_trace(go.Bar(
            x=_province_names(data), y=[r["breakdown_days_exposed"] for r in data], name=_l(label),
            marker=dict(color=color, cornerradius=3), texttemplate="%{y:.1f}" if result is sol else None,
            textposition="outside", cliponaxis=False,
            hovertemplate="%{x}: %{y:.1f}" + _bi((" d", " j")) + "<extra></extra>"))
    base_layout(fig, 330, showlegend=True, barmode="group", bargap=0.35, bargroupgap=0.08)
    show(fig)


def _calendar(sol: PlannerResult) -> None:
    pot = sol.monthly.filter(pl.col("kind") == "potable")
    order = [d.demand_id for d in DEMANDS]
    names = {d.demand_id: PROVINCES_BY_ID[d.province_id].name_fr for d in DEMANDS}
    z = [[24 * v for v in pot.filter(pl.col("demand_id") == d).sort("m")["service_ratio"].to_list()] for d in order]
    fig = go.Figure(go.Heatmap(
        x=[_bi(m) for m in MONTH_LABELS], y=[names[d] for d in order], z=z, zmin=12, zmax=24, xgap=2, ygap=2,
        # same diverging encoding as the 3D story: red (few hours) -> grey (20.5 h) -> blue (24 h)
        colorscale=HOURS_SCALE,
        showscale=False,
        hovertemplate="%{y}, %{x}: %{z:.1f} h<extra></extra>",
        text=[[f"{v:.0f}" for v in row] for row in z], texttemplate="%{text}", textfont=dict(size=10),
    ))
    base_layout(fig, 330, xaxis=dict(tickangle=-60, automargin=True, dtick=1))
    show(fig)


def _sankey(res: PlannerResult) -> None:
    m = res.monthly
    src_cols = [c for c in m.columns if c.startswith("from_")]
    flows: dict[tuple[str, str], float] = {}
    for (kind,), group in m.group_by("kind"):
        use = _bi(USE_GROUPS[kind])
        for c in src_cols:
            val = float(group[c].sum())
            if val < 0.5:
                continue
            sid = c[5:]
            name = _bi(SOURCE_NAMES[sid]) if sid in SOURCE_NAMES else _bi(SPRINGS_NAME)
            flows[(name, use)] = flows.get((name, use), 0) + val
        short = float(group["shortfall_mm3"].sum())
        if short > 0.5:
            flows[(_l("unmet"), use)] = short
    sources = list(dict.fromkeys(a for a, _ in flows))
    uses = list(dict.fromkeys(b for _, b in flows))
    nodes = sources + uses

    def color(n: str) -> str:
        if n == _l("unmet"):
            return CRITICAL
        if n in uses:
            return MUTED
        low = n.lower()
        if "aquifer" in low or "nappe" in low:
            return AQUA
        if "dam" in low or "barrage" in low:
            return BLUE
        return ORANGE

    fig = go.Figure(go.Sankey(
        arrangement="snap",
        node=dict(label=nodes, pad=16, thickness=16, line=dict(color=SURFACE, width=1),
                  color=[color(n) for n in nodes],
                  hovertemplate="%{label}: %{value:,.0f} Mm³<extra></extra>"),
        link=dict(source=[nodes.index(a) for a, _ in flows], target=[nodes.index(b) for _, b in flows],
                  value=list(flows.values()),
                  color=[rgba(CRITICAL, 0.35) if a == _l("unmet") else rgba(MUTED, 0.2) for a, _ in flows],
                  hovertemplate="%{source.label} → %{target.label}: %{value:,.0f} Mm³<extra></extra>"),
        textfont=dict(color=TEXT, size=12),
    ))
    base_layout(fig, 420)
    show(fig)


def _storage(base: PlannerResult, sol: PlannerResult) -> None:
    fig = go.Figure()
    colors = {"HANSALI": BLUE, "BIN_EL_OUIDANE": ORANGE, "AL_MASSIRA": AQUA}
    labels = [_bi(m) for m in MONTH_LABELS]
    for r in RESERVOIRS:
        ss = sol.storage.filter(pl.col("res_id") == r.res_id).sort("m")
        if sol is not base:
            sb = base.storage.filter(pl.col("res_id") == r.res_id).sort("m")
            fig.add_trace(go.Scatter(x=labels, y=sb["fill_pct"].to_list(), mode="lines", showlegend=False,
                                     line=dict(color=colors[r.res_id], width=1.5, dash="dot"),
                                     hovertemplate=f"{r.name} ({_l('bau')}): %{{y:.0f}}%<extra></extra>"))
        fig.add_trace(go.Scatter(x=labels, y=ss["fill_pct"].to_list(), mode="lines+markers", name=r.name,
                                 line=dict(color=colors[r.res_id], width=2.5), marker=dict(size=7),
                                 hovertemplate=f"{r.name}: %{{y:.0f}}%<extra></extra>"))
    base_layout(fig, 320, hovermode="x unified")
    fig.update_yaxes(ticksuffix="%", rangemode="tozero")
    show(fig)
