// Teaching-card issuance inside the flavour-book migration.
//
// Old rounds let one judge describe a flavour through several aliases; the new
// book hardens the rule: a teaching card is enrolled only once the share of
// INDEPENDENT judges mentioning the flavour reaches the training threshold.
// The counting unit is therefore the distinct judge (the same judge using ten
// aliases still contributes one), keeping the journal's (judge, cup, concept)
// dedup rule.
//
// Translations whose attribution cannot be settled are parked in a pending
// registry instead of being force-merged into either candidate concept.

import { entryConcepts } from "./aggregate.js";

export const TRAINING_THRESHOLD = 0.15;
export const RATE_TOLERANCE_PP = 0.5;

// Surfaces whose v1/v2 attribution is genuinely contested. They stay pending
// ("待认") until a reviewer settles them; the engine never auto-merges them.
export const PENDING_SURFACES = [
  {
    surface: "加仑莓",
    lang: "zh",
    candidates: ["blackcurrant", "raspberry"],
    zh: "「加仑莓」译名归属未定：既像黑醋栗旧称，也被后期评委用来指覆盆子。",
    en: "Attribution of 加仑莓 is unsettled: it echoes the blackcurrant alias but later judges used it for raspberry.",
  },
  {
    surface: "cassis berry",
    lang: "en",
    candidates: ["blackcurrant", "raspberry"],
    zh: "「cassis berry」是 cassis 与 berry 的混成写法，归属待认。",
    en: "cassis berry blends cassis with berry; attribution pending.",
  },
];

export function pendingRegistry() {
  return new Map(PENDING_SURFACES.map((p) => [p.surface, p]));
}

const CJK = /[㐀-鿿]/;

export function cardIdForConcept(conceptId) {
  return "TC-" + conceptId;
}
export function cardIdForPending(surface) {
  return "TC-PEND-" + surface.replace(/\s+/g, "_");
}

// Distinct-judge mention geometry for one journal. Pending surfaces never
// contribute to a candidate concept; unrecognized surfaces are reported
// separately so callers can decide what to do with them.
export function judgeMentions(entries, lexicon, opts = {}) {
  const pending = opts.pending || pendingRegistry();
  const conceptJudges = new Map();
  const surfaceJudges = new Map();
  const pendingJudges = new Map();
  const unknownJudges = new Map();
  const allJudges = new Set();

  for (const entry of entries) {
    allJudges.add(entry.judge);
    const pendingHits = new Set();
    const knownConcepts = new Set();
    const seenSurfaces = new Set();

    for (const term of entry.terms || []) {
      if (pending.has(term)) {
        pendingHits.add(term);
        continue;
      }
      seenSurfaces.add(term);
    }

    for (const surface of seenSurfaces) {
      const resolved = lexicon.resolve(surface, entry.version);
      const concept = resolved.concept;
      if (concept.startsWith("own:") || concept.startsWith("split:")) {
        const rec = unknownJudges.get(surface) || { surface, judges: new Set() };
        rec.judges.add(entry.judge);
        unknownJudges.set(surface, rec);
        continue;
      }
      knownConcepts.add(concept);
      if (!surfaceJudges.has(concept)) surfaceJudges.set(concept, new Map());
      const sm = surfaceJudges.get(concept);
      const rec = sm.get(surface) || { surface, judges: new Set() };
      rec.judges.add(entry.judge);
      sm.set(surface, rec);
    }

    for (const concept of knownConcepts) {
      if (!conceptJudges.has(concept)) conceptJudges.set(concept, new Set());
      conceptJudges.get(concept).add(entry.judge);
    }
    for (const surface of pendingHits) {
      if (!pendingJudges.has(surface)) pendingJudges.set(surface, new Set());
      pendingJudges.get(surface).add(entry.judge);
    }
  }

  return { conceptJudges, surfaceJudges, pendingJudges, unknownJudges, allJudges };
}

