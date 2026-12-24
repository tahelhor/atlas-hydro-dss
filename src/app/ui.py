"""Shared design system: tokens, CSS, chart chrome and HTML card helpers."""

from __future__ import annotations

import html

import plotly.graph_objects as go
import plotly.io as pio
import streamlit as st

# Streamlit registers a large default plotly template that every go.Figure() merges at
# construction (~40 ms per chart). All chrome is set explicitly in base_layout, so the empty
# template is visually identical here and makes each chart ~20x cheaper to build.
pio.templates.default = "none"

# --------------------------------------------------------------------------- tokens
# A hydrological survey sheet: cool paper, ink-blue text, water in blue, contours in brown.
# Series colours 1-3 are validated all-pairs on white (CVD dE 9.9, normal dE 18.9, contrast >= 3:1).
BG = "#EDF2F2"
SURFACE = "#FFFFFF"
SURFACE_2 = "#E8EEED"
TEXT = "#12303A"
TEXT_2 = "#47616A"
MUTED = "#5F747C"
GRID = "#D9E2E3"
CONTOUR = "#9A5B34"
BLUE, ORANGE, AQUA = "#1B6CA8", "#C96F1A", "#2F9A6E"
USE_COLORS = {"potable": BLUE, "irrigation": ORANGE, "ecological": AQUA}
# status palette - reserved, always paired with a label
GOOD, WARNING, SERIOUS, CRITICAL = "#2F7D4F", "#A86A08", "#C2571F", "#B83A26"
SEQ_BLUE = [[0, "#D3E4F0"], [0.35, "#7FB0D6"], [0.7, "#2A6FA8"], [1, "#123F66"]]
SEQ_STRESS = [[0, "#F5E6DE"], [0.5, "#DE9A7D"], [0.75, "#C25B3E"], [1, "#8A2A1A"]]
DIVERGING_RED, DIVERGING_BLUE, DIVERGING_MID = "#B83A26", "#2A6FA8", "#E6E3DA"
# tap-water hours, 12 -> 24 h (neutral at 20.5 h). Same stops as STOPS in basin_story/story.js.
HOURS_SCALE = [[0, "#B83A26"], [0.417, "#DE8468"], [0.708, "#E6E3DA"], [0.875, "#86B7DB"], [1, "#2A6FA8"]]
SNOW = "#8FB3CC"
MAP_STYLE = "carto-positron"


def rgba(color: str, alpha: float) -> str:
    r, g, b = (int(color[i:i + 2], 16) for i in (1, 3, 5))
    return f"rgba({r},{g},{b},{alpha})"


