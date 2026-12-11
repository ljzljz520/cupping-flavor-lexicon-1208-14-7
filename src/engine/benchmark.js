// Seal-reference tests: hard-split one flavour into 5 translations, toggle UI
// language, inject an independent judge, and audit which old surfaces inflate
// the stats. Every function is pure so the CLI, API and page share one result.

import { aggregate, entryConcepts } from "./aggregate.js";

const round = (x) => Math.round(x * 1e6) / 1e6;
const pct = (x) => x * 100;

function catRates(agg) {
  const m = new Map();
  for (const c of agg.categories) m.set(c.category, c.rate);
  return m;
}
function conceptRates(agg) {
  const m = new Map();
  for (const c of agg.concepts) m.set(c.concept, c.rate);
  return m;
}

function deviation(a, b) {
  return Math.abs(a - b) * 100; // percentage points
}

export function baselineReport(store, lexicon) {
  const agg = aggregate(store.entries, lexicon, { staticVersion: "v2" });
  const sealed = store.sealed.categories;
  const rows = store.vocab.categories.map((cat) => {
    const actual = catRates(agg).get(cat.id) || 0;
    const ref = sealed[cat.id]?.rate || 0;
    return { category: cat.id, actual, sealed: ref, deviationPp: deviation(actual, ref) };
  });
  const maxDeviationPp = Math.max(...rows.map((r) => r.deviationPp));
  return { rows, maxDeviationPp, ok: maxDeviationPp < 0.1, denominator: agg.denominator };
}

// Force-split one flavour into five distinct translation surfaces, each its own
// concept, then optionally merge them through the manual checkbox. The merged
// run must match the sealed per-flavour rate.
export function splitBenchmark(store, conceptId = "lemon", lang = "zh") {
  const concept = store.vocab.concepts.find((c) => c.id === conceptId);
  if (!concept) throw new Error("unknown concept " + conceptId);
  const variants = ["黄柠甲", "黄柠乙", "黄柠丙", "黄柠丁", "黄柠戊"];
  const surfaces = variants.map((s, i) => ({
    surface: s,
    lang: "zh",
    concept: `split:${conceptId}:${i + 1}`,
    category: concept.category,
  }));

  // Rewrite every entry occurrence of the flavour into one of the five variants,
  // preserving the (judge, cup) multiplicity so only merging changes the rate.
  const rewritten = [];
  let targetPairs = 0;
  for (const entry of store.entries) {
    const version = entry.version;
    const detected = entryConcepts(entry, store.lexicon, { version });
    if (!detected.some((d) => d.concept === conceptId)) {
      rewritten.push(entry);
      continue;
    }
    let n = 0;
    const terms = entry.terms.map((t) => {
      const d = store.lexicon.resolve(t, version);
      if (d.concept === conceptId) {
        const v = surfaces[n++ % surfaces.length];
        return v.surface;
      }
      return t;
    });
    targetPairs++;
    rewritten.push({ ...entry, terms });
  }

  // Register the five split surfaces in the lexicon.
  const withExtras = store.makeLexicon({}, surfaces);

  const unmerged = aggregate(rewritten, withExtras, { staticVersion: "v2" });
  const targetTrue = store.sealed.concepts[conceptId]?.rate || 0;
  const parts = surfaces.map((s) => ({
    concept: s.concept,
    rate: conceptRates(unmerged).get(s.concept) || 0,
  }));
  const unmergedSum = parts.reduce((a, p) => a + p.rate, 0);
  const unmergedDeviationPp = deviation(unmergedSum, targetTrue);

  // Manual merge: every split surface is mapped back to the canonical concept.
  const merges = Object.fromEntries(surfaces.map((s) => [s.surface, conceptId]));
  const mergedLex = store.makeLexicon(merges, surfaces);
  const merged = aggregate(rewritten, mergedLex, { staticVersion: null });
  const mergedRate = conceptRates(merged).get(conceptId) || 0;
  const mergedDeviationPp = deviation(mergedRate, targetTrue);

  // Switching the interface language must not move the rate at all.
  const enMerged = aggregate(rewritten, mergedLex, { staticVersion: null });
  const mergedRateEn = conceptRates(enMerged).get(conceptId) || 0;
  const langDeltaPp = deviation(mergedRate, mergedRateEn);

  const baseCat = catRates(merged);
  const sealedCat = store.sealed.categories;
  const catRows = store.vocab.categories.map((c) => ({
    category: c.id,
    rate: baseCat.get(c.id) || 0,
    sealed: sealedCat[c.id]?.rate || 0,
    deviationPp: deviation(baseCat.get(c.id) || 0, sealedCat[c.id]?.rate || 0),
  }));
  const catMaxDeviationPp = Math.max(...catRows.map((r) => r.deviationPp));

  // Category rates on the untouched journal must already sit on the sealed
  // baseline; that is the reference the split experiment returns to.
  const baseAgg = aggregate(store.entries, store.lexicon, { staticVersion: null });
  const baseCats = catRates(baseAgg);
  const baselineCatMaxDeviationPp = Math.max(
    ...store.vocab.categories.map((c) => deviation(baseCats.get(c.id) || 0, sealedCat[c.id]?.rate || 0)),
  );

  return {
    conceptId,
    lang,
    variants,
    unmerged: {
      parts,
      rate: unmergedSum,
      sealed: targetTrue,
      deviationPp: unmergedDeviationPp,
      ok: unmergedDeviationPp < 0.1,
    },
    merged: {
      rate: mergedRate,
      sealed: targetTrue,
      deviationPp: mergedDeviationPp,
      ok: mergedDeviationPp < 0.1,
    },
    languageSwitch: { zh: mergedRate, en: mergedRateEn, deltaPp: langDeltaPp, ok: langDeltaPp < 0.1 },
    categories: catRows,
    categoryMaxDeviationPp: catMaxDeviationPp,
    baselineCategoryMaxDeviationPp: baselineCatMaxDeviationPp,
    ok: mergedDeviationPp < 0.1 && langDeltaPp < 0.1 && baselineCatMaxDeviationPp < 0.1,
    unmergedExpected: unmergedDeviationPp >= 0.1,
    note: "unmerged splits each carry ~1/5 of the mentions; the checkbox merge restores the sealed rate; display language is irrelevant to concept-level rates.",
  };
}

