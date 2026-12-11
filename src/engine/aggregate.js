// Core aggregation with the hard dedup rule:
// one judge mentioning two synonyms of the same concept in one cup counts once;
// a different judge mentioning the same concept in the same cup counts again.
// The unit is the (judge, cup, concept) triple.

const CJK = /[㐀-鿿]/;

function isCjk(s) {
  return CJK.test(s);
}

export function normalizeTerm(t) {
  return String(t).trim().toLowerCase().replace(/　/g, " ");
}

// Match surfaces inside a free-text remark. Latin terms are matched on word
// boundaries; CJK terms are matched literally. Longer surfaces win (so
// "dark chocolate" is not also counted as "chocolate").
export function matchSurfaces(text, lexicon, lang, version, extraSurfaceCandidates = []) {
  const source = normalizeTerm(text);
  const found = [];
  const candidates = [];
  for (const [surface] of lexicon.surfaces) {
    if (!surface) continue;
    const surfaceLang = isCjk(surface) ? "zh" : "en";
    if (surfaceLang !== lang) continue;
    candidates.push(surface);
  }
  for (const s of extraSurfaceCandidates) {
    const surfaceLang = isCjk(s) ? "zh" : "en";
    if (surfaceLang === lang && !candidates.includes(s)) candidates.push(s);
  }
  candidates.sort((a, b) => b.length - a.length);
  let working = source;
  for (const surface of candidates) {
    const needle = surface.toLowerCase();
    if (!needle) continue;
    if (lang === "zh") {
      if (working.includes(needle)) {
        found.push(surface);
        working = working.split(needle).join(" ");
      }
    } else {
      let idx = working.indexOf(needle);
      while (idx !== -1) {
        const before = idx === 0 ? " " : working[idx - 1];
        const after = idx + needle.length >= working.length ? " " : working[idx + needle.length];
        if (/[^a-z0-9]/.test(before) && /[^a-z0-9]/.test(after)) {
          found.push(surface);
          working = working.slice(0, idx) + " ".repeat(needle.length) + working.slice(idx + needle.length);
        }
        idx = working.indexOf(needle, idx + needle.length);
      }
    }
  }
  return found;
}

export function entryConcepts(entry, lexicon, opts = {}) {
  const version = opts.version || entry.version || null;
  const terms = entry.terms && entry.terms.length
    ? entry.terms
    : matchSurfaces(entry.text, lexicon, entry.lang, version);
  const concepts = [];
  const seen = new Set();
  for (const surface of terms) {
    const r = lexicon.resolve(surface, version);
    if (seen.has(r.concept)) continue; // same-judge duplicate collapses here
    seen.add(r.concept);
    concepts.push({ surface, ...r });
  }
  return concepts;
}

// Returns { denominator, concepts, categories, distinctCount, termCount }.
// opts.version: "v1"/"v2"/null(auto per entry); opts.staticVersion forces one side.
export function aggregate(entries, lexicon, opts = {}) {
  const pairs = new Set();
  const conceptPairs = new Map();
  const catPairs = new Map();
  const conceptTerms = new Map();
  const hits = new Map();
  const byJudges = new Map();
  let termCount = 0;

  for (const entry of entries) {
    const version = opts.staticVersion || entryVersion(entry);
    pairs.add(entry.judge + "|" + entry.cup);
    if (!byJudges.has(entry.judge)) byJudges.set(entry.judge, new Set());
    byJudges.get(entry.judge).add(entry.cup);
    const concepts = entryConcepts(entry, lexicon, { version });
    for (const c of concepts) {
      const pairKey = entry.judge + "|" + entry.cup;
      if (!conceptPairs.has(c.concept)) conceptPairs.set(c.concept, new Set());
      conceptPairs.get(c.concept).add(pairKey);
      if (!catPairs.has(c.category)) catPairs.set(c.category, new Set());
      catPairs.get(c.category).add(pairKey);
      if (!conceptTerms.has(c.concept)) conceptTerms.set(c.concept, new Map());
      const tm = conceptTerms.get(c.concept);
      tm.set(c.surface, (tm.get(c.surface) || 0) + 1);
      hits.set(c.surface, (hits.get(c.surface) || 0) + 1);
      termCount++;
    }
  }

  const denominator = pairs.size;
  return {
    denominator,
    conceptPairs,
    catPairs,
    conceptTerms,
    hits,
    termCount,
    concepts: [...conceptPairs].map(([cid, set]) => ({
      concept: cid,
      category: lexicon.conceptCategory.get(cid) || "other",
      pairs: set.size,
      rate: denominator ? set.size / denominator : 0,
    })),
    categories: [...catPairs].map(([cat, set]) => ({
      category: cat,
      pairs: set.size,
      rate: denominator ? set.size / denominator : 0,
    })),
  };
}

function entryVersion(entry) {
  return entry.version || null;
}

export function pairsForConcept(entries, lexicon, conceptId, opts = {}) {
  const out = new Set();
  for (const entry of entries) {
    const version = opts.staticVersion || entryVersion(entry);
    for (const c of entryConcepts(entry, lexicon, { version })) {
      if (c.concept === conceptId) out.add(entry.judge + "|" + entry.cup);
    }
  }
  return out;
}

// Surfaces that currently resolve into the given concept, with their raw hit
// counts. Used by the "who inflated the share" audit view.
export function contributingSurfaces(entries, lexicon, conceptId, opts = {}) {
  const counts = new Map();
  for (const entry of entries) {
    const version = opts.staticVersion || entryVersion(entry);
    for (const c of entryConcepts(entry, lexicon, { version })) {
      if (c.concept !== conceptId) continue;
      const record = counts.get(c.surface) || { surface: c.surface, hits: 0, pairs: new Set(), categories: new Set(), versionMapped: c.versionMapped, legacy: c.legacy };
      record.hits++;
      record.pairs.add(entry.judge + "|" + entry.cup);
      counts.set(c.surface, record);
    }
  }
  return [...counts.values()].map((r) => ({
    surface: r.surface,
    hits: r.hits,
    pairs: r.pairs.size,
    versionMapped: r.versionMapped,
    legacy: r.legacy,
  })).sort((a, b) => b.pairs - a.pairs || b.hits - a.hits);
}