CSS = f"""
<style>
@import url('https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@1,6..72,400..600&display=swap');
[data-testid="stHeaderActionElements"] {{display: none;}}
/* Streamlit's own toolbar floats over the page: let clicks through to the navigation under it */
header[data-testid="stHeader"] {{background: transparent; pointer-events: none;}}
header[data-testid="stHeader"] button, header[data-testid="stHeader"] a {{pointer-events: auto;}}
/* the theme background is white (widgets, tables); the page itself is the pale ground */
.stApp {{background: {BG};}}
.stExpander details {{background: {SURFACE};}}
.block-container {{padding: 0 2rem 4rem; max-width: 1360px;}}
[data-testid="stMetricValue"], .stApp {{font-variant-numeric: normal;}}

/* Streamlit pulls text blocks up by 1rem to hide paragraph margins; our blocks carry no margin */
.stMarkdown [data-testid="stMarkdownContainer"] {{margin-bottom: 0;}}
.stMarkdown [data-testid="stMarkdownContainer"] > :last-child {{margin-bottom: 0;}}

/* app bar: name on the first row, sections and language on the second */
.st-key-appbar {{background: {SURFACE}; box-shadow: 0 0 0 100vmax {SURFACE}; clip-path: inset(0 -100vmax);
                margin-top: -1rem; padding: 0.95rem 0 0.2rem;}}
.brand {{display: flex; align-items: baseline; gap: 0.7rem; margin: 0; line-height: 1.4;}}
.brand b {{color: {TEXT}; font-size: 1.12rem; font-weight: 700; letter-spacing: -0.01em;}}
.brand span {{color: {TEXT_2}; font-size: 0.9rem;}}
.stMainBlockContainer {{position: relative;}}
.st-key-langbar {{position: absolute; top: 3.15rem; right: 2rem; z-index: 6; width: auto;}}
.st-key-nav {{margin-top: -2rem;}}
.st-key-nav > .stTabs > div > [role="tablist"] {{
  position: sticky; top: 0; z-index: 5; background: {SURFACE}; gap: 1.9rem; padding-right: 13rem;
  box-shadow: 0 0 0 100vmax {SURFACE}; clip-path: inset(0 -100vmax);}}
.stTabs [role="tab"] {{padding: 0.8rem 0; height: auto;}}
.stTabs [role="tab"] p {{font-size: 0.98rem; font-weight: 500;}}
.stTabs [role="tab"][data-selected="true"] p {{font-weight: 650;}}


/* panels: the only container on the page */
[class*="st-key-panel"] {{background: {SURFACE}; border: 1px solid {GRID}; border-radius: 6px; padding: 1.15rem 1.35rem 1.25rem;
                         gap: 0.75rem;}}
.stMarkdown p.panel-title {{color: {TEXT}; font-size: 1.05rem; font-weight: 650; line-height: 1.3; letter-spacing: -0.005em; margin: 0;}}
.stMarkdown p.panel-note {{color: {MUTED}; font-size: 0.88rem; line-height: 1.45; margin: 0.15rem 0 0; max-width: 90ch;}}
.stMarkdown p.group-title {{color: {TEXT}; font-size: 0.92rem; font-weight: 650; margin: 0.35rem 0 0;}}

/* the opening on the first tab: an open white band across the page */
.st-key-opening {{background: {SURFACE}; box-shadow: 0 0 0 100vmax {SURFACE}; clip-path: inset(0 -100vmax);
                 margin-top: -1rem; padding: 0.6rem 0 1.5rem; gap: 1.1rem;}}

/* headings */
.page-head {{padding: 0.9rem 0 0.1rem;}}
.page-head h1 {{color: {TEXT}; font-size: clamp(1.45rem, 2.3vw, 1.9rem); font-weight: 650; line-height: 1.18; letter-spacing: -0.018em;
               margin: 0; padding: 0; max-width: 46ch; text-wrap: balance;}}
.page-head.lead-page h1 {{font-size: clamp(1.6rem, 3vw, 2.35rem); max-width: 34ch;}}
.page-head p, .section p {{color: {TEXT_2}; font-size: 1rem; line-height: 1.55; max-width: 82ch; margin: 0.45rem 0 0;}}
.section {{margin: 1.9rem 0 0.2rem;}}
.section h2 {{color: {TEXT}; font-size: 1.45rem; font-weight: 650; line-height: 1.2; letter-spacing: -0.014em; margin: 0; padding: 0;}}
.section .claim {{color: {TEXT}; font-weight: 500;}}

/* river profile */
.water {{font-family: Newsreader, Georgia, serif; font-style: italic; color: {BLUE};}}
.profile svg {{display: block; width: 100%; height: auto;}}
.profile .narrow {{display: none;}}

/* facts: one ruled strip of figures inside a panel */
.facts {{display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: 0;}}
.fact {{padding: 0.1rem 1.2rem; border-left: 1px solid {GRID};}}
.fact:first-child {{padding-left: 0; border-left: 0;}}
.facts.stack {{grid-template-columns: 1fr;}}
.facts.stack .fact {{padding: 0.85rem 0; border-left: 0; border-top: 1px solid {GRID};}}
.facts.stack .fact:first-child {{padding-top: 0; border-top: 0;}}
.fact-label {{color: {TEXT_2}; font-size: 0.86rem; line-height: 1.3;}}
.fact-value {{color: {TEXT}; font-size: 1.5rem; font-weight: 650; line-height: 1.3; letter-spacing: -0.015em;}}
.fact-sub {{color: {MUTED}; font-size: 0.82rem; line-height: 1.4;}}
.stMarkdown p.note, .note {{color: {MUTED}; font-size: 0.88rem; line-height: 1.45; margin: 0;}}
.delta-good {{color: {GOOD}; font-weight: 600;}}
.delta-bad {{color: {SERIOUS}; font-weight: 600;}}
.callout {{color: {TEXT}; font-size: 1.05rem; line-height: 1.6; max-width: 86ch; margin: 0;}}
.callout b {{font-weight: 650;}}

/* rows: a list of findings; the title is always visible, the evidence opens under it */
.rows {{border-top: 1px solid {GRID};}}
.rows details, .rows .row {{border-bottom: 1px solid {GRID};}}
.rows summary {{display: grid; grid-template-columns: minmax(0, 1fr) auto 1rem; gap: 0.9rem; align-items: baseline; cursor: pointer;
               padding: 0.68rem 0; list-style: none;}}
.rows summary::-webkit-details-marker {{display: none;}}
.rows summary::after {{content: ""; width: 7px; height: 7px; border-right: 1.5px solid {MUTED}; border-bottom: 1.5px solid {MUTED};
                      transform: rotate(45deg) translateY(-3px); justify-self: end;}}
.rows details[open] summary::after {{transform: rotate(225deg) translate(-3px, -1px);}}
.rows summary:hover .row-title {{color: {BLUE};}}
.rows summary:focus-visible {{outline: 2px solid {BLUE}; outline-offset: 2px;}}
.row-title {{color: {TEXT}; font-size: 0.96rem; font-weight: 600; line-height: 1.35;}}
.row-meta {{color: {MUTED}; font-size: 0.84rem; line-height: 1.4; text-align: right;}}
.row-body {{color: {TEXT_2}; font-size: 0.93rem; line-height: 1.55; max-width: 76ch; padding: 0 0 0.9rem;}}
.row-body p {{margin: 0 0 0.4rem; font-size: inherit;}}
.row-body a, .entry-meta a {{color: {BLUE};}}
.sources {{color: {MUTED}; font-size: 0.82rem;}}
.sev {{display: inline-flex; align-items: center; gap: 0.4rem; color: {TEXT_2}; font-size: 0.84rem; white-space: nowrap;}}
.sev::before {{content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--sev);}}

/* solutions matrix */
.matrix {{width: 100%; border-collapse: collapse; margin: 0;}}
.matrix th, .matrix td {{border: 0; border-top: 1px solid {GRID}; text-align: left; vertical-align: top;
                        padding: 0.75rem 1.1rem 0.75rem 0; font-size: 0.93rem; line-height: 1.4; color: {TEXT};}}
.matrix thead th {{border-top: 0; color: {TEXT_2}; font-weight: 600; padding-top: 0;}}
.matrix tbody th {{font-weight: 650; white-space: nowrap;}}
.matrix td div {{margin-bottom: 0.5rem;}}
.matrix small {{display: block; color: {MUTED}; font-size: 0.82rem;}}

/* simulator workspace */
.st-key-panel_sim_scenario .stExpander .stVerticalBlock {{gap: 0.35rem;}}
.st-key-panel_sim_scenario [data-testid="stButton"] button {{
  padding: 0.3rem 0.45rem;
  min-height: 2.9rem;
}}
.st-key-panel_sim_scenario [data-testid="stButton"] p {{
  font-size: 0.86rem;
  line-height: 1.25;
  white-space: normal;
}}
.st-key-panel_sim_scenario .sim-count {{
  color: {TEXT_2};
  font-size: 0.82rem;
  text-align: right;
  margin-bottom: -0.55rem;
}}
.st-key-panel_sim_scenario [data-testid="stElementContainer"]:has(.sim-count) {{
  height: 0;
  margin-bottom: -0.75rem;
  overflow: visible;
  pointer-events: none;
  z-index: 1;
}}
.st-key-panel_sim_scenario .sim-count {{
  position: absolute;
  top: 0.7rem;
  right: 0.85rem;
}}
.st-key-panel_sim_scenario [class*="st-key-sim_group_"] summary {{
  padding-right: 3.6rem;
}}
.st-key-panel_sim_details [data-testid="stButtonGroup"] {{
  flex-wrap: wrap;
}}

@media (max-width: 760px) {{
  .block-container {{padding: 0 1rem 3rem;}}
  .st-key-appbar {{padding-top: 3rem;}}
  .brand {{display: block;}}
  .brand span {{display: block;}}
  .st-key-appbar {{padding-bottom: 0.6rem;}}
  .st-key-langbar {{background: {SURFACE}; box-shadow: 0 0 0 100vmax {SURFACE}; clip-path: inset(0 -100vmax); margin-top: -1rem;
                   position: static; width: 100%;}}
  .st-key-nav {{margin-top: -1rem;}}
  .st-key-nav > .stTabs > div > [role="tablist"] {{position: relative; padding-right: 0; gap: 1.3rem;}}
  .profile .wide {{display: none;}}
  .profile .narrow {{display: block;}}
  [class*="st-key-panel"] {{padding: 1rem;}}
  .facts {{grid-template-columns: 1fr 1fr; gap: 0.9rem 1rem;}}
  .facts .fact, .facts.stack .fact {{padding: 0; border: 0;}}
  .rows summary {{grid-template-columns: minmax(0, 1fr) 1rem;}}
  .rows summary .row-meta {{grid-row: 2; text-align: left;}}
  .matrix, .matrix tbody, .matrix tr, .matrix td, .matrix th {{display: block;}}
  .matrix thead {{display: none;}}
  .matrix tbody tr > * {{border-top: 0; padding: 4px 0;}}
  .matrix tbody tr {{border-top: 1px solid {GRID}; padding: 8px 0;}}
  .matrix td:empty {{display: none;}}
  .matrix td::before {{content: attr(data-when); color: {MUTED}; font-size: 0.84rem;}}
  .stHorizontalBlock {{gap: 1rem;}}
  /* results and map first, the sliders under them */
  .stHorizontalBlock:has(> .stColumn .st-key-panel_sim_scenario) {{flex-direction: column-reverse;}}
  .stHorizontalBlock:has(> .stColumn .st-key-panel_sim_scenario) > .stColumn {{width: 100%; min-width: 100%;}}
  .st-key-panel_sim_scenario [data-testid="stHorizontalBlock"] {{
    flex-wrap: nowrap;
  }}
  .st-key-panel_sim_scenario [data-testid="stColumn"] {{
    min-width: 0;
    width: auto;
    flex: 1 1 0;
  }}
  .st-key-panel_sim_outcomes .facts {{
    grid-template-columns: 1fr;
    gap: 0.75rem;
  }}
  .st-key-panel_sim_outcomes .fact {{
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: baseline;
    column-gap: 0.6rem;
  }}
  .st-key-panel_sim_outcomes .fact-sub {{
    grid-column: 1 / -1;
  }}
  .st-key-panel_sim_outcomes .fact-value {{
    font-size: 1.25rem;
  }}
}}
</style>
"""