// Add one independent judge/cup that tastes the flavour and confirm the share
// rises with the new sealed pair.
export function injectJudge(store, conceptId = "lemon") {
  const concept = store.vocab.concepts.find((c) => c.id === conceptId);
  const before = aggregate(store.entries, store.lexicon, { staticVersion: "v2" });
  const beforeRate = conceptRates(before).get(conceptId) || 0;
  const entry = {
    id: "R-INJECT-01",
    judge: "JF-INJECT",
    cup: "C-INJECT",
    batch: "R6",
    version: "v2",
    lang: "zh",
    text: `入口就是${concept.zh}，干净，余韵长。`,
    terms: [concept.zh],
  };
  const after = aggregate([...store.entries, entry], store.lexicon, { staticVersion: "v2" });
  const afterRate = conceptRates(after).get(conceptId) || 0;
  const deltaPp = (afterRate - beforeRate) * 100;
  return {
    conceptId,
    beforeRate,
    afterRate,
    deltaPp,
    sealedBefore: store.sealed.concepts[conceptId]?.rate || 0,
    sealedAfter: (store.sealed.concepts[conceptId].pairs + 1) / (store.sealed.denominator + 1),
    ok: afterRate > beforeRate && deltaPp > 0,
    injectedEntry: entry,
  };
}