// Issue teaching cards for one journal. Canonical concepts get an enrolled or
// below-threshold card; contested surfaces get pending cards.
export function issueTeachingCards(entries, lexicon, opts = {}) {
  const threshold = opts.threshold ?? TRAINING_THRESHOLD;
  const pending = opts.pending || pendingRegistry();
  const geometry = judgeMentions(entries, lexicon, { pending });
  const denominator = geometry.allJudges.size;

  const cards = [];
  for (const concept of opts.concepts || []) {
    const judges = geometry.conceptJudges.get(concept.id) || new Set();
    const judgeCount = judges.size;
    const judgeRate = denominator ? judgeCount / denominator : 0;
    const surfaceRows = [...(geometry.surfaceJudges.get(concept.id) || [])]
      .map(([surface, rec]) => ({ surface, judgeCount: rec.judges.size, judges: [...rec.judges] }))
      .sort((a, b) => b.judgeCount - a.judgeCount || a.surface.localeCompare(b.surface));
    cards.push({
      cardId: cardIdForConcept(concept.id),
      concept: concept.id,
      category: concept.category,
      zh: concept.zh,
      en: concept.en,
      status: judgeRate >= threshold ? "enrolled" : "below_threshold",
      judgeCount,
      denominator,
      judgeRate,
      threshold,
      surfaces: surfaceRows,
      judges: [...judges].sort(),
    });
  }

  const pendingCards = [];
  for (const item of pending.values()) {
    const judges = geometry.pendingJudges.get(item.surface) || new Set();
    pendingCards.push({
      cardId: cardIdForPending(item.surface),
      surface: item.surface,
      lang: item.lang,
      status: "pending",
      candidates: item.candidates,
      judgeCount: judges.size,
      denominator,
      judgeRate: denominator ? judges.size / denominator : 0,
      threshold,
      zh: item.zh,
      en: item.en,
      judges: [...judges].sort(),
    });
  }

  const enrolled = cards.filter((c) => c.status === "enrolled");
  const below = cards.filter((c) => c.status === "below_threshold");
  return {
    cards,
    pendingCards,
    enrolled,
    belowThreshold: below,
    denominator,
    threshold,
    enrolledIds: enrolled.map((c) => c.cardId).sort(),
    unknownSurfaces: [...geometry.unknownJudges.values()].map((r) => ({
      surface: r.surface, judgeCount: r.judges.size,
    })),
  };
}

// ---- Migration consistency: one surface per flavour vs. three split surfaces ----
// The same batch of original remarks is migrated twice. In the 1-term pass each
// flavour keeps one canonical surface; in the 3-term pass its mentions cycle
// across three registered translations. Reconciliation is per judge, because a
// judge's mention of a flavour must survive either translation granularity.

function variantSurface(baseSurface, i) {
  if (CJK.test(baseSurface)) return `${baseSurface}译${"甲乙丙"[i]}`;
  return `${baseSurface} trans ${i + 1}`;
}

function migrationExtras(lexicon) {
  const extras = [];
  const seen = new Set();
  for (const [surface, record] of lexicon.surfaces) {
    if (!surface || seen.has(surface)) continue;
    seen.add(surface);
    for (let i = 0; i < 3; i++) {
      const v = variantSurface(surface, i);
      extras.push({
        surface: v,
        lang: CJK.test(v) ? "zh" : "en",
        concept: record.concept,
        category: record.category,
      });
    }
  }
  return extras;
}

function rewriteModes(entries, lexicon) {
  const counters = new Map();
  const oneTerm = [];
  const threeTerm = [];
  for (const entry of entries) {
    const version = entry.version;
    const detected = entryConcepts(entry, lexicon, { version })
      .filter((d) => !d.concept.startsWith("own:") && !d.concept.startsWith("split:"));
    const conceptOrder = [];
    for (const d of detected) {
      if (!conceptOrder.includes(d.concept)) conceptOrder.push(d.concept);
    }
    const canonical = [];
    for (const concept of conceptOrder) {
      const first = detected.find((d) => d.concept === concept);
      canonical.push(first.surface);
    }
    const split = [];
    for (const surface of canonical) {
      const n = counters.get(surface) || 0;
      counters.set(surface, n + 1);
      split.push(variantSurface(surface, n % 3));
    }
    oneTerm.push({ ...entry, terms: canonical });
    threeTerm.push({ ...entry, terms: split });
  }
  return { oneTerm, threeTerm };
}

