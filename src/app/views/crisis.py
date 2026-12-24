"""Water-crisis tab: what citizens face → why (data + sourced causes) → what can be done."""

from __future__ import annotations

import html

import plotly.graph_objects as go
import polars as pl
import streamlit as st

from src.app.i18n import lang, pick
from src.app.region_map import map_layout, province_layer, provinces, river_layers
from src.app.ui import (
    BLUE, CRITICAL, DIVERGING_BLUE, DIVERGING_MID, DIVERGING_RED, GRID, MUTED, ORANGE,
    SEQ_STRESS, SNOW, SURFACE, TEXT, TEXT_2, base_layout, callout, esc, facts, panel,
    rgba, row, rows, section, severity, show,
)
from src.region.diagnostics import REF_END, REF_START, amplification, drought_streak
from src.region.knowledge import KnowledgeBase
from src.region.provinces import PROVINCES_BY_ID

L = {  # tab-local bilingual copy
    "kicker1": ("What citizens face", "Ce que vivent les citoyens"),
    "title1": ("Five provinces, one shrinking resource", "Cinq provinces, une ressource qui s'épuise"),
    "lead1": ("The Oum Er-Rbia, Morocco’s second longest river, rises in Béni Mellal–Khénifra. "
              "Yet towns and farms here ran short of water during the 2019–2025 drought.",
              "L’Oum Er-Rbia, deuxième fleuve du Maroc par sa longueur, prend sa source à Béni Mellal–Khénifra. "
              "Pourtant, villes et fermes y ont manqué d’eau pendant la sécheresse de 2019 à 2025."),
    "map": ("Water stress by province", "Stress hydrique par province"),
    "legend": ("Stress score 1 to 5", "Score de stress de 1 à 5"),
    "method": ("Scores summarise the cited evidence and are not an official index.",
               "Les scores résument les sources citées et ne constituent pas un indice officiel."),
    "score": ("{n} of 5", "{n} sur 5"),
    "urban": ("{n:.0f}% urban", "{n:.0f} % en ville"),
    "region": ("Region", "Région"),
    "more": ("Show {n} more", "Afficher {n} autres cas"),
    "more_quotes": ("More voices ({n})", "Autres témoignages ({n})"),
    "lead2": ("Compare each hydrological year with the {a}–{b} average.",
              "Comparez chaque année hydrologique à la moyenne de {a} à {b}."),
    "daily": ("Daily life", "Vie quotidienne"),
    "agri": ("Agriculture and livelihoods", "Agriculture et revenus"),
    "env": ("Environment and economy", "Environnement et économie"),
    "stories": ("Voices from the region", "Témoignages de la région"),
    "kicker2": ("Why it happens", "Pourquoi"),
    "title2": ("A drought amplified by heat, over-pumping and fragile networks",
               "Une sécheresse amplifiée par la chaleur, le surpompage et des réseaux fragiles"),
    "kicker3": ("What can be done", "Que faire"),
    "title3": ("Some measures take months, others take years",
               "Certaines mesures prennent quelques mois, d’autres plusieurs années"),
    "lead3": ("Compare gains in water supply or reliability with the time needed to deliver them.",
              "Comparez les gains en volume ou en fiabilité avec les délais de mise en œuvre."),
    "matrix_title": ("Which solutions secure the most water, and how fast",
                     "Quelles solutions sécurisent le plus d'eau, et en combien de temps"),
    "matrix_note": ("Hover for potential gains or open the catalogue below. Try measures marked “simulator” in the simulator tab.",
                    "Survolez une mesure ou ouvrez le catalogue pour voir les gains possibles. "
                    "Testez les mesures marquées « simulateur » dans l’onglet du simulateur."),
    "sev": ({1: "Moderate", 2: "Severe", 3: "Critical"}, {1: "Modéré", 2: "Sévère", 3: "Critique"}),
    "pop": ("Population (2024 census)", "Population (RGPH 2024)"),
    "drought": ("Consecutive drought years", "Années de sécheresse consécutives"),
    "drought_sub": ("{a}–{b}: river inflow < −20% every year", "{a}–{b} : apports < −20 % chaque année"),
    "amp": ("Rain deficit → river deficit", "Déficit de pluie → déficit d'écoulement"),
    "amp_sub": ("{a}–{b} mean vs {r1}–{r2}: drought amplified ×{x:.1f}",
                "moyenne {a}–{b} vs {r1}–{r2} : sécheresse amplifiée ×{x:.1f}"),
    "warm": ("Warming", "Réchauffement"),
    "warm_sub": ("{a}–{b} vs {r1}–{r2}, ET0 {e:+.0f}%, snow {s:+.0f}%",
                 "{a}–{b} vs {r1}–{r2}, ET0 {e:+.0f} %, neige {s:+.0f} %"),
    "rain_vs_flow": ("Rainfall vs. river inflow to Al Massira - anomaly by hydrological year (%)",
                     "Pluie vs apports au barrage Al Massira - anomalie par année hydrologique (%)"),
    "rain": ("Rainfall (5-province mean, ERA5)", "Pluie (moyenne 5 provinces, ERA5)"),
    "flow": ("River inflow (GloFAS v4)", "Apports du fleuve (GloFAS v4)"),
    "stripes": ("Warming stripes - mean temperature anomaly (°C) vs {r1}–{r2}",
                "Bandes de réchauffement - anomalie de température (°C) vs {r1}–{r2}"),
    "snow_t": ("Atlas snowfall (cm/yr, 5 capitals)", "Neige sur l'Atlas (cm/an, 5 chefs-lieux)"),
    "evidence": ("What the data shows", "Ce que montrent les données"),
    "groups": {"climate": ("Climate", "Climat"), "overuse": ("Over-use", "Surexploitation"),
               "infrastructure": ("Infrastructure", "Infrastructures"),
               "governance": ("Allocation and governance", "Répartition et gouvernance")},
    "horizon": {"short": ("Quick win (< 1 yr)", "Rapide (< 1 an)"),
                "medium": ("1–3 years", "1–3 ans"), "long": ("Structural (3+ yrs)", "Structurel (3 ans +)")},
    "impact_axis": ("Water secured", "Eau sécurisée"),
    "time_axis": ("Time to deliver", "Délai de mise en œuvre"),
    "impact": {1: ("Low", "Faible"), 2: ("Medium", "Moyen"), 3: ("High", "Élevé")},
    "cost": {"low": ("Low cost", "Coût faible"), "medium": ("Medium cost", "Coût moyen"),
             "high": ("High cost", "Coût élevé")},
    "potential": ("Potential", "Potentiel"),
    "barriers": ("Barriers", "Freins"),
    "simulate": ("testable in simulator", "testable dans le simulateur"),
    "details": ("What each solution involves, its potential and its barriers",
                "Ce que chaque solution implique, son potentiel et ses freins"),
    "in_sim": ("simulator", "simulateur"),
    "sources": ("Sources ({n}), compiled {d}", "Sources ({n}), compilées le {d}"),
    "stress": ("Stress score", "Score de stress"),
    "supply": ("Where the water comes from", "D'où vient l'eau"),
    "issue": ("Main issue", "Problème principal"),
    "pick_prov": ("Province profile", "Profil de province"),
    "affected_towns": ("Towns with documented cuts", "Villes avec coupures documentées"),
}


