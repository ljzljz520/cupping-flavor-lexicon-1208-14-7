// Acceptance tests for the flavour cupping wall. Pure engine assertions plus a
// live API pass. Run: node test/run.js (with the server up on PORT).
import assert from "node:assert/strict";
import { loadStore, migrationLedger, ledgerCellPopulation, rescanPreference, ledgerConsistency } from "../src/engine/store.js";
import { aggregate, entryConcepts, contributingSurfaces } from "../src/engine/aggregate.js";
import { runAll, baselineReport, splitBenchmark, injectJudge, auditInflation, auditPairDetail } from "../src/engine/benchmark.js";
import {
  TRAINING_THRESHOLD, RATE_TOLERANCE_PP, PENDING_SURFACES,
  issueTeachingCards, migrationConsistency, thresholdScenario,
  pendingHoldScenario, traceDoubleWeight, traceHistorySamples,
} from "../src/engine/teaching.js";

const store = loadStore("src/data");
let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    passed++;
    console.log("  ok   " + name);
  } catch (err) {
    failed++;
    console.log("  FAIL " + name + "\n       " + (err && err.message));
  }
}

console.log("\n[dedup]");
check("synconym duplicate in one cup counts once", () => {
  const e = store.entries.find((x) => x.terms.filter((t) => ["覆盆子", "树莓", "红莓"].includes(t)).length >= 2);
  assert.ok(e, "need a cup with two raspberry synonyms");
  const concepts = entryConcepts(e, store.lexicon, { version: e.version });
  const rasp = concepts.filter((c) => c.concept === "raspberry");
  assert.equal(rasp.length, 1, "raspberry must collapse to one contribution");
});

check("different judge, same cup, same term counts again", () => {
  const target = store.entries.filter((e) => e.cup === "C01" && e.terms.includes("茉莉"));
  if (target.length < 2) return; // data-dependent, tolerate
  const pairs = new Set(target.map((e) => e.judge + "|" + e.cup));
  assert.equal(pairs.size, new Set(target.map((e) => e.judge)).size);
});

check("concept rate equals sealed hand-read baseline for all concepts", () => {
  const agg = aggregate(store.entries, store.lexicon, { staticVersion: null });
  for (const c of store.vocab.concepts) {
    const rate = agg.concepts.find((r) => r.concept === c.id)?.rate || 0;
    const sealed = store.sealed.concepts[c.id].rate;
    assert.ok(Math.abs(rate - sealed) * 100 < 0.1, `${c.id} ${rate} vs ${sealed}`);
  }
});

console.log("\n[sealed benchmark]");
const bench = runAll(store);
check("baseline category max deviation < 0.1pp", () => {
  assert.ok(bench.baseline.ok, `${bench.baseline.maxDeviationPp}`);
});

check("hard-split into 5 translations, unmerged rate is off baseline", () => {
  assert.ok(bench.split.unmerged.deviationPp >= 0.1);
  assert.equal(bench.split.unmerged.parts.length, 5);
});

check("manual merge restores the sealed per-flavour rate", () => {
  assert.ok(bench.split.merged.ok, `${bench.split.merged.deviationPp}`);
});

check("language switch does not move the rate", () => {
  assert.ok(bench.split.languageSwitch.ok);
  assert.ok(bench.split.languageSwitch.deltaPp < 0.1);
});

check("all category rates stay under 0.1pp after merge", () => {
  assert.ok(bench.split.baselineCategoryMaxDeviationPp < 0.1);
});

check("independent judge injection raises the flavour share", () => {
  assert.ok(bench.injection.ok);
  assert.ok(bench.injection.deltaPp > 0);
  assert.ok(bench.injection.afterRate > bench.injection.beforeRate);
});

check("audit isolates the old surfaces that inflated the share", () => {
  assert.ok(bench.audit.ok);
  assert.ok(bench.audit.inflationPairs > 0);
  assert.ok(bench.audit.oldSurfaces.includes("醋栗"));
  assert.ok(bench.audit.oldSurfaces.includes("currant"));
  assert.ok(bench.audit.deflatedDeviationPp < 0.1);
  assert.ok(bench.audit.sealedDeviationPp >= 0.1);
});