def inject_css() -> None:
    st.markdown(CSS, unsafe_allow_html=True)


def esc(text: str) -> str:
    return html.escape(text, quote=False)


# --------------------------------------------------------------------------- charts
FONT = "Schibsted Grotesk, Segoe UI, sans-serif"
_XAXIS = dict(showgrid=False, linecolor=GRID, tickcolor=GRID, zeroline=False, automargin=True)
_YAXIS = dict(gridcolor=GRID, gridwidth=1, zeroline=False, linecolor=GRID, automargin=True)


def base_layout(fig: go.Figure, height: int = 380, title: str | None = None, **kw) -> go.Figure:
    """Shared chart chrome: title top-left, legend on its own row beneath it.

    Applied in ONE ``update_layout`` call (no update_xaxes/update_yaxes passes) because chart
    construction dominated each Streamlit rerun - charts are rebuilt on every slider move.
    """
    has_legend = kw.get("showlegend", True) and len(fig.data) > 1
    layout = dict(
        template="none",
        height=height,
        paper_bgcolor="rgba(0,0,0,0)",
        plot_bgcolor="rgba(0,0,0,0)",
        font=dict(color=TEXT_2, size=13, family=FONT),
        title=dict(text=title, x=0, xanchor="left", y=1, yanchor="top", yref="container",
                   pad=dict(t=6, l=4), font=dict(color=TEXT, size=16)) if title else None,
        margin=dict(l=8, r=12, t=(78 if has_legend else 44) if title else 24, b=8),
        hoverlabel=dict(bgcolor=SURFACE, bordercolor=GRID, font=dict(color=TEXT)),
        legend=dict(orientation="h", yanchor="bottom", y=1.01, x=0, bgcolor="rgba(0,0,0,0)",
                    font=dict(color=TEXT_2)),
    )
    if not title:
        del layout["title"]
    layout["xaxis"], layout["yaxis"] = dict(_XAXIS), dict(_YAXIS)
    layout.update(kw)
    fig.update_layout(layout)
    return fig