def _l(key: str, **fmt) -> str:
    en, fr = L[key]
    s = fr if lang() == "fr" else en
    return s.format(**fmt) if fmt else s


def _sources_foot(kb: KnowledgeBase, ids: list[str]) -> str:
    parts = []
    for sid in ids:
        s = kb.source(sid)
        parts.append(f'<a href="{html.escape(str(s.url))}" target="_blank" rel="noopener" '
                     f'title="{html.escape(s.title)}">[{sid.lstrip("S")}]</a>')
    return " ".join(parts)


def render(kb: KnowledgeBase, years: pl.DataFrame) -> None:
    streak = drought_streak(years)
    amp = amplification(years, (streak[1], streak[2])) if streak[0] else amplification(years, (2020, 2025))
    x = amp["inflow_anom_pct"] / amp["precip_anom_pct"] if amp["precip_anom_pct"] else float("nan")
    pop_total = sum(p.population_2024 for p in kb.provinces)

    period = dict(a=streak[1], b=streak[2], r1=REF_START, r2=REF_END)
    with panel("crisis_facts"):
        facts([
            (_l("pop"), f"{pop_total / 1e6:.2f} M",
             ", ".join(PROVINCES_BY_ID[p.province_id].name_fr for p in kb.provinces)),
            (_l("drought"), str(streak[0]), _l("drought_sub", **period)),
            (_l("amp"), f"{amp['precip_anom_pct']:+.0f}% → {amp['inflow_anom_pct']:+.0f}%",
             _l("amp_sub", **period, x=x)),
            (_l("warm"), f"{amp['temp_anom_c']:+.1f} °C",
             _l("warm_sub", **period, e=amp["et0_anom_pct"], s=amp["snow_anom_pct"])),
        ])

    section(_l("kicker1"), _l("title1"), _l("lead1"))
    left, right = st.columns([3, 2], gap="small")
    with panel("crisis_map", _l("map"), _l("method"), container=left, stretch=True):
        _province_map(kb)
    with panel("crisis_profile", _l("pick_prov"), container=right, stretch=True):
        _profile(kb)
    _problems(kb)
    if kb.stories:
        with panel("crisis_voices", _l("stories")):
            _quotes(kb, kb.stories[:3])
            if len(kb.stories) > 3:
                with st.expander(_l("more_quotes", n=len(kb.stories) - 3)):
                    _quotes(kb, kb.stories[3:])

    section(_l("kicker2"), _l("title2"), _l("lead2", a=REF_START, b=REF_END))
    left, right = st.columns([3, 2], gap="small")
    with panel("crisis_rain", _l("rain_vs_flow"), container=left, stretch=True):
        _rain_vs_flow(years)
    with panel("crisis_root", _l("evidence"), container=right, stretch=True):
        callout(_cause_headline(amp, x, streak))
    left, right = st.columns(2, gap="small")
    with panel("crisis_heat", _l("stripes", r1=REF_START, r2=REF_END), container=left, stretch=True):
        _warming_stripes(years)
    with panel("crisis_snow", _l("snow_t"), container=right, stretch=True):
        _snow_chart(years)

    i = int(lang() == "fr")
    for pair in (("climate", "overuse"), ("infrastructure", "governance")):
        for col, group in zip(st.columns(2, gap="small"), pair):
            with panel("crisis_" + group, L["groups"][group][i], container=col, stretch=True):
                rows([
                    row(pick(c, "title"), f'<p>{esc(pick(c, "desc"))}</p>'
                        f'{esc(pick(c, "evidence"))} {_sources_foot(kb, c.source_ids)}')
                    for c in kb.root_causes if c.group == group
                ])

    section(_l("kicker3"), _l("title3"), _l("lead3"))
    with panel("crisis_matrix", _l("matrix_title"), _l("matrix_note")):
        _solution_matrix(kb)
    with panel("crisis_catalogue", _l("details")):
        _catalogue(kb)

    with st.expander(_l("sources", n=len(kb.sources), d=kb.compiled_on.isoformat())):
        st.caption(pick(kb, "disclaimer"))
        st.markdown("\n".join(
            f"{s.id.lstrip('S')}. [{s.title}]({s.url}) - *{s.publisher}*, {s.published.isoformat()}"
            for s in sorted(kb.sources, key=lambda s: int(s.id[1:]))
        ))


