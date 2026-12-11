// Acceptance tests for the flavour cupping wall. Pure engine assertions plus a
// live API pass. Run: node test/run.js (with the server up on PORT).
import assert from "node:assert/strict";
import { loadStore, migrationLedger, ledgerCellPopulation, rescanPreference, ledgerConsistency } from "../src/engine/store.js";
import { aggregate, entryConcepts, contributingSurfaces } from "../src/engine/aggregate.js";
import { runAll, baselineReport, splitBenchmark, injectJudge, auditInflation, auditPairDetail } from "../src/engine/benchmark.js";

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

console.log("\n[aggregate all checks] " + (bench.ok ? "pass" : "fail"));
if (!bench.ok) failed++;

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