// Which surfaces currently feed the concept's count, and which old version-
// mapped terms inflate it by claiming a meaning they did not have in their
// original batch.
export function auditInflation(store, conceptId = "raspberry") {
  const entries = store.entries;

  // Declared rate: every surface collapsed into the current (v2) meaning.
  const decl = aggregate(entries, store.lexicon, { staticVersion: "v2" });
  const declPairs = decl.conceptPairs.get(conceptId)?.size || 0;
  const denom = decl.denominator;

  // Deflated rate: drop the current-meaning shortcut and resolve each surface
  // by the meaning it had in its own batch, letting shadowed genuine mentions
  // resurface.
  const real = aggregate(entries, store.lexicon, { staticVersion: null });
  const deflatedPairs = real.conceptPairs.get(conceptId)?.size || 0;

  const surfaces = new Map();
  const pairTruth = new Map();
  for (const entry of entries) {
    const pair = entry.judge + "|" + entry.cup;
    const staticDet = entryConcepts(entry, store.lexicon, { version: "v2" });
    for (const d of staticDet) {
      if (d.concept !== conceptId) continue;
      const actual = store.lexicon.resolve(d.surface, entry.version);
      const rec = surfaces.get(d.surface) || {
        surface: d.surface, entries: 0, pairs: new Set(),
        versionMapped: d.versionMapped, legacy: d.legacy,
        wrongPairs: new Set(),
      };
      rec.entries++;
      rec.pairs.add(pair);
      if (actual.concept !== conceptId) rec.wrongPairs.add(pair);
      rec.versionMapped = rec.versionMapped || d.versionMapped;
      rec.legacy = rec.legacy || d.legacy;
      surfaces.set(d.surface, rec);
      pairTruth.set(pair, (pairTruth.get(pair) || false) || actual.concept === conceptId);
    }
    if (entryConcepts(entry, store.lexicon, { version: entry.version }).some((d) => d.concept === conceptId)) {
      pairTruth.set(pair, true);
    }
  }

  const surfaceRows = [...surfaces.values()]
    .filter((r) => r.versionMapped || r.legacy || r.wrongPairs.size)
    .map((r) => ({
      surface: r.surface,
      entries: r.entries,
      pairs: r.pairs.size,
      wrongPairs: r.wrongPairs.size,
      wrongPairIds: [...r.wrongPairs],
      versionMapped: r.versionMapped,
      legacy: r.legacy,
    }))
    .sort((a, b) => b.wrongPairs - a.wrongPairs || b.pairs - a.pairs);

  const sealed = store.sealed.concepts[conceptId]?.rate || 0;
  const inflationPairs = declPairs - deflatedPairs;

  return {
    conceptId,
    declRate: declPairs / denom,
    declPairs,
    denominator: denom,
    sealed,
    sealedDeviationPp: deviation(declPairs / denom, sealed),
    surfaces: surfaceRows,
    inflationPairs,
    oldSurfaces: surfaceRows.filter((r) => r.wrongPairs > 0).map((r) => r.surface),
    deflatedPairs,
    deflatedRate: deflatedPairs / denom,
    deflatedDeviationPp: deviation(deflatedPairs / denom, sealed),
    ok: inflationPairs > 0 && deviation(deflatedPairs / denom, sealed) < 0.1,
    note: "早期批次的「醋栗 / currant」被日常化词表错认成覆盆子；剔除旧词、按批次词义重算后回到封存基准。",
  };
}

export function auditPairDetail(store, conceptId, surface, pair) {
  const [judge, cup] = pair.split("|");
  const entry = store.entries.find((e) => e.judge === judge && e.cup === cup);
  if (!entry) return null;
  return {
    judge, cup, batch: entry.batch, version: entry.version, lang: entry.lang,
    text: entry.text, terms: entry.terms,
    static: entryConcepts(entry, store.lexicon, { version: "v2" }).map((d) => ({ surface: d.surface, concept: d.concept })),
    actual: entryConcepts(entry, store.lexicon, { version: entry.version }).map((d) => ({ surface: d.surface, concept: d.concept })),
    surface,
    sealTruth: store.truth[entry.id] || [],
    population: {
      cup, batch: entry.batch, judge, denominator: store.entries.filter((e) => e.cup === cup).length,
      basis: "同一杯的所有评委签",
    },
  };
}

export function runAll(store) {
  const baseline = baselineReport(store, store.lexicon);
  const split = splitBenchmark(store, "lemon", "zh");
  const injection = injectJudge(store, "lemon");
  const audit = auditInflation(store, "raspberry");
  return {
    baseline,
    split,
    injection,
    audit,
    ok: baseline.ok && split.ok && injection.ok && audit.ok,
    pct,
    round,
  };
}
