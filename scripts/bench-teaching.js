// Teaching-card throughput benchmark: open N cards and run the full issuance
// accounting (distinct-judge mention rate, threshold decision, pending hold)
// on 4 cores within 1.1s.
//
// Run: node scripts/bench-teaching.js [--cards=50000] [--workers=4]

import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { buildLexicon } from "../src/engine/lexicon.js";
import { issueTeachingCards } from "../src/engine/teaching.js";

const TOTAL = Number(argFrom("--cards") || 50000);
const WORKERS = Number(argFrom("--workers") || 4);
const TARGET_MS = 1100;

function argFrom(flag) {
  const a = process.argv.find((x) => x.startsWith(flag + "="));
  return a ? a.split("=")[1] : null;
}

if (!isMainThread) {
  const { vocab, entries, concepts } = workerData;
  for (const e of entries) e.version = vocab.batchVersion[e.batch];
  const lexicon = buildLexicon(vocab, {});
  const t0 = performance.now();
  const issuance = issueTeachingCards(entries, lexicon, { concepts });
  const ms = performance.now() - t0;
  parentPort.postMessage({
    ms,
    count: entries.length,
    enrolled: issuance.enrolledIds,
    pending: issuance.pendingCards.map((c) => c.cardId),
    cards: issuance.cards.map((c) => ({ cardId: c.cardId, judgeCount: c.judgeCount, status: c.status })),
  });
} else {
  const base = path.resolve("src/data");
  const vocab = JSON.parse(fs.readFileSync(path.join(base, "vocabulary.json"), "utf8"));
  const rawEntries = JSON.parse(fs.readFileSync(path.join(base, "entries.json"), "utf8"));

  // Replicate the journal up to TOTAL cup tickets while keeping judge/cup
  // identities stable so distinct-judge accounting behaves like the real book.
  const entries = [];
  for (let i = 0; i < TOTAL; i++) {
    const src = rawEntries[i % rawEntries.length];
    entries.push({ ...src, id: "T" + String(i).padStart(6, "0") });
  }

  const cores = Math.min(WORKERS, Math.max(1, os.cpus().length));
  const chunk = Math.floor(TOTAL / cores);
  const results = [];
  let done = 0;
  const t0 = performance.now();

  const run = new Promise((resolve) => {
    for (let w = 0; w < cores; w++) {
      const start = w * chunk;
      const len = w === cores - 1 ? TOTAL - start : chunk;
      const worker = new Worker(new URL(import.meta.url), {
        workerData: { vocab, entries: entries.slice(start, start + len), concepts: vocab.concepts },
      });
      worker.on("message", (msg) => {
        results.push(msg);
        done++;
        if (done === cores) resolve();
      });
      worker.on("error", (err) => { console.error(err); process.exit(1); });
    }
  });

  run.then(() => {
    const wallMs = performance.now() - t0;
    const processed = results.reduce((a, r) => a + r.count, 0);
    const slowestWorker = Math.max(...results.map((r) => r.ms));
    const enrolledRef = results[0].enrolled;
    const sameAcrossWorkers = results.every((r) =>
      r.enrolled.length === enrolledRef.length && r.enrolled.every((id) => enrolledRef.includes(id)));
    const ok = wallMs <= TARGET_MS && processed === TOTAL && sameAcrossWorkers;
    console.log(JSON.stringify({
      cards: processed,
      workers: cores,
      wallMs: Math.round(wallMs),
      slowestWorkerMs: Math.round(slowestWorker),
      targetMs: TARGET_MS,
      enrolledPerWorker: enrolledRef.length,
      sameEnrolledAcrossWorkers: sameAcrossWorkers,
      ok,
    }, null, 2));
    if (!ok) process.exitCode = 1;
  });
}
