"""Inline Oum Er-Rbia section. Only the main stem uses mapped distances and relief."""

import json
from bisect import bisect_left
from functools import cache
from html import escape
from uuid import uuid4

from src.config import DATA_DIR

INK, SECONDARY, WATER = "#12303A", "#47616A", "#1B6CA8"
GROUND, CONTOUR = "#EFE9DD", "#9A5B34"


@cache
def _profile() -> dict:
    path = DATA_DIR / "reference" / "bmk_terrain.json"
    return json.loads(path.read_text(encoding="utf-8"))["profile"]


def profile_svg(levels: dict[str, tuple[float, float]], labels: dict[str, str],
                lang: str = "en", compact: bool = False) -> str:
    """Draw three (current, day 30) capacity percentages with optional name overrides.

    Keys are HANSALI, BIN_EL_OUIDANE and AL_MASSIRA, as in the terrain asset.
    """
    fr = lang == "fr"
    title = "Profil en long de l’Oum Er-Rbia" if fr else "Oum Er-Rbia longitudinal profile"
    springs = "Sources de l’Atlas" if fr else "Atlas springs"
    now = "Aujourd’hui" if fr else "Now"
    future = "J+30" if fr else "Day 30"
    note = ("Hauteurs des barrages hors échelle." if fr else "Dam heights are not to scale.")
    names = {"HANSALI": "Ahmed El Hansali", "BIN_EL_OUIDANE": "Bin El Ouidane",
             "AL_MASSIRA": "Al Massira"}
    names.update({key: labels[key] for key in names if key in labels})
    desc = (f"Des sources de l’Atlas à {names['AL_MASSIRA']} via Khénifra. "
            f"{names['BIN_EL_OUIDANE']} est sur l’affluent El Abid." if fr else
            f"From the Atlas springs through Khénifra to {names['AL_MASSIRA']}. "
            f"{names['BIN_EL_OUIDANE']} is on the El Abid tributary.")
    width, height, left, right, base, scale = (
        (360, 439, 53, 343, 350, .25) if compact else (1200, 306, 78, 1176, 245, .17)
    )
    size = 13 if compact else 16
    p = _profile()
    km, metres, marks = p["km"], p["m"], p["marks"]

    def x(distance):
        return left + (right - left) * distance / km[-1]

    def y(elevation):
        return base - scale * elevation

    def station(key):
        d = marks[key]
        i = bisect_left(km, d)
        t = (d - km[i-1]) / (km[i] - km[i-1])
        return x(d), y(metres[i-1] + t * (metres[i] - metres[i-1]))

    parts = []
    add = parts.append

    def text(a, b, value, anchor="start", font=size, color=SECONDARY, water=False, bold=False):
        style = (' font-family="Newsreader, Georgia, serif" font-style="italic"' if water else "")
        if bold:
            style += ' font-weight="700"'
        add(f'<text x="{a:.2f}" y="{b:.2f}" text-anchor="{anchor}" font-size="{font}" '
            f'fill="{color}"{style}>{escape(value)}</text>')

    def line(d, color, weight=1):
        add(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{weight}"/>')

    def dot(a, b):
        add(f'<circle cx="{a:.2f}" cy="{b:.2f}" r="3.5" fill="white" stroke="{WATER}" stroke-width="2"/>')

    points = [(x(d), y(z)) for d, z in zip(km, metres, strict=True)]

    def path(samples):
        return "M" + " ".join(f"{a:.2f},{b:.2f}" for a, b in samples)

    add(f'<path d="{path(points)} V{base} H{left} Z" fill="{GROUND}"/>')
    # Compress deeper strata towards the datum, retaining the shape of the valley.
    add('<g opacity=".42">')
    for fraction in (.78, .52, .26):
        line(path((a, base - fraction * (base - b)) for a, b in points), CONTOUR)
    add('</g>')
    for z in (1200, 800, 400):
        text(left-8, y(z)+5, f"{z} m", "end")
        line(f"M{left-4} {y(z)} h8", SECONDARY)
    line(f"M{left} {base} H{right}", CONTOUR)
    for d in (0, 100, 200, 300, km[-1]):
        line(f"M{x(d)} {base} v5", CONTOUR)
        end = d == km[-1]
        label = f"{d:g} km" if end else str(d)
        if fr:
            label = label.replace(".", ",")
        text(x(d)+9 if end else x(d), base+22, label, "end" if end else "middle")

    for i in range(0, len(points)-1, 10):
        line(path(points[i:i+11]), WATER, 2 + i / 50)
    dot(*points[0])
    text(left+9, 22 if compact else 26, springs)
    a, b = station("KHENIFRA")
    dot(a, b)
    text(a, b-14, "Khénifra", "start" if compact else "middle")
    text(77 if compact else 490, 72 if compact else 142, "Oum Er-Rbia",
         font=16 if compact else 24, color=WATER, water=True)

    # The tributary is schematic. Only its junction has a main-stem chainage.
    cx, cy = station("CONFLUENCE")
    bx, by = (226, 116) if compact else (772, 127)
    bend = cx if compact else cx-15
    line(f"M{bx-52} {by-14} Q{bx-31} {by} {bx} {by} "
         f"C{bend} {by+20} {bend-12} {cy-24} {cx} {cy}", WATER, 3)
    dot(cx, cy)
    text(bx+42 if compact else bx+104, by+8 if compact else by-12,
         "El Abid", font=16 if compact else 21, color=WATER, water=True)

    def percent(value):
        number = f"{value:.1f}".removesuffix(".0")
        return number.replace(".", ",") + " %" if fr else number + "%"

    def dam(key, point, tx, ty, anchor="start"):
        a, b = point
        current, projected = (max(0, min(100, v)) for v in levels[key])
        h, w = (38, 33) if compact else (54, 90)
        top = b - h
        depth = h * current / 100
        tick = b - h * projected / 100
        # Clip the linear height gauge to a sloping upstream bank.
        basin = f"M{a-w} {top} H{a} V{b} h{-w*.32} Z"
        clip = "pool-" + uuid4().hex
        add(f'<g data-dam="{key}"><clipPath id="{clip}"><path d="{basin}"/></clipPath>')
        add(f'<path d="{basin}" fill="#DFEBF1" stroke="#86B7DB"/>')
        add(f'<rect x="{a-w}" y="{b-depth}" width="{w}" height="{depth}" '
            f'fill="{WATER}" clip-path="url(#{clip})"/>')
        add(f'<path d="M{a-2} {top-3} h5 l3 {h+7} h-8 Z" fill="{INK}"/>')
        for color, weight in (("white", 5), (CONTOUR, 2.5)):
            line(f"M{a-8} {tick} h19", color, weight)
        text(tx, ty, names[key], anchor, 15 if compact else 23, INK, water=True)
        text(tx, ty+(21 if compact else 30), percent(current), anchor,
             18 if compact else 26, WATER, bold=True)
        add('</g>')
        return f"{names[key]}. {now} {percent(current)}, {future} {percent(projected)}."

    hx, hy = station("HANSALI")
    summaries = [
        dam("HANSALI", (hx, hy), hx+16, hy-(12 if compact else 64)),
        dam("BIN_EL_OUIDANE", (bx, by), bx+16 if compact else bx, 42 if compact else 29, "middle"),
    ]
    if compact:
        add(f'<rect x="203" y="292" width="140" height="49" fill="{GROUND}"/>')
    summaries.append(dam("AL_MASSIRA", station("AL_MASSIRA"), right-6,
                         311 if compact else 94, "end"))

    legend = base + 51
    line(f"M{left} {legend-5} h15", WATER, 8)
    text(left+24, legend, now)
    offset = left + 136
    line(f"M{offset} {legend-5} h18", CONTOUR, 2.5)
    text(offset+26, legend, future)
    text(left if compact else right, legend+24 if compact else legend, note,
         "start" if compact else "end")
    description = " ".join([desc, *summaries, note])
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" role="img" lang="{"fr" if fr else "en"}" '
        f'viewBox="0 0 {width} {height}" width="100%" style="display:block;height:auto" '
        'font-family="Schibsted Grotesk, system-ui, sans-serif" stroke-linejoin="round" '
        'stroke-linecap="round">'
        f'<title>{escape(title)}</title><desc>{escape(description)}</desc>'
        + "".join(parts) + "</svg>"
    )
