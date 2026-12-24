"""Data QA & sources tab: pipeline health, warehouse counts, knowledge-base validation."""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone

import polars as pl
import streamlit as st

from src.app.i18n import lang, pick, t
from src.app.ui import esc, facts, page_head, panel
from src.region.knowledge import KnowledgeBase


def render(data: dict, kb: KnowledgeBase | None, kb_error: str | None) -> None:
    runs: pl.DataFrame = data["runs"]
    counts: dict = data["counts"]
    lr = runs.row(0, named=True) if runs.height else {}
    fresh_h = ((datetime.now(timezone.utc).replace(tzinfo=None) - lr["finished_at"]).total_seconds()
               / 3600) if lr else float("nan")
    c_head, c_btn = st.columns([4, 1], vertical_alignment="bottom")
    with c_head:
        page_head(t("qa_page"), t("qa_lead"))
    if c_btn.button(t("sb_refresh"), width="stretch"):
        from src.ingestion.fetch_hydro_climate import run_pipeline

        with st.spinner(t("sb_refreshing")):
            _, rep = run_pipeline()
        st.cache_data.clear()
        st.toast(t("sb_refreshed", ok=rep.rows_passed, n=rep.rows_received))
        st.rerun()

    fr = lang() == "fr"
    pass_rate = 100 * lr["rows_passed"] / lr["rows_received"] if lr.get("rows_received") else 0
    items = [
        (t("qa_fresh"), t("qa_fresh_v", h=fresh_h), t("qa_fresh_ok") if fresh_h < 24 else t("qa_fresh_bad")),
        (t("qa_pass"), f"{pass_rate:.1f}%", t("qa_rows", ok=lr.get("rows_passed", 0), n=lr.get("rows_received", 0))),
        (t("qa_quarantine"), f"{lr.get('rows_rejected', 0)}", t("qa_anomalies", n=lr.get("anomaly_warnings", 0))),
    ]
    if kb is not None:
        n_items = sum(len(x) for x in (kb.key_figures, kb.problems, kb.root_causes, kb.solutions,
                                        kb.stories, kb.towns, kb.provinces))
        items.append(("Affirmations sourcées" if fr else "Claims with a source", f"{n_items}",
                      f"{len(kb.sources)} sources, 100 % citées" if fr else f"{len(kb.sources)} sources, 100% cited"))
    else:
        items.append(("Knowledge base", "invalid", kb_error or ""))
    with panel("qa_facts"):
        facts(items)

    if kb is not None:
        _bibliography(kb)

    with st.expander(t("qa_tech")):
        st.markdown(f"##### {t('qa_completeness')}")
        st.dataframe(data["completeness"], hide_index=True, width="stretch")
        st.markdown(f"##### {t('qa_history')}")
        st.dataframe(runs.head(10), hide_index=True, width="stretch")
        if data.get("history_log") is not None and data["history_log"].height:
            st.markdown("##### " + ("Archive climatique (ERA5 / GloFAS)" if fr else "Climate archive runs (ERA5 / GloFAS)"))
            st.dataframe(data["history_log"].head(5), hide_index=True, width="stretch")
        c1, c2 = st.columns([2, 3], gap="large")
        c1.markdown(f"##### {t('qa_counts')}")
        c1.dataframe(pl.DataFrame({"table": list(counts), "rows": list(counts.values())}),
                     hide_index=True, width="stretch")
        c2.markdown(f"##### {t('qa_gates')}")
        c2.markdown(t("qa_gates_md"))
        rej = data["rejections"]
        st.markdown(f"##### {t('qa_quarantined', n=rej.height)}")
        if rej.height:
            st.dataframe(rej, hide_index=True, width="stretch")
        else:
            st.markdown(f'<p class="note">{esc(t("qa_none"))}</p>', unsafe_allow_html=True)


@st.fragment
def _bibliography(kb: KnowledgeBase) -> None:
    """Every cited source, searchable; the numbers match the [n] citations on the crisis page."""
    pubs = Counter(s.publisher for s in kb.sources).most_common()
    box = panel("qa_bib", t("qa_bib"), esc(pick(kb, "disclaimer")))
    query = box.text_input(t("qa_search"), key="qa_query", placeholder=", ".join(p for p, _ in pubs[:3])).strip().lower()
    found = [s for s in sorted(kb.sources, key=lambda s: int(s.id[1:]))
             if query in f"{s.title} {s.publisher}".lower()]
    fr = lang() == "fr"
    box.markdown(f'<p class="note">{t("qa_found", n=len(found), total=len(kb.sources))}</p>', unsafe_allow_html=True)
    box.dataframe(
        pl.DataFrame([{"n": int(s.id[1:]), "title": s.title, "publisher": s.publisher, "date": s.published,
                       "url": str(s.url)} for s in found],
                     schema={"n": pl.Int64, "title": pl.String, "publisher": pl.String, "date": pl.Date, "url": pl.String}),
        hide_index=True, width="stretch", height=460,
        column_config={
            "n": st.column_config.NumberColumn("N°", width=55),
            "title": st.column_config.TextColumn("Titre" if fr else "Title", width="large"),
            "publisher": st.column_config.TextColumn("Éditeur" if fr else "Publisher"),
            "date": st.column_config.DateColumn("Date", format="DD/MM/YYYY"),
            "url": st.column_config.LinkColumn("Lien" if fr else "Link", display_text="Ouvrir" if fr else "Open"),
        })