export function migrationConsistency(store, opts = {}) {
  const threshold = opts.threshold ?? TRAINING_THRESHOLD;
  const baseLexicon = store.makeLexicon({}, []);
  const extras = migrationExtras(baseLexicon);
  const splitLexicon = store.makeLexicon({}, extras);
  const { oneTerm, threeTerm } = rewriteModes(store.entries, baseLexicon);

  const pass1 = issueTeachingCards(oneTerm, baseLexicon, { concepts: store.vocab.concepts, threshold });
  const pass3 = issueTeachingCards(threeTerm, splitLexicon, { concepts: store.vocab.concepts, threshold });

  const byConcept1 = new Map(pass1.cards.map((c) => [c.concept, c]));
  const byConcept3 = new Map(pass3.cards.map((c) => [c.concept, c]));
  const rows = [];
  let maxDeltaPp = 0;
  for (const concept of store.vocab.concepts) {
    const a = byConcept1.get(concept.id);
    const b = byConcept3.get(concept.id);
    const deltaPp = Math.abs(a.judgeRate - b.judgeRate) * 100;
    maxDeltaPp = Math.max(maxDeltaPp, deltaPp);
    rows.push({
      concept: concept.id,
      zh: concept.zh,
      en: concept.en,
      oneTermJudges: a.judgeCount,
      threeTermJudges: b.judgeCount,
      oneTermRate: a.judgeRate,
      threeTermRate: b.judgeRate,
      deltaPp,
      sameJudges: a.judges.length === b.judges.length && a.judges.every((j) => b.judges.includes(j)),
    });
  }

  const before = new Set(pass1.enrolledIds);
  const after = new Set(pass3.enrolledIds);
  const sameEnrolled = before.size === after.size && [...before].every((id) => after.has(id));

  return {
    rows,
    maxDeltaPp,
    rateTolerancePp: RATE_TOLERANCE_PP,
    enrolledIds: pass1.enrolledIds,
    sameEnrolled,
    oneTermEnrolled: pass1.enrolledIds,
    threeTermEnrolled: pass3.enrolledIds,
    ok: maxDeltaPp < RATE_TOLERANCE_PP && sameEnrolled,
    note: "同一批评语分别按 1 项 / 3 项迁读，按原评委维度对账：提及率变化 < 0.5pp，已入册卡号不变。",
  };
}

// ---- Threshold crossing: independent real signatures push a card over ----
// Builds a journal where one flavour sits just below the training threshold;
// appending an independent judge's real signature must enroll the card without
// touching any already-enrolled card id.

export function thresholdScenario(store, opts = {}) {
  const threshold = opts.threshold ?? TRAINING_THRESHOLD;
  const denominator = store.judges.length;
  const target = store.vocab.concepts.find((c) => c.id === (opts.concept || "pineapple"));
  const filler = store.vocab.concepts.find((c) => c.id === (opts.fillerConcept || "honey"));

  const entries = [];
  // One extra filler judge keeps the panel size stable at `denominator + 1`
  // across the injection, so reaching the threshold is purely the new
  // independent signature's doing.
  const panelSize = denominator + 1;
  const need = Math.ceil(threshold * panelSize); // first count that reaches the threshold
  const surface = target.zh;
  const fillerSurface = filler.zh;

  for (let i = 0; i < panelSize; i++) {
    const judge = i < denominator ? store.judges[i].id : "JF-INDEP-01";
    const terms = [fillerSurface];
    if (i < need - 1) terms.push(surface);
    entries.push({
      id: `R-TC-${String(i + 1).padStart(3, "0")}`,
      judge,
      cup: "C-TC-01",
      batch: "R6",
      version: "v2",
      lang: "zh",
      text: terms.join("、"),
      terms,
    });
  }

  const lexicon = store.makeLexicon({}, []);
  const before = issueTeachingCards(entries, lexicon, { concepts: [target, filler], threshold });
  const targetBefore = before.cards.find((c) => c.concept === target.id);

  const independent = {
    id: "R-TC-INJECT",
    judge: "JF-INDEP-01",
    cup: "C-TC-02",
    batch: "R6",
    version: "v2",
    lang: "zh",
    text: `独立评委实签：${surface}`,
    terms: [surface],
  };
  const afterEntries = [...entries, independent];
  const after = issueTeachingCards(afterEntries, lexicon, { concepts: [target, filler], threshold });
  const targetAfter = after.cards.find((c) => c.concept === target.id);

  const beforeIds = new Set(before.enrolledIds);
  const afterIds = new Set(after.enrolledIds);
  const priorCardsStable = [...beforeIds].every((id) => afterIds.has(id));
  const newEnrollment = targetBefore.status !== "enrolled" && targetAfter.status === "enrolled";

  return {
    concept: target.id,
    threshold,
    need,
    before: {
      status: targetBefore.status,
      judgeCount: targetBefore.judgeCount,
      judgeRate: targetBefore.judgeRate,
      denominator: targetBefore.denominator,
      cardId: targetBefore.cardId,
    },
    after: {
      status: targetAfter.status,
      judgeCount: targetAfter.judgeCount,
      judgeRate: targetAfter.judgeRate,
      denominator: targetAfter.denominator,
      cardId: targetAfter.cardId,
    },
    independent,
    priorCardsStable,
    newEnrollment,
    ok: newEnrollment && priorCardsStable && targetBefore.judgeCount === need - 1 && targetAfter.judgeCount === need,
    note: "卡先停在门槛下一位评委；独立评委的真实签名补上后，刚过门槛的卡顺利入册，旧卡号不变。",
  };
}