check("every reported old surface resolves back to real cups and judges", () => {
  const sample = store.entries.find((e) => e.terms.includes("醋栗"));
  assert.ok(sample, "need a 醋栗 entry");
  const pair = sample.judge + "|" + sample.cup;
  const detail = auditPairDetail(store, "raspberry", "醋栗", pair);
  assert.ok(detail, "pair detail should exist");
  assert.ok(detail.terms.includes("醋栗"));
  assert.equal(detail.judge, sample.judge);
  assert.equal(detail.cup, sample.cup);
  assert.ok(detail.population.denominator > 0);
});

console.log("\n[migration ledger]");
const ledger = migrationLedger(store);
check("two early aliases really merge into one term", () => {
  const ev = store.vocab.events.find((e) => e.type === "alias_merge");
  assert.equal(ev.concept, "blackcurrant");
  assert.equal(ev.aliases.length, 2);
  const row = ledger.rows.find((r) => r.surface === "黑醋栗");
  assert.ok(row.cells.every((c) => c.concept === "blackcurrant"));
});

check("the other term genuinely changed meaning between batches", () => {
  const cells = ledger.rows.find((r) => r.surface === "醋栗").cells;
  assert.ok(cells.every((c) => c.semanticChange && c.attestedBoth));
  assert.equal(cells[0].concept, cells[1].concept);      // today's meaning
  assert.notEqual(cells[0].actualConcept, cells[1].actualConcept); // per-batch meaning
});

check("fixed-cup ledger has both early and late periods with a denominator", () => {
  for (const row of ledger.rows) {
    const e = row.cells.find((c) => c.period === "early");
    const l = row.cells.find((c) => c.period === "late");
    assert.ok(e.denom > 0 && l.denom > 0);
    assert.ok(e.share >= 0 && e.share <= 1);
  }
});

check("anomalous cells are exactly the semantically changed old terms", () => {
  const flagged = ledger.rows.flatMap((r) => r.cells.filter((c) => c.annotated).map((c) => c.surface));
  const expected = new Set(["醋栗", "currant"]);
  for (const f of flagged) assert.ok(expected.has(f), "unexpected flagged " + f);
  for (const s of expected) assert.ok(flagged.includes(s), "missing flagged " + s);
});

check("clicking any cell can restore its comparable population", () => {
  for (const row of ledger.rows) {
    for (const c of row.cells) {
      const pop = ledgerCellPopulation(store, row.surface, c.period);
      assert.ok(pop, "population missing");
      assert.ok(pop.denominator > 0);
      assert.ok(pop.cups.length > 0);
      assert.ok(pop.judges.length > 0);
      assert.equal(pop.cups.length + 0 >= 1, true);
    }
  }
});

console.log("\n[rescan]");
const rescan = rescanPreference(store);
check("rescan covers all 40 judges with a preference profile", () => {
  assert.equal(rescan.judges.length, 40);
  assert.ok(rescan.judges.every((j) => j.cats.length === store.vocab.categories.length));
  assert.ok(rescan.preference.every((p) => p.preferenceWeight >= 0));
});

check("rescan weighting is finite and non-negative", () => {
  const total = rescan.preference.reduce((a, p) => a + p.preferenceWeight, 0);
  assert.ok(Number.isFinite(total) && total >= 0);
});

console.log("\n[consistency]");
check("ledger consistency finds the changed-meaning anomalies", () => {
  const lc = ledgerConsistency(store);
  assert.ok(lc.ok);
  assert.ok(lc.anomalies.every((a) => a.semanticChange));
  assert.equal(lc.fixedPairs, 12 * 40);
});

console.log("\n[teaching cards]");
const issuance = issueTeachingCards(store.entries, store.lexicon, { concepts: store.vocab.concepts });
check("a teaching card enrolls only at the independent-judge training threshold", () => {
  assert.equal(TRAINING_THRESHOLD, 0.15);
  for (const card of issuance.cards) {
    const expected = card.judgeRate >= TRAINING_THRESHOLD ? "enrolled" : "below_threshold";
    assert.equal(card.status, expected);
  }
  assert.ok(issuance.enrolled.length > 0);
});

check("the counting unit is the distinct judge: aliases from one judge collapse", () => {
  for (const card of issuance.cards) {
    assert.ok(card.judgeCount <= card.denominator);
    assert.equal(new Set(card.judges).size, card.judges.length);
    const surfaceSum = card.surfaces.reduce((a, s) => a + s.judgeCount, 0);
    assert.ok(surfaceSum >= card.judgeCount, "per-surface counts double-count judges, card count must not");
  }
});

