// Data and texts of the 3D basin story. JavaScript version of src/app/views/simulator_map.py
// (test/story.test.js compares the texts). Every sentence is chosen from the scenario's own numbers:
// a wet year is not told as a drought, an unchanged metric is not shown as a gain, trade-offs are named.
import { bi, frenchSpaces, k as thousands, lang, lever, num, pct } from './format.js';

const BIG_DAMS = ['HANSALI', 'BIN_EL_OUIDANE', 'AL_MASSIRA'];
const YEAR_CLASS = [[75, 'a severe drought year', 'une année de sécheresse sévère'], [90, 'a dry year', 'une année sèche'],
  [110, 'a near-normal year', 'une année proche de la normale'], [Infinity, 'a wet year', 'une année humide']];
const FRAGILE_H = 22.5; // no severe rationing and at least this many h/day = "fragile", not "running dry"
const EPS_H = 0.05, EPS_PEOPLE = 500; // smaller differences are "no change"
const sum = (a) => a.reduce((x, y) => x + y, 0);
const round = (v, d) => Number(v.toFixed(d));
const minBy = (ids, get) => ids.reduce((a, b) => (get(b) < get(a) ? b : a));
const T12 = [...Array(12).keys()];

export function buildStory(site, inp, base, sol, levers, singles) {
  const P = site.planner, S = site.story;
  const copy = Object.fromEntries(Object.entries(S.copy).map(([key, v]) => [key, frenchSpaces(bi(v))]));
  const provinceOf = Object.fromEntries(P.demands.map((d) => [d.demand_id, d.province_id]));
  const name = (id) => site.provinces.find((p) => p.province_id === id).name_fr;

  const provinceBlock = (res) => Object.fromEntries(res.province.map((r) => [r.province_id, {
    annual: round(r.hours_per_day, 2), worst: round(r.worst_month_hours, 1), breakdown: round(r.breakdown_days_exposed, 1),
    monthly: res.monthly.find((m) => m.id === r.demand_id).ratio.map((v) => round(24 * v, 2)),
    noTap: Math.round(r.people_no_tap), severe: r.people_severe > 0,
  }]));
  const flowsOf = (res) => {
    const out = {};
    for (const m of res.monthly) {
      const kind = m.kind.startsWith('export') ? 'export' : m.kind;
      const to = kind === 'potable' ? provinceOf[m.id] : kind === 'irrigation' ? 'TADLA' : 'COAST';
      for (const src of [...BIG_DAMS, 'AQUIFER_TADLA']) {
        if (!m.from[src]) continue;
        const row = (out[`${src}|${to}|${kind}`] ??= Array(12).fill(0));
        for (const t of T12) row[t] += m.from[src][t];
      }
    }
    return out;
  };
  const localShare = (id) => {
    const links = P.demands.find((d) => d.province_id === id).links.filter((l) => !l.interconnect);
    return Math.round(100 * sum(links.filter((l) => !BIG_DAMS.includes(l.source_id)).map((l) => l.cap_mm3_yr)) / sum(links.map((l) => l.cap_mm3_yr)));
  };

  const pb = provinceBlock(base), ps = provinceBlock(sol), fb = flowsOf(base), fs = flowsOf(sol);
  const metric = (v, unit, dec) => (unit === 'k' ? thousands(v) : unit === '%' ? pct(v, dec) : `${num(v, dec)} ${unit === 'd' && lang() === 'fr' ? 'j' : unit}`);
  const active = Object.entries(P.levers).filter(([key, spec]) => levers[key] !== spec.default).map(([key, spec]) => {
    const vis = S.visuals[key], [mkey, mlabel, unit, dec, higher] = S.metrics[key];
    const before = base.summary[mkey], own = (singles[key] ?? sol).summary[mkey];
    return {
      key, icon: spec.icon, anchor: vis.anchor, title: bi(spec.title), valueLabel: lever(spec.fmt, levers[key]),
      component: bi(vis.component), location: bi(vis.location), build: bi(vis.build), metric: copy[mlabel],
      before: metric(before, unit, dec), own: metric(own, unit, dec), package: metric(sol.summary[mkey], unit, dec),
      improves: (own > before) === higher && Math.abs(own - before) > 1e-4,
    };
  });
  const months = P.monthLabels.map(bi), rain = Object.values(inp.precip);
  const ids = site.geojson.features.map((f) => f.properties.province_id);
  const data = {
    lang: lang(), copy, months, rainMonthly: T12.map((m) => round(sum(rain.map((v) => v[m])) / rain.length, 1)),
    worst: minBy(ids, (p) => pb[p].annual), replayYear: inp.year,
    tadla: { lon: S.tadla[0], lat: S.tadla[1] }, coast: { lon: S.coast[0], lat: S.coast[1] },
    cities: site.provinces.map((p) => ({ id: p.province_id, lat: p.lat, lon: p.lon })),
    provinces: site.geojson.features.map((f) => {
      const id = f.properties.province_id, p = site.provinces.find((x) => x.province_id === id);
      return {
        id, name: p.name_fr, capital: p.capital, lat: p.lat, lon: p.lon, geometry: f.geometry,
        population: P.demands.find((d) => d.province_id === id).population, localShare: localShare(id), before: pb[id], after: ps[id],
      };
    }),
    reservoirs: P.reservoirs.map((r, i) => {
      const node = site.ops.nodes.find((n) => n.node_id === P.nodeOf[r.res_id]);
      return {
        id: r.res_id, name: r.name, lat: node.lat, lon: node.lon, capacity: r.capacity_mm3, inRegion: r.res_id !== 'AL_MASSIRA',
        start: round(100 * base.storage[i].start / r.capacity_mm3, 1),
        before: base.storage[i].fill.map((v) => round(v, 1)), after: sol.storage[i].fill.map((v) => round(v, 1)),
      };
    }),
    flows: [...new Set([...Object.keys(fb), ...Object.keys(fs)])].sort().flatMap((key) => {
      const [source, destination, kind] = key.split('|'), zero = Array(12).fill(0);
      const before = fb[key] ?? zero, after = fs[key] ?? zero;
      return sum(before) + sum(after) < 1 ? [] : [{ source, destination, kind, before: before.map((v) => round(v, 2)), after: after.map((v) => round(v, 2)) }];
    }),
    levers: active,
    chapters: chapters({ site, inp, b: base.summary, s: sol.summary, pb, ps, active, singles, months, copy, ids, name, localShare }),
  };
  data.hash = JSON.stringify([data.lang, data.chapters, data.levers, data.reservoirs, data.flows, data.rainMonthly, pb, ps]);
  return data;
}