def show(fig: go.Figure, container=st, **kw) -> None:
    container.plotly_chart(fig, width="stretch", theme=None,
                           config={"displayModeBar": False, **kw.pop("config", {})}, **kw)


# --------------------------------------------------------------------------- page blocks
def page_head(title: str, lead: str = "", first: bool = False) -> None:
    """The one h1 of a tab. ``first`` is the larger version on the opening tab."""
    st.markdown(f'<div class="page-head{" lead-page" if first else ""}"><h1>{title}</h1>'
                + (f"<p>{lead}</p>" if lead else "") + "</div>", unsafe_allow_html=True)


def section(topic: str, claim: str = "", lead: str = "") -> None:
    st.markdown(f'<div class="section"><h2>{esc(topic)}</h2>'
                + (f'<p class="claim">{esc(claim)}</p>' if claim else "")
                + (f"<p>{lead}</p>" if lead else "") + "</div>", unsafe_allow_html=True)


def panel(key: str, title: str = "", note: str = "", container=st, stretch: bool = False):
    """A white panel with an optional heading; use it as ``with panel("map", "Title"):``.
    ``key`` must be unique in the app. ``stretch`` fills the column so neighbours end level."""
    box = container.container(key=f"panel_{key}", height="stretch" if stretch else "content")
    if title:
        box.markdown(f'<p class="panel-title">{esc(title)}</p>'
                     + (f'<p class="panel-note">{note}</p>' if note else ""), unsafe_allow_html=True)
    return box


