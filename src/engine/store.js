// Shared store: loads data, exposes lexicon factories and ledger views.

import fs from "node:fs";
import path from "node:path";
import { buildLexicon, SPLIT, conceptDisplay } from "./lexicon.js";
import { aggregate, entryConcepts } from "./aggregate.js";

function readJson(base, name) {
  return JSON.parse(fs.readFileSync(path.join(base, name), "utf8"));
}

export function loadStore(baseDir = "src/data") {
  const base = path.resolve(baseDir);
  const vocab = readJson(base, "vocabulary.json");
  const judges = readJson(base, "judges.json");
  const cups = readJson(base, "cups.json");
  const entries = readJson(base, "entries.json");
  const truth = readJson(base, "truth.json");
  const sealed = readJson(base, "sealed.json");
  const ledgerConfig = readJson(base, "ledger.json");

  const batchVersion = vocab.batchVersion;
  for (const e of entries) e.version = batchVersion[e.batch];

  const judgeById = new Map(judges.map((j) => [j.id, j]));
  const cupById = new Map(cups.map((c) => [c.id, c]));
  const batchById = new Map(vocab.batches.map((b) => [b.id, b]));

  const makeLexicon = (manualMerges = {}, extras = [], opts = {}) =>
    buildLexicon(vocab, manualMerges, extras, opts);

  const lexicon = makeLexicon({});

  const store = {
    vocab, judges, cups, entries, truth, sealed, ledgerConfig,
    batchVersion, judgeById, cupById, batchById, makeLexicon, lexicon,
    conceptDisplay: (cid, lang) => conceptDisplay(vocab, cid, lang),
    SPLIT,
  };
  return store;
}

const round = (x) => Math.round(x * 1e6) / 1e6;

// ---- Migration ledger: fixed-cup baseline, split by early/late batch ----
// Each cell reports the old-term share, whether the term's meaning changed
// between batches, and the true detection attributable to the concept.
// A cell carries the exact comparable population so the UI can restore it.

export function migrationLedger(store, lang = "zh") {
  const fixed = new Set(store.ledgerConfig.fixedCups);
  const terms = store.ledgerConfig.terms;
  const earlyBatches = new Set(store.ledgerConfig.earlyBatches);
  const lateBatches = new Set(store.ledgerConfig.lateBatches);

  const rows = [];
  const cells = new Map();

  for (const surface of terms) {
    const row = { surface, lang: /[㐀-鿿]/.test(surface) ? "zh" : "en", cells: [] };
    for (const period of ["early", "late"]) {
      const batches = period === "early" ? earlyBatches : lateBatches;
      const entries = store.entries.filter((e) => fixed.has(e.cup) && batches.has(e.batch));
      const pairs = new Set(entries.map((e) => e.judge + "|" + e.cup));
      const denom = pairs.size;

      const realConcept = store.lexicon.resolve(surface, period === "early" ? "v1" : "v2").concept;
      const v2concept = store.lexicon.resolve(surface, "v2").concept;
      const v1concept = store.lexicon.resolve(surface, "v1").concept;

      // Same denominator for both sides: (judge, cup) pairs in fixed cups.
      // declaredPairs = pairs where today's v2 lexicon folds this surface into
      // its v2 concept. truthPairs = pairs where this surface appears AND the
      // sealed truth says the entry actually carried that concept. For a stable
      // alias the two coincide; for a term whose meaning changed they diverge.
      const declaredPairs = new Set();
      const truthPairs = new Set();
      let surfaceOccurrences = 0;
      for (const e of entries) {
        const pair = e.judge + "|" + e.cup;
        const occurrences = e.terms.filter((t) => t === surface).length;
        if (occurrences === 0) continue;
        surfaceOccurrences += occurrences;
        if (v2concept && !v2concept.startsWith("own:")) declaredPairs.add(pair);
        const truth = store.truth[e.id] || [];
        if (v2concept && truth.includes(v2concept)) truthPairs.add(pair);
      }

      const share = denom ? declaredPairs.size / denom : 0;
      const trueRate = denom ? truthPairs.size / denom : 0;
      const shareDeviationPp = Math.abs(share - trueRate) * 100;
      const annotated = surfaceOccurrences > 0 && shareDeviationPp >= 0.1;

      const semanticChange = v1concept !== v2concept;
      const v1attested = store.entries.some((e) =>
        e.terms.includes(surface) && (store.truth[e.id] || []).includes(v1concept));
      const v2attested = store.entries.some((e) =>
        e.terms.includes(surface) && (store.truth[e.id] || []).includes(v2concept));
      const attestedBoth = semanticChange && v1attested && v2attested;

      const comparablePopulation = {
        cupScope: "fixed-ledger",
        cups: [...fixed].filter((c) => batches.has(store.cupById.get(c)?.batch)),
        batches: [...batches],
        judges: [...new Set(entries.map((e) => e.judge))],
        denominator: denom,
        basis: "journal",
      };

      const cell = {
        surface, period, share, trueRate, denom,
        declaredPairs: declaredPairs.size,
        truthPairs: truthPairs.size,
        surfaceOccurrences,
        concept: v2concept,
        conceptZh: store.conceptDisplay(v2concept, "zh"),
        conceptEn: store.conceptDisplay(v2concept, "en"),
        actualConcept: realConcept,
        actualConceptZh: store.conceptDisplay(realConcept, "zh"),
        actualConceptEn: store.conceptDisplay(realConcept, "en"),
        semanticChange,
        attestedBoth,
        semanticNote: semanticChange
          ? `${surface}: v1=${store.conceptDisplay(v1concept, lang)} / v2=${store.conceptDisplay(v2concept, lang)}`
          : "",
        annotated,
        shareDeviationPp,
        bases: { shareBase: "today's v2 lexicon, fixed-cup pairs", trueBase: "sealed truth, same pairs" },
        population: comparablePopulation,
      };

      cells.set(surface + "|" + period, cell);
      row.cells.push(cell);
    }
    rows.push(row);
  }

  return { rows, fixedCups: [...fixed], earlyBatches: [...earlyBatches], lateBatches: [...lateBatches] };
}