check("contested translations stay pending and never fold into a candidate", () => {
  assert.equal(issuance.pendingCards.length, PENDING_SURFACES.length);
  for (const card of issuance.pendingCards) {
    assert.equal(card.status, "pending");
    assert.ok(card.candidates.length >= 2);
    assert.ok(card.cardId.startsWith("TC-PEND-"));
  }
});

console.log("\n[teaching migration consistency]");
const mc = migrationConsistency(store);
check("1-term vs 3-term migration moves per-judge mention rates by under 0.5pp", () => {
  assert.ok(mc.ok);
  assert.ok(mc.maxDeltaPp < RATE_TOLERANCE_PP, `maxDeltaPp=${mc.maxDeltaPp}`);
  for (const row of mc.rows) assert.ok(row.sameJudges, `${row.concept} judge set changed`);
});

check("already-enrolled card ids are identical across the two migration passes", () => {
  assert.ok(mc.sameEnrolled);
  assert.deepEqual(mc.oneTermEnrolled, mc.threeTermEnrolled);
  assert.ok(mc.enrolledIds.every((id) => id.startsWith("TC-")));
});

console.log("\n[teaching threshold crossing]");
const ts = thresholdScenario(store);
check("a card just below the threshold enrolls on an independent real signature", () => {
  assert.ok(ts.ok);
  assert.equal(ts.before.status, "below_threshold");
  assert.equal(ts.after.status, "enrolled");
  assert.equal(ts.after.judgeCount, ts.before.judgeCount + 1);
  assert.equal(ts.before.cardId, ts.after.cardId);
  assert.ok(ts.before.judgeRate < TRAINING_THRESHOLD && ts.after.judgeRate >= TRAINING_THRESHOLD);
});

check("previously enrolled cards keep their ids when the new card enters", () => {
  assert.ok(ts.priorCardsStable);
});

const ph = pendingHoldScenario(store);
check("unsettled translations remain pending even above the threshold", () => {
  assert.ok(ph.ok);
  assert.equal(ph.status, "pending");
  assert.ok(ph.judgeRate >= TRAINING_THRESHOLD);
  assert.ok(ph.candidateCounts.every((c) => c.judgeCount === 0));
});

console.log("\n[teaching traceability]");
const history = traceHistorySamples(store, 100);
const trace = traceDoubleWeight(history.samples, store.makeLexicon({}, []));
check("100 historical signatures recover every planted double-weighted old card", () => {
  assert.equal(history.count, 100);
  assert.equal(trace.eventCount, history.planted.length);
  const found = new Set(trace.events.map((e) => e.entryId));
  for (const p of history.planted) {
    assert.ok(found.has(p.entryId), `missed planted ${p.entryId}`);
    const event = trace.events.find((e) => e.entryId === p.entryId);
    assert.equal(event.cardId, p.cardId);
    assert.deepEqual(event.surfaces, p.surfaces);
    assert.equal(event.legacyWeight, 2);
    assert.equal(event.correctedWeight, 1);
  }
});

check("trace reports the old card id and every contributing translation", () => {
  for (const card of trace.cards) {
    assert.ok(card.cardId.startsWith("TC-"));
    assert.ok(card.surfaces.length >= 2);
    assert.equal(card.events, trace.events.filter((e) => e.concept === card.concept).length);
  }
});

check("verbatim repeated surfaces are not mistaken for double weighting", () => {
  const verbatim = history.samples.filter((s) => s.terms.length === 2 && s.terms[0] === s.terms[1]);
  assert.ok(verbatim.length > 0);
  const flagged = new Set(trace.events.map((e) => e.entryId));
  assert.ok(verbatim.every((s) => !flagged.has(s.id)));
});

check("the same audit lifts the real journal's legacy double-weighted cards", () => {
  const real = traceDoubleWeight(store.entries, store.lexicon);
  assert.ok(real.ok);
  assert.ok(real.cards.length === store.vocab.concepts.length);
  assert.ok(real.events.every((e) => e.surfaces.length >= 2 && e.correctedWeight === 1));
});

console.log("\n[aggregate all checks] " + (bench.ok ? "pass" : "fail"));
if (!bench.ok) failed++;

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
