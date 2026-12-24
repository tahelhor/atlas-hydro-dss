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
BG = "#F4F7F6"
SURFACE = "#FFFFFF"
SURFACE_2 = "#E8EEED"
TEXT = "#12303A"
TEXT_2 = "#47616A"
MUTED = "#5F747C"
GRID = "#D3DEDF"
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
header[data-testid="stHeader"] {{background: transparent;}}
.block-container {{padding-top: 2.6rem; padding-bottom: 4rem; max-width: 1320px;}}
.water {{font-family: Newsreader, Georgia, serif; font-style: italic; color: {BLUE};}}

/* masthead */
.mast-name {{color: {TEXT_2}; font-size: 1rem; margin: 0;}}
.mast-title {{color: {TEXT}; font-size: clamp(1.7rem, 3.5vw, 2.9rem); font-weight: 600; line-height: 1.08;
             letter-spacing: -0.022em; margin: 0.35rem 0 0.7rem; max-width: 25ch; text-wrap: balance;}}
.mast-sub {{color: {TEXT_2}; font-size: 1.02rem; line-height: 1.5; max-width: 68ch; margin: 0;}}
.profile {{margin: 0.6rem 0 1.4rem;}}
.profile svg {{display: block; width: 100%; height: auto;}}
.profile .narrow {{display: none;}}

/* facts: figures on a ruled line, no boxes */
.fact {{border-top: 1px solid {TEXT}; padding: 9px 0 14px; height: 100%;}}
.fact-label {{color: {TEXT_2}; font-size: 0.88rem; line-height: 1.3;}}
.fact-value {{color: {TEXT}; font-size: 1.6rem; font-weight: 600; line-height: 1.25; letter-spacing: -0.015em;}}
.fact-sub {{color: {MUTED}; font-size: 0.84rem; line-height: 1.4;}}
.note {{color: {MUTED}; font-size: 0.88rem; line-height: 1.45;}}

/* sections */
.section {{margin: 3rem 0 1.1rem;}}
.section h2 {{font-size: 1.75rem; font-weight: 600; line-height: 1.16; letter-spacing: -0.016em; padding: 0; margin: 0;
             max-width: 34ch; text-wrap: balance;}}
.section h2 .topic {{display: block; color: {CONTOUR};}}
.section [data-testid="stHeadingWithActionElements"], .section h2 {{margin: 0; padding: 0;}}
.section p {{color: {TEXT_2}; font-size: 1rem; line-height: 1.55; max-width: 72ch; margin: 0.65rem 0 0;}}
.stMarkdown h4 {{font-size: 1.28rem; font-weight: 600; letter-spacing: -0.01em; padding: 1.6rem 0 0.3rem;}}
.stMarkdown h5 {{font-size: 1.05rem; font-weight: 600; padding: 0.9rem 0 0.2rem;}}

/* entries: problems, causes, solutions */
.entry {{border-top: 1px solid {GRID}; padding: 12px 0 18px;}}
.entry-title {{color: {TEXT}; font-weight: 600; font-size: 1.02rem; line-height: 1.3; margin-bottom: 4px;}}
.entry-body {{color: {TEXT_2}; font-size: 0.93rem; line-height: 1.5; max-width: 70ch;}}
.entry-meta {{color: {MUTED}; font-size: 0.84rem; line-height: 1.45; margin-top: 6px;}}
.entry-meta a {{color: {MUTED};}}
.sev {{font-size: 0.88rem; font-weight: 600;}}
.big-number {{font-size: 2rem; font-weight: 600; color: {TEXT}; line-height: 1.1; letter-spacing: -0.02em;}}
.delta-good {{color: {GOOD}; font-weight: 600;}}
.delta-bad {{color: {SERIOUS}; font-weight: 600;}}
.callout {{color: {TEXT}; font-size: 1.1rem; line-height: 1.55; max-width: 76ch; margin: 0.8rem 0 1.4rem;}}
.callout b {{font-weight: 600; box-shadow: inset 0 -0.42em 0 var(--mark);}}