def _profile(kb: KnowledgeBase) -> None:
    profiles = {p.province_id: p for p in kb.provinces}
    pid = st.selectbox(
        _l("pick_prov"), list(profiles), key="crisis_province", label_visibility="collapsed",
        format_func=lambda p: f"{PROVINCES_BY_ID[p].name_fr} ({PROVINCES_BY_ID[p].name_ar})",
    )
    prof = profiles[pid]
    geo = PROVINCES_BY_ID[pid]
    score = prof.stress_score
    urban = _l("urban", n=prof.urban_share_pct) if prof.urban_share_pct is not None else ""
    meter = "".join(f'<rect x="{j * 18}" width="15" height="6" rx="2" '
                    f'fill="{SEQ_STRESS[-1][1] if j < score else GRID}"/>' for j in range(5))
    facts([
        (_l("pop"), f"{prof.population_2024:,}", urban),
        (_l("stress"), _l("score", n=score), f'<svg width="90" height="8" aria-hidden="true">{meter}</svg>'),
    ])
    landscape = pick(geo, "landscape").replace(" · ", ", ")
    st.markdown(
        f'<p class="note">{esc(landscape)}</p>'
        f'<p class="group-title">{_l("supply")}</p>{esc(pick(prof, "supply"))}'
        f'<p class="group-title">{_l("issue")}</p>{esc(pick(prof, "main_issue"))} '
        f'<span class="sources">{_sources_foot(kb, prof.source_ids)}</span>',
        unsafe_allow_html=True,
    )
    towns = [t for t in kb.towns if t.province_id == pid]
    if towns:
        body = "".join(f'<p><b>{esc(t.name)}</b> {esc(pick(t, "note"))} '
                       f'{_sources_foot(kb, t.source_ids)}</p>' for t in towns)
        rows([row(_l("affected_towns"), body)])
        st.caption(", ".join(t.name for t in towns))