def fact(label: str, value: str, sub: str = "") -> str:
    return (f'<div class="fact"><div class="fact-label">{label}</div>'
            f'<div class="fact-value">{value}</div><div class="fact-sub">{sub}</div></div>')


def facts(items: list[tuple[str, str, str]], container=st, stack: bool = False, per_row: int = 0) -> None:
    """A strip of figures (label, value, sub). ``stack`` lists them vertically."""
    n = per_row or len(items)
    for i in range(0, len(items), n):
        container.markdown(f'<div class="facts{" stack" if stack else ""}" style="--n:{n}">'
                           + "".join(fact(*it) for it in items[i:i + n]) + "</div>", unsafe_allow_html=True)


def row(title: str, body: str, meta: str = "", is_open: bool = False) -> str:
    """One finding of a list: title and meta visible, ``body`` (HTML) opens on click."""
    return (f'<details{" open" if is_open else ""}><summary><span class="row-title">{esc(title)}</span>'
            f'<span class="row-meta">{meta}</span></summary><div class="row-body">{body}</div></details>')


def rows(items: list[str], container=st) -> None:
    container.markdown(f'<div class="rows">{"".join(items)}</div>', unsafe_allow_html=True)


def severity(level: int, labels: dict[int, str]) -> str:
    color = {1: WARNING, 2: SERIOUS, 3: CRITICAL}.get(level, MUTED)
    return f'<span class="sev" style="--sev:{color}">{esc(labels.get(level, ""))}</span>'


def callout(html_text: str, container=st) -> None:
    container.markdown(f'<div class="callout">{html_text}</div>', unsafe_allow_html=True)