function chapters({ site, inp, b, s, pb, ps, active, singles, months, copy, ids, name, localShare }) {
  const P = site.planner, fr = lang() === 'fr';
  const t = (en, french) => (fr ? frenchSpaces(french) : en);
  const stat = (label, value, tone = '') => ({ label, value, tone });
  const people = (v) => (v < EPS_PEOPLE ? '0' : thousands(v));
  const tone = (before, after, higher, eps) => (Math.abs(after - before) <= eps ? '' : (after > before) === higher ? 'good' : 'warn');
  const join = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')}${fr ? ' et ' : ' and '}${a.at(-1)}`);
  const h1 = (v) => num(v, 1), mm3 = (v) => num(v);

  const pop = num(sum(P.demands.map((d) => d.population)) / 1e6, 2);
  const start = 100 * b.start_storage / sum(P.reservoirs.map((r) => r.capacity_mm3)), end = b.end_fill_pct;
  const rain = 100 + b.rain_anomaly_pct, inflow = 100 * b.inflow_total / P.inflowNormal, dry = rain < 90;
  const [, labelEn, labelFr] = YEAR_CLASS.find((c) => rain < c[0]);

  const basin = {
    id: 'basin', title: t("Morocco's water tower", "Le château d'eau du Maroc"),
    text: t(`Five provinces, ${pop} M people and three big dams. The Oum Er-Rbia rises near Khénifra, crosses the Tadla plain and reaches Al Massira, which also supplies Casablanca, Marrakech and the Doukkala.`,
      `Cinq provinces, ${pop} M d'habitants et trois grands barrages. L'Oum Er-Rbia naît près de Khénifra, traverse la plaine du Tadla et rejoint Al Massira, qui alimente aussi Casablanca, Marrakech et les Doukkala.`),
    stats: [stat(t('People', 'Habitants'), `${pop} M`), stat(t('Dams on 1 Sept', 'Barrages au 1er sept.'), pct(start), start < 30 ? 'warn' : '')],
  };

  let flow;
  if (inflow < 100 && inflow < rain - 10) {
    flow = t(`Rain reached ${pct(rain)} of normal, but rivers carried only ${pct(inflow)}: heat, dry soils and missing snow turned a ${pct(100 - rain)} rain deficit into a ${pct(100 - inflow)} river deficit.`,
      `La pluie a atteint ${pct(rain)} de la normale, mais les rivières seulement ${pct(inflow)} : chaleur, sols secs et neige absente ont transformé un déficit de pluie de ${pct(100 - rain)} en déficit d'écoulement de ${pct(100 - inflow)}.`);
  } else if (inflow < 100) {
    flow = t(`Rain reached ${pct(rain)} of normal and rivers carried ${pct(inflow)} of their normal flow.`, `La pluie a atteint ${pct(rain)} de la normale et les rivières ${pct(inflow)} de leur débit normal.`);
  } else {
    flow = t(`Rain reached ${pct(rain)} of normal and rivers ran at ${pct(inflow)} of their normal flow.`, `La pluie a atteint ${pct(rain)} de la normale et les rivières ont coulé à ${pct(inflow)} de leur débit normal.`);
  }
  let dams;
  if (end < start - 3) {
    dams = t(`Without new solutions, the dams fall from ${pct(start)} to ${pct(end)} by the end of August`, `Sans nouvelles solutions, les barrages passent de ${pct(start)} à ${pct(end)} fin août`)
      + (end < 15 ? t(', close to empty.', ', presque vides.') : '.');
  } else if (end > start + 3) {
    dams = t(`The dams refill from ${pct(start)} to ${pct(end)} by the end of August.`, `Les barrages remontent de ${pct(start)} à ${pct(end)} fin août.`);
  } else dams = t(`The dams hold at about ${pct(end)} over the year.`, `Les barrages se maintiennent autour de ${pct(end)} sur l'année.`);
  const year = {
    id: 'drought', title: `${inp.year - 1}-${String(inp.year % 100).padStart(2, '0')}${t(': ', ' : ')}${t(labelEn, labelFr)}`,
    text: `${flow} ${dams} ${t('Press play to follow it month by month.', "Lancez la lecture pour suivre l'année mois par mois.")}`,
    stats: [stat(t('Rain', 'Pluie'), pct(rain), rain < 85 ? 'warn' : ''), stat(t('River inflow', 'Apports'), pct(inflow), inflow < 70 ? 'warn' : ''),
      stat(t('Dams, Sept → Aug', 'Barrages, sept. → août'), `${num(start)} → ${pct(end)}`, tone(start, end, true, 3))],
  };

  const worst = minBy(ids, (p) => pb[p].annual), w = pb[worst], wn = name(worst), share = localShare(worst);
  const wm = minBy(T12, (m) => w.monthly[m]), month = bi(site.story.monthsFull[wm]), hours = t('h/day', 'h/j');
  let who, whoTitle;
  if (!w.severe && w.annual >= FRAGILE_H) {
    whoTitle = t(`${wn}: the most fragile`, `${wn} : la plus fragile`);
    who = t(`No province falls into severe rationing this year, but ${wn} stays the most fragile: ${h1(w.annual)} h of water a day on average, ${h1(w.worst)} h in ${month}.`,
      `Aucune province ne tombe en rationnement sévère cette année, mais ${wn} reste la plus fragile : ${h1(w.annual)} h d'eau par jour en moyenne, ${h1(w.worst)} h en ${month}.`);
  } else {
    whoTitle = t(`${wn}: where taps run dry first`, `${wn} : là où les robinets lâchent en premier`);
    who = t(`${wn} gets ${h1(w.annual)} h of water a day on average, and only ${h1(w.worst)} h in ${month}.`, `${wn} reçoit ${h1(w.annual)} h d'eau par jour en moyenne, et seulement ${h1(w.worst)} h en ${month}.`);
  }
  if (share >= 80) {
    who += t(` ${pct(share)} of its water comes from springs, wells and local intakes, not the big dams, so dam levels barely change its supply.`,
      ` ${pct(share)} de son eau vient de sources, puits et prises locales, pas des grands barrages : leur niveau change peu son approvisionnement.`);
  } else if (share >= 50) {
    who += t(` ${pct(share)} of its water comes from local springs, wells and intakes; the rest comes from the dams.`, ` ${pct(share)} de son eau vient de sources, puits et prises locales ; le reste vient des barrages.`);
  } else who += t(` ${pct(100 - share)} of its water comes from the dams, so dam levels matter here.`, ` ${pct(100 - share)} de son eau vient des barrages : leur niveau compte ici.`);
  if (w.worst < 22.5 && !dry) {
    who += t(` Even in a ${rain > 110 ? 'wet' : 'normal'} year, the ${month} demand peak exceeds what its sources and plants can deliver.`,
      ` Même en année ${rain > 110 ? 'humide' : 'normale'}, la pointe de ${month} dépasse ce que ses ressources et stations peuvent fournir.`);
  }
  if (w.breakdown >= 0.5) {
    who += t(` Residents on a single plant or pipeline also lose about ${h1(w.breakdown)} days a year to breakdowns.`,
      ` Les habitants dépendant d'une seule station ou conduite perdent aussi environ ${h1(w.breakdown)} jours par an en pannes.`);
  }
  const whoCh = {
    id: 'who', title: whoTitle, text: who,
    stats: [stat(t('Tap water', 'Eau au robinet'), `${h1(w.annual)} ${hours}`, w.annual < 22 ? 'warn' : ''),
      stat(t(`Worst month (${months[wm]})`, `Pire mois (${months[wm]})`), `${h1(w.worst)} ${hours}`, w.worst < 20 ? 'warn' : ''),
      stat(t('Local sources', 'Ressources locales'), pct(share))],
  };

  const rel = b.upstream_to_massira, irr = b.irrigation_pct, od = b.aquifer_overdraft;
  let flows = t("The dams feed towns, Tadla's farms and the cities downstream.", "Les barrages alimentent les villes, les fermes du Tadla et l'aval.");
  if (rel > 1) {
    flows += dry ? t(` Even in ${labelEn}, the upstream dams release ${mm3(rel)} Mm³ to Al Massira, which supplies the coastal cities.`,
      ` Même en ${labelFr.replace(/^une /, '')}, les barrages amont lâchent ${mm3(rel)} Mm³ vers Al Massira, qui alimente les villes côtières.`)
      : t(` The upstream dams pass ${mm3(rel)} Mm³ down to Al Massira and the coastal cities.`, ` Les barrages amont lâchent ${mm3(rel)} Mm³ vers Al Massira et les villes côtières.`);
  }
  if (irr < 60) {
    flows += t(` Tadla's farms get only ${pct(irr)} of their irrigation water: agriculture is cut first to protect drinking water.`,
      ` Les fermes du Tadla ne reçoivent que ${pct(irr)} de leur eau d'irrigation : l'agriculture est coupée en premier pour protéger l'eau potable.`);
  } else if (irr < 90) flows += t(` Tadla's farms get ${pct(irr)} of their irrigation water.`, ` Les fermes du Tadla reçoivent ${pct(irr)} de leur eau d'irrigation.`);
  else flows += t(` Tadla's farms get almost all their irrigation water (${pct(irr)}).`, ` Les fermes du Tadla reçoivent presque toute leur eau d'irrigation (${pct(irr)}).`);
  flows += od > 1 ? t(` The Tadla aquifer is pumped ${mm3(od)} Mm³ beyond its recharge.`, ` La nappe du Tadla est pompée ${mm3(od)} Mm³ au-delà de sa recharge.`)
    : t(" Pumping stays within the aquifer's recharge this year.", ' Le pompage reste dans la limite de la recharge de la nappe cette année.');
  const flowsCh = {
    id: 'flows', title: t('Where the water goes', "Où va l'eau"), text: flows,
    stats: [stat(t('Released downstream', "Lâchers vers l'aval"), `${mm3(rel)} Mm³`), stat(t('Irrigation served', 'Irrigation servie'), pct(irr), irr < 70 ? 'warn' : ''),
      stat(t('Over-pumping', 'Surexploitation'), `${mm3(od)} Mm³`, od > 1 ? 'warn' : '')],
  };

  const n = active.length;
  let planCh, changeCh;
  if (!n) {
    planCh = {
      id: 'plan', title: t('Your plan', 'Votre plan'), stats: [stat('Solutions', '0')],
      text: t('No solutions switched on yet. Use the sliders above, or try a full package.', "Aucune solution activée pour l'instant. Utilisez les curseurs ci-dessus ou essayez un plan complet."),
    };
    changeCh = { id: 'change', title: t('What changes for people', 'Ce qui change pour les habitants'), text: copy.no_levers_card, stats: [] };
  } else {
    const short = (a) => a.title.split(' (')[0];
    const working = active.filter((a) => a.improves), idle = active.filter((a) => !a.improves).map(short);
    const gain = (a) => (singles[a.key] ? round(singles[a.key].summary.avg_hours_per_day, 1) - round(b.avg_hours_per_day, 1) : -Infinity);
    const best = active.reduce((x, y) => (gain(y) > gain(x) ? y : x));
    let plan = t('Each solution is built on the map, with its own effect when used alone.', "Chaque solution est construite sur la carte, avec son effet propre lorsqu'elle est seule.");
    if (gain(best) > EPS_H) {
      plan += t(` Biggest gain in tap water on its own: ${short(best)} (+${h1(gain(best))} h/day).`, ` Plus grand gain d'eau au robinet à elle seule : ${short(best)} (+${h1(gain(best))} h/jour).`);
    } else {
      plan += n === 1 ? t(" It doesn't add tap-water hours on its own this year.", " Elle n'ajoute pas d'heures d'eau au robinet cette année.")
        : t(' None of them adds tap-water hours on its own this year.', " Aucune n'ajoute à elle seule d'heures d'eau au robinet cette année.");
    }
    if (idle.length) {
      plan += n > 1 ? t(` No measurable effect alone this year: ${join(idle)}.`, ` Sans effet mesurable seule cette année : ${join(idle)}.`)
        : t(' On its own it has no measurable effect this year.', " Seule, elle n'a pas d'effet mesurable cette année.");
    }
    const plural = n > 1 ? 's' : '';
    planCh = {
      id: 'plan', title: t(`Your plan: ${n} solution${plural}`, `Votre plan : ${n} solution${plural}`), text: plan,
      stats: [stat('Solutions', String(n)), stat(t('Work on their own', 'Efficaces seules'), `${working.length}/${n}`, working.length === n ? 'good' : working.length ? '' : 'warn')],
    };

    const hb = round(b.avg_hours_per_day, 1), hs = round(s.avg_hours_per_day, 1), parts = []; // compare what is displayed
    if (ids.every((p) => ps[p].annual >= 23.9)) {
      parts.push(t(`Every province now gets close to 24 h of water a day (regional average ${h1(hb)} → ${h1(hs)} h).`, `Toutes les provinces reçoivent désormais près de 24 h d'eau par jour (moyenne régionale ${h1(hb)} → ${h1(hs)} h).`));
    } else if (hs > hb + EPS_H) {
      const wa = minBy(ids, (p) => ps[p].annual);
      parts.push(t(`Tap water rises from ${h1(hb)} to ${h1(hs)} h/day on average; ${name(wa)} still has the least (${h1(ps[wa].annual)} h).`,
        `L'eau au robinet passe de ${h1(hb)} à ${h1(hs)} h/jour en moyenne ; ${name(wa)} reste la moins servie (${h1(ps[wa].annual)} h).`));
    } else if (hs < hb - EPS_H) parts.push(t(`Tap water falls from ${h1(hb)} to ${h1(hs)} h/day on average.`, `L'eau au robinet baisse de ${h1(hb)} à ${h1(hs)} h/jour en moyenne.`));
    else parts.push(t(`Tap water doesn't change (${h1(hs)} h/day on average).`, `L'eau au robinet ne change pas (${h1(hs)} h/jour en moyenne).`));

    const losers = P.demands.map((d) => d.province_id).filter((p) => round(ps[p].annual, 1) < round(pb[p].annual, 1)).map(name);
    if (losers.length) {
      parts.push(active.some((a) => a.key === 'rural_connection_pct')
        ? t(`Trade-off: new rural connections draw on the same springs and wells, so hours fall in ${join(losers)}.`, `Contrepartie : les nouveaux branchements ruraux puisent dans les mêmes sources et puits, et les heures baissent à ${join(losers)}.`)
        : t(`Hours fall in ${join(losers)}.`, `Les heures baissent à ${join(losers)}.`));
    }
    const sb = b.people_severe, ss = s.people_severe;
    if (sb < EPS_PEOPLE && ss < EPS_PEOPLE) parts.push(t('No one faces severe rationing, with or without the plan.', 'Personne ne subit de rationnement sévère, avec ou sans plan.'));
    else if (ss < sb - EPS_PEOPLE) parts.push(t(`${people(sb - ss)} fewer residents face severe rationing (a month below 18 h/day).`, `${people(sb - ss)} habitants de moins subissent un rationnement sévère (un mois sous 18 h/jour).`));
    else if (ss > sb + EPS_PEOPLE) parts.push(t(`${people(ss - sb)} more residents face severe rationing.`, `${people(ss - sb)} habitants de plus subissent un rationnement sévère.`));
    else parts.push(t(`${people(ss)} residents still face severe rationing in at least one month.`, `${people(ss)} habitants subissent encore un rationnement sévère au moins un mois.`));

    const homes = [], tap = b.people_no_tap - s.people_no_tap, single = b.people_exposed - s.people_exposed;
    if (tap > EPS_PEOPLE) homes.push(t(`${people(tap)} more residents get a tap at home`, `${people(tap)} habitants de plus ont un robinet chez eux`));
    if (single > EPS_PEOPLE) homes.push(t(`${people(single)} fewer depend on a single plant or pipeline`, `${people(single)} de moins dépendent d'une seule station ou conduite`));
    if (homes.length) parts.push(`${join(homes)}.`);
    const also = [];
    if (s.breakdown_days_exposed < b.breakdown_days_exposed - 0.05) {
      also.push(t(`breakdown cuts ${h1(b.breakdown_days_exposed)} → ${h1(s.breakdown_days_exposed)} days/yr`, `pannes ${h1(b.breakdown_days_exposed)} → ${h1(s.breakdown_days_exposed)} jours/an`));
    }
    if (Math.abs(s.irrigation_pct - b.irrigation_pct) >= 1) also.push(t(`Tadla irrigation ${pct(b.irrigation_pct)} → ${pct(s.irrigation_pct)}`, `irrigation du Tadla ${pct(b.irrigation_pct)} → ${pct(s.irrigation_pct)}`));
    if (Math.abs(s.aquifer_overdraft - b.aquifer_overdraft) >= 1) also.push(t(`aquifer over-pumping ${mm3(b.aquifer_overdraft)} → ${mm3(s.aquifer_overdraft)} Mm³`, `surexploitation de la nappe ${mm3(b.aquifer_overdraft)} → ${mm3(s.aquifer_overdraft)} Mm³`));
    if (also.length) parts.push(`${t('Also: ', 'Aussi : ')}${also.join(', ')}.`);
    const kept = b.upstream_to_massira - s.upstream_to_massira;
    if (kept >= 1 && Math.abs(hs - hb) <= EPS_H) {
      parts.push(t(`The upstream dams keep ${mm3(kept)} Mm³ instead of releasing it downstream, but the towns that run short don't draw on those dams, so their taps don't change.`,
        `Les barrages amont gardent ${mm3(kept)} Mm³ au lieu de les lâcher vers l'aval, mais les villes en manque ne puisent pas dans ces barrages : leurs robinets ne changent pas.`));
    }
    changeCh = {
      id: 'change', title: t('What changes for people', 'Ce qui change pour les habitants'), text: parts.join(' '),
      stats: [stat(t('h/day', 'h/jour'), `${h1(hb)} → ${h1(hs)}`, tone(hb, hs, true, EPS_H)),
        stat(t('Severe rationing', 'Rationnement sévère'), `${people(sb)} → ${people(ss)}`, tone(sb, ss, false, EPS_PEOPLE)),
        stat(t('Without a tap', 'Sans robinet'), `${people(b.people_no_tap)} → ${people(s.people_no_tap)}`, tone(b.people_no_tap, s.people_no_tap, false, EPS_PEOPLE))],
    };
  }
  const explore = {
    id: 'explore', title: t('Explore freely', 'Explorez librement'), stats: [],
    text: t('Compare before and after, scrub through the months, hover the dams and click a province for its numbers.', 'Comparez avant/après, parcourez les mois, survolez les barrages et cliquez une province pour ses chiffres.'),
  };
  return [basin, year, whoCh, flowsCh, planCh, changeCh, explore];
}