export function ledgerCellPopulation(store, surface, period) {
  const ledger = migrationLedger(store, "zh");
  for (const row of ledger.rows) {
    if (row.surface !== surface) continue;
    for (const cell of row.cells) if (cell.period === period) return cell.population;
  }
  return null;
}

// ---- Rescan: active re-scan of the same remark uses the judge's preference ----
// For each entry, produce per-judge preferred category frequencies observed in
// the active remark set; a rerun weights the rescan population accordingly.

export function rescanPreference(store, lang = "zh") {
  const perJudge = new Map();
  for (const entry of store.entries) {
    const detected = entryConcepts(entry, store.lexicon, { version: "v2" });
    const rec = perJudge.get(entry.judge) || { judge: entry.judge, cups: new Set(), cats: new Map(), concepts: new Map(), terms: 0 };
    rec.cups.add(entry.cup);
    rec.terms += detected.length;
    for (const d of detected) {
      rec.cats.set(d.category, (rec.cats.get(d.category) || 0) + 1);
      rec.concepts.set(d.concept, (rec.concepts.get(d.concept) || 0) + 1);
    }
    perJudge.set(entry.judge, rec);
  }

  const catNames = store.vocab.categories;
  const judges = store.judges.map((j) => {
    const rec = perJudge.get(j.id) || { cups: new Set(), cats: new Map(), concepts: new Map(), terms: 0 };
    const cats = catNames.map((c) => ({
      category: c.id,
      zh: c.zh,
      en: c.en,
      count: rec.cats.get(c.id) || 0,
      share: rec.terms ? (rec.cats.get(c.id) || 0) / rec.terms : 0,
    })).sort((a, b) => b.share - a.share);
    const top = cats[0] || null;
    return {
      judge: j.id,
      zh: j.zh,
      en: j.en,
      cups: rec.cups.size,
      terms: rec.terms,
      biasCategory: j.biasCategory,
      top,
      aligned: top && top.category === j.biasCategory,
      cats,
    };
  });

  const active = new Set(store.judges.map((j) => j.id));
  const byCat = new Map();
  for (const entry of store.entries) {
    if (!active.has(entry.judge)) continue;
    const prefs = perJudge.get(entry.judge);
    const detected = entryConcepts(entry, store.lexicon, { version: "v2" });
    for (const d of detected) {
      // Preference weighting: the judge's own observed category share.
      const w = prefs.terms ? (prefs.cats.get(d.category) || 0) / prefs.terms : 0;
      const cur = byCat.get(d.category) || { weight: 0, raw: 0 };
      cur.raw++;
      cur.weight += w;
      byCat.set(d.category, cur);
    }
  }
  const preference = catNames.map((c) => {
    const v = byCat.get(c.id) || { weight: 0, raw: 0 };
    return { category: c.id, zh: c.zh, en: c.en, raw: v.raw, preferenceWeight: round(v.weight) };
  });

  return { judges, preference, activeJudges: active.size, note: "主动重扫同一评语，按每位评委在该评语集内的偏好加权。" };
}

export function ledgerConsistency(store) {
  const ledger = migrationLedger(store);
  const anomalies = [];
  for (const row of ledger.rows) {
    for (const cell of row.cells) {
      if (cell.annotated) anomalies.push({
        surface: cell.surface, period: cell.period, share: cell.share,
        trueRate: cell.trueRate, concept: cell.concept, semanticChange: cell.semanticChange,
        deviationPp: Math.abs(cell.share - cell.trueRate) * 100,
      });
    }
  }
  const fixedSeen = new Set(store.entries.filter((e) => store.ledgerConfig.fixedCups.includes(e.cup)).map((e) => e.judge + "|" + e.cup));
  return {
    anomalies,
    fixedPairs: fixedSeen.size,
    ok: anomalies.length > 0,
    note: "异常格可还原其可比人群（固定杯、批次、评委、分母）。",
  };
}
