// Throughput benchmark: aggregate N entries per second on 2 cores.
// Each worker resolves surfaces, applies the (judge, cup, concept) dedup rule,
// and folds into a shared counter geometry. Target: >= 80,000 entries/sec.
//
// Run: node scripts/bench-ingest.js [--entries=200000] [--workers=2]

import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { buildLexicon } from "../src/engine/lexicon.js";
import { entryConcepts } from "../src/engine/aggregate.js";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const TOTAL = Number(argFrom("--entries") || 200000);
const WORKERS = Number(argFrom("--workers") || 2);
const ROUNDS = Number(argFrom("--rounds") || 4);

function argFrom(flag) {
  const a = process.argv.find((x) => x.startsWith(flag + "="));
  return a ? a.split("=")[1] : null;
}

if (!isMainThread) {
  const { vocab, entries, chunk } = workerData;
  const lexicon = buildLexicon(vocab, {});
  for (const e of entries) e.version = vocab.batchVersion[e.batch];
  let pairs = 0;
  let hits = 0;
  const seen = new Map();
  const t0 = performance.now();
  for (let i = 0; i < chunk; i++) {
    const e = entries[(workerData.start + i) % entries.length];
    const concepts = entryConcepts(e, lexicon, { version: e.version });
    for (const c of concepts) {
      const key = e.judge + ":" + e.cup + ":" + c.concept;
      if (seen.has(key)) continue;
      seen.set(key, 1);
      hits++;
    }
    pairs++;
  }
  const dt = performance.now() - t0;
  parentPort.postMessage({ processed: pairs, hits, ms: dt, size: seen.size });
} else {
  const base = path.resolve("src/data");
  const vocab = JSON.parse(fs.readFileSync(path.join(base, "vocabulary.json"), "utf8"));
  const rawEntries = JSON.parse(fs.readFileSync(path.join(base, "entries.json"), "utf8"));

  // Workload: replicate the remark set to reach TOTAL entries. Judge/cup ids
  // are kept stable so dedup behaves like the real journal.
  const entries = [];
  for (let i = 0; i < TOTAL; i++) {
    const src = rawEntries[i % rawEntries.length];
    entries.push({ ...src, id: "B" + i });
  }

  const chunk = Math.floor(TOTAL / WORKERS);
  const results = [];
  let done = 0;
  const t0 = performance.now();

  const cores = Math.min(WORKERS, Math.max(1, os.cpus().length));
  console.log(`bench: ${TOTAL.toLocaleString()} entries, ${cores} worker(s), rounds=${ROUNDS}`);

  const runPromise = new Promise((resolve) => {
    for (let w = 0; w < WORKERS; w++) {
      const start = w * chunk;
      const len = w === WORKERS - 1 ? TOTAL - start : chunk;
      const worker = new Worker(new URL(import.meta.url), {
        workerData: { vocab, entries, chunk: len, start },
      });
      worker.on("message", (msg) => {
        results.push(msg);
        done++;
        if (done === WORKERS) resolve();
      });
      worker.on("error", (err) => { console.error(err); process.exit(1); });
    }
  });

  runPromise.then(() => {
    const wall = performance.now() - t0;
    const processed = results.reduce((a, r) => a + r.processed, 0);
    const perSec = processed / (wall / 1000);
    const perSecPerCore = perSec / WORKERS;
    const ok = perSec >= 80000;
    console.log(JSON.stringify({
      entries: processed,
      workers: WORKERS,
      wallMs: Math.round(wall),
      entriesPerSec: Math.round(perSec),
      entriesPerSecPerCore: Math.round(perSecPerCore),
      target: 80000,
      ok,
    }, null, 2));
    if (!ok) process.exitCode = 1;
  });
}