// A contested surface must remain pending even when its judge share would
// otherwise clear the threshold; reviewers settle the attribution explicitly.
export function pendingHoldScenario(store, opts = {}) {
  const threshold = opts.threshold ?? TRAINING_THRESHOLD;
  const pending = pendingRegistry();
  const item = PENDING_SURFACES[0];
  const denominator = store.judges.length;
  const entries = store.judges.map((j, i) => ({
    id: `R-PEND-${String(i + 1).padStart(3, "0")}`,
    judge: j.id,
    cup: "C-PEND-01",
    batch: "R6",
    version: "v2",
    lang: "zh",
    text: item.surface,
    terms: [item.surface],
  }));
  const lexicon = store.makeLexicon({}, []);
  const issuance = issueTeachingCards(entries, lexicon, { concepts: store.vocab.concepts, threshold, pending });
  const card = issuance.pendingCards.find((c) => c.surface === item.surface);
  const candidateCounts = item.candidates.map((cid) => ({
    concept: cid,
    judgeCount: issuance.cards.find((c) => c.concept === cid)?.judgeCount || 0,
  }));
  return {
    surface: item.surface,
    candidates: item.candidates,
    judgeCount: card.judgeCount,
    denominator,
    judgeRate: card.judgeRate,
    threshold,
    status: card.status,
    cardId: card.cardId,
    candidateCounts,
    ok: card.status === "pending"
      && card.judgeRate >= threshold
      && candidateCounts.every((c) => c.judgeCount === 0),
    note: "译名归属未定，提及率再高也只停在待认状态，不并入任一候选概念。",
  };
}

// ---- Traceability: find old cards whose weight was double-counted ----
// The legacy bug counted each alias as a separate weight, so one judge using
// two DISTINCT aliases of one flavour in one cup was counted twice. Verbatim
// repeats of the same surface are not double weighting and must not be flagged.

export function traceDoubleWeight(entries, lexicon, opts = {}) {
  const pending = opts.pending || pendingRegistry();
  const events = [];
  const cardByConcept = new Map();
  const surfacesByConcept = new Map();

  for (const entry of entries) {
    const distinct = new Map(); // surface -> resolved concept, distinct only
    for (const term of entry.terms || []) {
      if (pending.has(term)) continue;
      if (distinct.has(term)) continue; // verbatim repeat, same surface
      const resolved = lexicon.resolve(term, entry.version);
      if (resolved.concept.startsWith("own:") || resolved.concept.startsWith("split:")) continue;
      distinct.set(term, resolved.concept);
    }
    const conceptSurfaces = new Map();
    for (const [surface, concept] of distinct) {
      if (!conceptSurfaces.has(concept)) conceptSurfaces.set(concept, []);
      conceptSurfaces.get(concept).push(surface);
    }
    for (const [concept, surfaces] of conceptSurfaces) {
      if (surfaces.length < 2) continue;
      const pair = entry.judge + "|" + entry.cup;
      events.push({
        entryId: entry.id,
        judge: entry.judge,
        cup: entry.cup,
        batch: entry.batch,
        concept,
        cardId: cardIdForConcept(concept),
        surfaces: [...surfaces].sort(),
        pair,
        legacyWeight: surfaces.length,
        correctedWeight: 1,
      });
      if (!cardByConcept.has(concept)) cardByConcept.set(concept, new Set());
      cardByConcept.get(concept).add(cardIdForConcept(concept));
      if (!surfacesByConcept.has(concept)) surfacesByConcept.set(concept, new Set());
      for (const s of surfaces) surfacesByConcept.get(concept).add(s);
    }
  }

  const cards = [...cardByConcept.entries()].map(([concept, ids]) => ({
    concept,
    cardId: [...ids][0],
    surfaces: [...(surfacesByConcept.get(concept) || [])].sort(),
    events: events.filter((e) => e.concept === concept).length,
  })).sort((a, b) => b.events - a.events);

  return {
    sampleCount: entries.length,
    eventCount: events.length,
    events,
    cards,
    cardIds: [...new Set(events.map((e) => e.cardId))].sort(),
    surfaces: [...new Set(events.flatMap((e) => e.surfaces))].sort(),
    ok: events.length > 0,
  };
}