def _problems(kb: KnowledgeBase) -> None:
    categories = {"daily": ("daily_life",), "agri": ("agriculture",), "env": ("environment", "economy")}
    labels = L["sev"][int(lang() == "fr")]
    for col, (key, cats) in zip(st.columns(3, gap="small"), categories.items()):
        items = []
        problems = (p for p in kb.problems if p.category in cats)
        for p in sorted(problems, key=lambda p: -p.severity):
            places = ", ".join(PROVINCES_BY_ID[x].name_fr if x in PROVINCES_BY_ID else _l("region")
                               for x in p.provinces)
            body = (f'<p>{esc(pick(p, "desc"))}</p><span class="sources">{esc(places)} '
                    f'{_sources_foot(kb, p.source_ids)}</span>')
            items.append(row(pick(p, "title"), body, severity(p.severity, labels), is_open=not items))
        if len(items) > 5:
            items[5:] = [row(_l("more", n=len(items) - 5), "".join(items[5:]))]
        with panel("crisis_" + key, _l(key), container=col, stretch=True):
            rows(items)


def _quotes(kb: KnowledgeBase, stories: list) -> None:
    cols = st.columns(3, gap="small")
    for j, story in enumerate(stories):
        place = PROVINCES_BY_ID[story.province_id].name_fr
        cols[j % 3].markdown(
            f'<p>“{esc(pick(story, "quote"))}”</p>'
            f'<p class="note">{esc(place)} {_sources_foot(kb, story.source_ids)}</p>',
            unsafe_allow_html=True,
        )


def _catalogue(kb: KnowledgeBase) -> None:
    i = int(lang() == "fr")
    items = []
    horizons = list(L["horizon"])
    for s in sorted(kb.solutions, key=lambda s: (-s.impact, horizons.index(s.horizon))):
        meta = [L["horizon"][s.horizon][i], L["cost"][s.cost][i],
                f'{_l("impact_axis")} ({L["impact"][s.impact][i].lower()})']
        if s.lever:
            meta.append(_l("simulate"))
        body = (f'<p class="note">{esc(", ".join(meta))}</p><p>{esc(pick(s, "desc"))}</p>'
                f'<p><b>{_l("potential")}</b> {esc(pick(s, "potential"))}</p>'
                f'<p><b>{_l("barriers")}</b> {esc(pick(s, "barriers"))}</p>'
                f'<span class="sources">{_sources_foot(kb, s.source_ids)}</span>')
        items.append(row(pick(s, "title"), body))
    for j, col in enumerate(st.columns(2, gap="small")):
        rows(items[j::2], container=col)