/* solutions matrix */
.matrix {{width: 100%; border-collapse: collapse; margin: 0.4rem 0;}}
.matrix th, .matrix td {{border: 0; border-top: 1px solid {GRID}; text-align: left; vertical-align: top;
                        padding: 10px 16px 10px 0; font-size: 0.93rem; line-height: 1.4; color: {TEXT};}}
.matrix thead th {{border-top: 0; color: {TEXT_2}; font-weight: 600;}}
.matrix tbody tr:first-child > * {{border-top: 1px solid {TEXT};}}
.matrix tbody th {{font-weight: 600; white-space: nowrap;}}
.matrix td div {{margin-bottom: 7px;}}
.matrix small {{color: {MUTED}; font-size: 0.84rem; white-space: nowrap;}}

/* streamlit widgets */
[data-testid="stMetricValue"], .stApp {{font-variant-numeric: normal;}}
.stTabs [data-baseweb="tab-list"] {{gap: 1.7rem; border-bottom: 1px solid {GRID};}}
.stTabs [data-baseweb="tab"] {{padding: 0.7rem 0; height: auto;}}
.stTabs [data-baseweb="tab"] p {{font-size: 1.05rem; font-weight: 500;}}

@media (max-width: 760px) {{
  .block-container {{padding: 2.4rem 1rem 3rem;}}
  .profile .wide {{display: none;}}
  .profile .narrow {{display: block;}}
  .fact {{padding-bottom: 6px;}}
  .section {{margin-top: 2.2rem;}}
  .section h2 {{font-size: 1.4rem;}}
  .st-key-headline_facts [data-testid="stHorizontalBlock"] {{display: grid; grid-template-columns: 1fr 1fr; gap: 0.8rem 1rem;}}
  .st-key-headline_facts [data-testid="stColumn"] {{min-width: 0; width: 100%;}}
  .matrix, .matrix tbody, .matrix tr, .matrix td, .matrix th {{display: block;}}
  .matrix thead {{display: none;}}
  .matrix tbody tr > * {{border-top: 0; padding: 4px 0;}}
  .matrix tbody tr {{border-top: 1px solid {TEXT}; padding: 8px 0;}}
  .matrix td:empty {{display: none;}}
  .matrix td::before {{content: attr(data-when); color: {MUTED}; font-size: 0.84rem;}}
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


# --------------------------------------------------------------------------- HTML blocks
def kpi(col, label: str, value: str, sub: str = "") -> None:
    col.markdown(
        f'<div class="fact"><div class="fact-label">{label}</div>'
        f'<div class="fact-value">{value}</div><div class="fact-sub">{sub}</div></div>',
        unsafe_allow_html=True,
    )


def section(topic: str, title: str, lead: str = "") -> None:
    st.markdown(
        f'<div class="section"><h2><span class="topic">{esc(topic)}</span>{esc(title)}</h2>'
        + (f"<p>{lead}</p>" if lead else "") + "</div>",
        unsafe_allow_html=True,
    )


def card(container, title: str, body: str, foot: str = "", meta: str = "") -> None:
    """One entry in a list: a rule, a title, the text, then where it applies and its sources."""
    container.markdown(
        f'<div class="entry"><div class="entry-title">{esc(title)}</div><div class="entry-body">{body}</div>'
        + (f'<div class="entry-meta">{esc(meta)}</div>' if meta else "")
        + (f'<div class="entry-meta">{foot}</div>' if foot else "")
        + "</div>",
        unsafe_allow_html=True,
    )


def severity_badge(level: int, labels: dict[int, str]) -> str:
    color = {1: WARNING, 2: SERIOUS, 3: CRITICAL}.get(level, MUTED)
    return f'<span class="sev" style="color:{color}">{esc(labels.get(level, ""))}</span>'


def callout(html_text: str, accent: str = BLUE) -> None:
    st.markdown(f'<div class="callout" style="--mark:{rgba(accent, 0.2)}">{html_text}</div>',
                unsafe_allow_html=True)
