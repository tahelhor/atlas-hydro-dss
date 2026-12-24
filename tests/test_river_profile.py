"""Offline checks for the inline river section."""

from xml.etree import ElementTree as ET

import pytest

from src.app.river_profile import profile_svg

LEVELS = {"HANSALI": (79.7, 73), "BIN_EL_OUIDANE": (100, 80), "AL_MASSIRA": (0, 12)}
SVG = "{http://www.w3.org/2000/svg}"


@pytest.mark.parametrize("compact", [False, True])
@pytest.mark.parametrize("lang", ["en", "fr"])
def test_inline_section(lang, compact):
    root = ET.fromstring(profile_svg(LEVELS, {}, lang, compact))
    assert root.tag == SVG + "svg" and root.attrib["role"] == "img"
    assert int(root.attrib["viewBox"].split()[2]) == (360 if compact else 1200)
    assert root.findtext(SVG + "title")
    desc = root.findtext(SVG + "desc")
    assert "El Abid" in desc and ("J+30 73" if lang == "fr" else "Day 30 73") in desc
    assert root.find(".//" + SVG + "script") is None
    texts = list(root.iter(SVG + "text"))
    assert all(float(t.attrib["font-size"]) >= 12 for t in texts)
    values = {t.text.replace(" ", "") for t in texts}
    assert {"79,7%" if lang == "fr" else "79.7%", "100%", "0%"} <= values
    assert ("Sources de l’Atlas" if lang == "fr" else "Atlas springs") in values


@pytest.mark.parametrize("compact", [False, True])
def test_linear_fill_forecast_and_bounds(compact):
    samples = (-20, 0, 25, 50, 100, 160)
    roots = [ET.fromstring(profile_svg(dict.fromkeys(LEVELS, (v, 100-v)), {}, compact=compact))
             for v in samples]
    for key in LEVELS:
        groups = [root.find(f".//*[@data-dam='{key}']") for root in roots]
        pools = [group.find(SVG + "rect") for group in groups]
        heights = [float(pool.get("height")) for pool in pools]
        full = heights[-1]
        assert full > 0
        assert heights == pytest.approx([0, 0, full/4, full/2, full, full])
        bottom = float(pools[0].get("y"))
        for group, pool, depth in zip(groups, pools, heights, strict=True):
            surface = bottom - depth
            assert float(pool.get("y")) == pytest.approx(surface)
            tick = group.findall(SVG + "path")[-1]
            assert float(tick.get("d").split()[1]) == pytest.approx(bottom - full + depth)
            assert group.findall(SVG + "text")[-1].text == f"{100*depth/full:g}%"


def test_labels_are_text_and_repeated_instances_have_distinct_ids():
    label = """A & B </text><script>"'"""
    charts = [profile_svg(LEVELS, {"HANSALI": label}, compact=c) for c in (False, True)]
    tree = ET.fromstring("<page>" + "".join(charts) + "</page>")
    assert [t.text for t in tree.iter(SVG + "text")].count(label) == 2
    assert label not in "".join(charts)
    ids = [e.get("id") for e in tree.iter() if "id" in e.attrib]
    assert len(ids) == len(set(ids))
    for pool in tree.iter(SVG + "rect"):
        if "clip-path" in pool.attrib:
            assert pool.get("clip-path") in {f"url(#{i})" for i in ids}