def _cause_headline(amp: dict, x: float, streak: tuple[int, int, int]) -> str:
    if lang() == "fr":
        return (f"<b>Le cœur du problème :</b> pendant {streak[0]} années consécutives "
                f"({streak[1]}–{streak[2]}), la pluie n'a baissé que de "
                f"<b>{-amp['precip_anom_pct']:.0f} %</b>, mais les apports du fleuve ont chuté de "
                f"<b>{-amp['inflow_anom_pct']:.0f} %</b> (×{x:.1f}). Avec <b>+{amp['temp_anom_c']:.1f} °C</b>, "
                f"l'évaporation augmente, la neige de l'Atlas disparaît ({amp['snow_anom_pct']:+.0f} %) et des sols "
                "assoiffés absorbent la pluie avant qu'elle n'atteigne les rivières. Les nappes surexploitées "
                "ne compensent plus, et les villes dépendant de sources locales sont les premières touchées.")
    return (f"<b>The root problem:</b> for {streak[0]} consecutive years ({streak[1]}–{streak[2]}) "
            f"rainfall fell only <b>{-amp['precip_anom_pct']:.0f}%</b>, but river inflow collapsed by "
            f"<b>{-amp['inflow_anom_pct']:.0f}%</b> (×{x:.1f}). At <b>+{amp['temp_anom_c']:.1f} °C</b>, more "
            f"water evaporates, the Atlas snowpack vanishes ({amp['snow_anom_pct']:+.0f}%) and parched soils "
            "absorb rain before it reaches rivers. Over-pumped aquifers can no longer buffer the gap, and "
            "towns relying on local springs and wells are hit first.")


def _province_map(kb: KnowledgeBase) -> None:
    profiles = {p.province_id: p for p in kb.provinces}
    ids = [f["id"] for f in provinces()["features"]]
    layer = province_layer(
        [profiles[i].stress_score for i in ids], SEQ_STRESS, zmin=1, zmax=5,
        customdata=[[PROVINCES_BY_ID[i].name_fr, profiles[i].population_2024] for i in ids],
        hovertemplate=("<b>%{customdata[0]}</b><br>" + _l("stress") + " %{z}/5<br>"
                       + _l("pop") + " %{customdata[1]:,}<extra></extra>"),
    )
    fig = go.Figure([layer, *river_layers(width=1.1)])
    # Offset province names from the capitals. Reserve space for labels at phone width.
    anchors = {
        "KHOURIBGA": (-6.68, 33.02), "KHENIFRA": (-5.78, 32.90),
        "FQUIH_BEN_SALAH": (-6.87, 32.61), "BENI_MELLAL": (-5.99, 32.55),
        "AZILAL": (-6.42, 31.78),
    }
    fig.add_trace(go.Scattergeo(
        lon=[anchors[i][0] for i in ids], lat=[anchors[i][1] for i in ids],
        mode="text", text=[PROVINCES_BY_ID[i].name_fr for i in ids],
        textfont=dict(size=13, weight=700, color=[SURFACE if profiles[i].stress_score >= 4 else TEXT for i in ids]),
        hoverinfo="skip",
    ))
    if kb.towns:
        fig.add_trace(go.Scattergeo(
            lat=[t.lat for t in kb.towns], lon=[t.lon for t in kb.towns], mode="markers",
            marker=dict(size=9, color=TEXT, line=dict(width=1.5, color=SURFACE)),
            customdata=[[t.name, pick(t, "note")] for t in kb.towns],
            hovertemplate="<b>%{customdata[0]}</b><br>%{customdata[1]}<extra></extra>",
        ))
    # Province bounds are -7.32 to -5.24 and 31.34 to 33.48.
    show(map_layout(fig, 430, (-7.36, -5.2), (31.31, 33.51)))
    stops = "".join(f'<stop offset="{v}" stop-color="{c}"/>' for v, c in SEQ_STRESS)
    st.markdown(
        f'<div class="note"><svg width="80" height="10" aria-hidden="true"><defs>'
        f'<linearGradient id="crisisStress">{stops}</linearGradient></defs>'
        f'<rect width="80" height="10" rx="2" fill="url(#crisisStress)"/></svg> {_l("legend")}<br>'
        f'<svg width="12" height="10" aria-hidden="true"><circle cx="6" cy="5" r="4" fill="{TEXT}"/></svg> '
        f'{_l("affected_towns")}</div>', unsafe_allow_html=True,
    )