// Deterministic historical signatures for the 100-sample traceability test.
// Roughly a quarter carry a planted double-weight, a tenth carry a pending
// contested surface, the rest are clean. The returned `planted` lists the
// expected findings so the test can assert exact recovery.
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function traceHistorySamples(store, count = 100, seed = 20241211) {
  const rand = mulberry32(seed);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const samples = [];
  const planted = [];
  const pending = pendingRegistry();

  for (let i = 0; i < count; i++) {
    const judge = store.judges[i % store.judges.length].id;
    const cup = "C-HIST-" + String(Math.floor(i / store.judges.length) + 1).padStart(2, "0");
    const roll = rand();
    const id = "R-HIST-" + String(i + 1).padStart(4, "0");

    if (roll < 0.1) {
      const item = pick(PENDING_SURFACES);
      samples.push({ id, judge, cup, batch: "R6", version: "v2", lang: item.lang, text: item.surface, terms: [item.surface] });
      continue;
    }

    const concept = pick(store.vocab.concepts);
    const aliases = concept.aliases.filter((a) => a.lang === "zh");
    const primary = aliases[0].s;

    if (roll < 0.32) {
      const eligible = store.vocab.concepts.filter((c) => {
        const zh = new Set(c.aliases.filter((a) => a.lang === "zh").map((a) => a.s));
        return zh.size >= 2;
      });
      const concept = pick(eligible);
      const distinct = [...new Set(concept.aliases.filter((a) => a.lang === "zh").map((a) => a.s))];
      const chosen = distinct.slice(0, 2);
      samples.push({ id, judge, cup, batch: "R6", version: "v2", lang: "zh", text: chosen.join("、"), terms: chosen });
      planted.push({ entryId: id, concept: concept.id, surfaces: [...chosen].sort(), cardId: cardIdForConcept(concept.id) });
      continue;
    }

    if (roll < 0.42) {
      // Verbatim repeat: not a distinct-alias double weight, must stay clean.
      samples.push({ id, judge, cup, batch: "R6", version: "v2", lang: "zh", text: `${primary} ${primary}`, terms: [primary, primary] });
      continue;
    }

    samples.push({ id, judge, cup, batch: "R6", version: "v2", lang: "zh", text: primary, terms: [primary] });
  }

  return {
    samples,
    planted,
    pendingSurfaces: PENDING_SURFACES.map((p) => p.surface),
    pending: [...pending.keys()],
    count,
  };
}

// Full teaching report backing the API and the page: the live journal's cards,
// plus the dedicated migration, threshold, pending and traceability scenarios.
export function teachingReport(store, opts = {}) {
  const threshold = opts.threshold ?? TRAINING_THRESHOLD;
  const issuance = issueTeachingCards(store.entries, store.lexicon, { concepts: store.vocab.concepts, threshold });
  const consistency = migrationConsistency(store, { threshold });
  const thresholdCrossing = thresholdScenario(store, { threshold });
  const pendingHold = pendingHoldScenario(store, { threshold });
  const history = traceHistorySamples(store, 100);
  const trace = traceDoubleWeight(history.samples, store.makeLexicon({}, []), { threshold });
  return {
    threshold,
    rateTolerancePp: RATE_TOLERANCE_PP,
    issuance,
    consistency,
    thresholdCrossing,
    pendingHold,
    trace: { ...trace, plantedCount: history.planted.length, planted: history.planted },
    pendingRegistry: PENDING_SURFACES,
  };
}