def _rain_vs_flow(years: pl.DataFrame) -> None:
    y = years.drop_nulls("inflow_anom_pct")
    hy = y["hy"].to_list()
    fig = go.Figure()
    fig.add_trace(go.Bar(x=hy, y=y["precip_anom_pct"].to_list(), name=_l("rain"),
                         marker=dict(color=BLUE, cornerradius=3),
                         hovertemplate="%{x}: %{y:+.0f}%<extra></extra>"))
    fig.add_trace(go.Scatter(x=hy, y=y["inflow_anom_pct"].to_list(), name=_l("flow"),
                             mode="lines+markers", line=dict(color=ORANGE, width=2),
                             marker=dict(size=8, line=dict(color=SURFACE, width=2)),
                             hovertemplate="%{x}: %{y:+.0f}%<extra></extra>"))
    fig.add_hline(y=0, line=dict(color=MUTED, width=1))
    fig.add_vrect(x0=2019.5, x1=2025.5, fillcolor=rgba(CRITICAL, 0.07), line_width=0,
                  annotation_text="2020–2025", annotation_position="top left",
                  annotation_font=dict(color=TEXT_2, size=11))
    base_layout(fig, 360, hovermode="x unified", bargap=0.3)
    fig.update_yaxes(ticksuffix="%")
    show(fig)


def _warming_stripes(years: pl.DataFrame) -> None:
    hy = years["hy"].to_list()
    an = years["temp_anom_c"].to_list()
    lim = max(abs(min(an)), abs(max(an)))
    fig = go.Figure(go.Heatmap(
        x=hy, y=[""], z=[an], zmin=-lim, zmax=lim, xgap=1,
        colorscale=[[0, DIVERGING_BLUE], [0.5, DIVERGING_MID], [1, DIVERGING_RED]],
        colorbar=dict(title=dict(text="°C", font=dict(color=TEXT_2)), tickfont=dict(color=TEXT_2),
                      thickness=10),
        hovertemplate="%{x}: %{z:+.2f} °C<extra></extra>",
    ))
    base_layout(fig, 220)
    fig.update_yaxes(showgrid=False, showticklabels=False)
    show(fig)


def _snow_chart(years: pl.DataFrame) -> None:
    fig = go.Figure(go.Bar(x=years["hy"].to_list(), y=years["snow_cm"].to_list(),
                           marker=dict(color=SNOW, cornerradius=2),
                           hovertemplate="%{x}: %{y:.1f} cm<extra></extra>"))
    base_layout(fig, 220, bargap=0.25)
    show(fig)


def _solution_matrix(kb: KnowledgeBase) -> None:
    """Impact × time-to-deliver grid; each cell lists its solutions with a cost marker."""
    i = 1 if lang() == "fr" else 0
    horizons = ("short", "medium", "long")
    when = [L["horizon"][h][i] for h in horizons]
    matrix_rows = []
    for imp in (3, 2, 1):
        cells = []
        for h, label in zip(horizons, when):
            items = "".join(
                f'<div title="{html.escape(pick(s, "potential"))}">{esc(pick(s, "title"))} '
                f'<small>{L["cost"][s.cost][i].lower()}{", " + _l("in_sim") if s.lever else ""}</small></div>'
                for s in kb.solutions if s.impact == imp and s.horizon == h)
            cells.append(f'<td data-when="{esc(label)}">{items}</td>' if items else "<td></td>")
        matrix_rows.append(f'<tr><th scope="row">{L["impact"][imp][i]}</th>{"".join(cells)}</tr>')
    head = "".join(f'<th scope="col">{esc(w)}</th>' for w in when)
    st.markdown(f'<table class="matrix"><thead><tr><th scope="col">{_l("impact_axis")} / {_l("time_axis")}</th>{head}</tr></thead>'
                f'<tbody>{"".join(matrix_rows)}</tbody></table>', unsafe_allow_html=True)
