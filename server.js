// Zero-dependency HTTP server: static wall + JSON API.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadStore, migrationLedger, ledgerCellPopulation, rescanPreference, ledgerConsistency } from "./src/engine/store.js";
import { aggregate, contributingSurfaces } from "./src/engine/aggregate.js";
import { baselineReport, splitBenchmark, injectJudge, auditInflation, auditPairDetail, runAll } from "./src/engine/benchmark.js";
import {
  teachingReport, issueTeachingCards, migrationConsistency,
  thresholdScenario, pendingHoldScenario, traceDoubleWeight, traceHistorySamples,
} from "./src/engine/teaching.js";
import { SPLIT } from "./src/engine/lexicon.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;
const PORT = Number(process.env.PORT || 4173);
const store = loadStore(path.join(ROOT, "src/data"));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  if (typeof body === "string" || Buffer.isBuffer(body)) res.end(body);
  else res.end(JSON.stringify(body));
}

function parseMerges(url) {
  const raw = url.searchParams.get("merges");
  if (!raw) return {};
  try {
    const arr = JSON.parse(raw);
    const m = {};
    for (const item of arr) {
      m[item.surface] = item.concept;
    }
    return m;
  } catch {
    return {};
  }
}

function extrasFromQuery(url) {
  const raw = url.searchParams.get("extras");
  if (!raw) return [];
  try { return JSON.parse(raw); } catch { return []; }
}

function wallPayload(url) {
  const lang = url.searchParams.get("lang") === "en" ? "en" : "zh";
  const merges = parseMerges(url);
  const extras = extrasFromQuery(url);
  const lexicon = store.makeLexicon(merges, extras);
  // Surface detection follows the meaning each batch actually used; manual
  // merges still apply on top. This is what keeps concept rates on the sealed
  // baseline while the ledger can expose the difference explicitly.
  const agg = aggregate(store.entries, lexicon, { staticVersion: null });

  const baseConcepts = store.vocab.concepts.map((c) => {
    const row = agg.concepts.find((r) => r.concept === c.id) || { pairs: 0, rate: 0 };
    return {
      id: c.id, category: c.category, zh: c.zh, en: c.en,
      name: lang === "zh" ? c.zh : c.en,
      pairs: row.pairs, rate: row.rate,
      aliases: c.aliases.map((a) => a.s),
      sealed: store.sealed.concepts[c.id]?.rate || 0,
      sealedDeviationPp: Math.abs(row.rate - (store.sealed.concepts[c.id]?.rate || 0)) * 100,
      manual: Object.keys(merges).filter((s) => merges[s] === c.id),
      split: Object.keys(merges).filter((s) => merges[s] === SPLIT),
    };
  });

  // Split surfaces become standalone cards, ready to be re-merged by hand.
  const splitConcepts = [];
  for (const [surface, target] of Object.entries(merges)) {
    if (target !== SPLIT) continue;
    const canonical = store.lexicon.defaultResolve(surface, null);
    const cid = "split:" + canonical.concept + ":" + surface;
    const row = agg.concepts.find((r) => r.concept === cid) || { pairs: 0, rate: 0 };
    splitConcepts.push({
      id: cid, category: canonical.category,
      zh: surface, en: surface, name: surface,
      pairs: row.pairs, rate: row.rate,
      aliases: [surface], sealed: 0, sealedDeviationPp: 0,
      manual: [], split: [surface], isSplit: true, canonical: canonical.concept,
    });
  }
  const concepts = [...baseConcepts, ...splitConcepts];

  const categories = store.vocab.categories.map((c) => {
    const row = agg.categories.find((r) => r.category === c.id) || { pairs: 0, rate: 0 };
    const sealed = store.sealed.categories[c.id]?.rate || 0;
    return {
      id: c.id, zh: c.zh, en: c.en, name: lang === "zh" ? c.zh : c.en,
      pairs: row.pairs, rate: row.rate, sealed,
      deviationPp: Math.abs(row.rate - sealed) * 100,
    };
  });

  const entries = store.entries.map((e) => {
    const judge = store.judgeById.get(e.judge);
    const cup = store.cupById.get(e.cup);
    const parsed = aggregate([e], lexicon, { staticVersion: null }).concepts
      .map((p) => ({ surface: p.surface, concept: p.concept }));
    return {
      id: e.id, judge: e.judge, cup: e.cup, batch: e.batch,
      judgeZh: judge?.zh, judgeEn: judge?.en,
      cupZh: cup?.zh, cupEn: cup?.en,
      lang: e.lang, text: e.text, terms: e.terms, parsed,
    };
  });

  return {
    lang, denominator: agg.denominator,
    concepts, categories, entries,
    aliasGroups: lexicon.aliasGroups,
    judges: store.judges.map((j) => ({ id: j.id, zh: j.zh, en: j.en })),
    vocabulary: {
      events: store.vocab.events,
      migration: lexicon.migration,
      batches: store.vocab.batches,
    },
  };
}

function wallEntryDetail(entryId) {
  const e = store.entries.find((x) => x.id === entryId);
  if (!e) return null;
  const lexicon = store.lexicon;
  const concepts = aggregate([e], lexicon, { staticVersion: null }).concepts;
  return {
    ...e,
    judge: store.judgeById.get(e.judge),
    cup: store.cupById.get(e.cup),
    parsed: concepts,
    truth: store.truth[e.id] || [],
  };
}

const routes = {
  "GET /api/health": () => ({ ok: true, entries: store.entries.length, judges: store.judges.length, cups: store.cups.length }),
  "GET /api/wall": (url) => wallPayload(url),
  "GET /api/entry": (url) => {
    const id = url.searchParams.get("id");
    const detail = wallEntryDetail(id);
    return detail ? { ok: true, entry: detail } : { ok: false, error: "not found" };
  },
  "GET /api/benchmark": () => runAll(store),
  "GET /api/split": (url) => splitBenchmark(store, url.searchParams.get("concept") || "lemon", url.searchParams.get("lang") || "zh"),
  "GET /api/inject": (url) => injectJudge(store, url.searchParams.get("concept") || "lemon"),
  "GET /api/audit": (url) => auditInflation(store, url.searchParams.get("concept") || "raspberry"),
  "GET /api/audit/pair": (url) => auditPairDetail(store, url.searchParams.get("concept") || "raspberry", url.searchParams.get("surface"), url.searchParams.get("pair")),
  "GET /api/ledger": (url) => migrationLedger(store, url.searchParams.get("lang") || "zh"),
  "GET /api/ledger/population": (url) => ledgerCellPopulation(store, url.searchParams.get("surface"), url.searchParams.get("period")),
  "GET /api/rescan": (url) => rescanPreference(store, url.searchParams.get("lang") || "zh"),
  "GET /api/consistency": () => ledgerConsistency(store),
  "GET /api/contributors": (url) => {
    const concept = url.searchParams.get("concept") || "raspberry";
    return { concept, surfaces: contributingSurfaces(store.entries, store.lexicon, concept, { staticVersion: null }) };
  },
  "GET /api/vocabulary": () => ({
    concepts: store.vocab.concepts, categories: store.vocab.categories,
    overrides: store.vocab.overrides, events: store.vocab.events,
    batches: store.vocab.batches, batchVersion: store.batchVersion,
  }),
  "GET /api/sealed": () => store.sealed,
  "GET /api/teaching": () => teachingReport(store),
  "GET /api/teaching/cards": () => issueTeachingCards(store.entries, store.lexicon, { concepts: store.vocab.concepts }),
  "GET /api/teaching/consistency": () => migrationConsistency(store),
  "GET /api/teaching/threshold": () => thresholdScenario(store),
  "GET /api/teaching/pending": () => pendingHoldScenario(store),
  "GET /api/teaching/trace": (url) => {
    const n = Number(url.searchParams.get("samples") || 100);
    const history = traceHistorySamples(store, n);
    const trace = traceDoubleWeight(history.samples, store.makeLexicon({}, []));
    return { ...trace, planted: history.planted, plantedCount: history.planted.length };
  },
};

function serveStatic(res, pathname) {
  let file = pathname === "/" ? "index.html" : pathname.replace(/^\//, "");
  if (!file.startsWith("public")) file = path.join("public", file);
  const abs = path.join(ROOT, file);
  if (!abs.startsWith(path.join(ROOT, "public"))) return send(res, 403, { ok: false, error: "forbidden" });
  fs.readFile(abs, (err, data) => {
    if (err) return send(res, 404, { ok: false, error: "not found" });
    send(res, 200, data, MIME[path.extname(abs)] || "application/octet-stream");
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const key = `${req.method} ${url.pathname}`;
  const handler = routes[key];
  if (handler) {
    try {
      const out = handler(url);
      if (out && out.ok === false) return send(res, 404, out);
      return send(res, 200, out);
    } catch (err) {
      console.error(err);
      return send(res, 500, { ok: false, error: String(err && err.message || err) });
    }
  }
  if (url.pathname.startsWith("/api/")) return send(res, 404, { ok: false, error: "no route" });
  if (req.method === "GET") return serveStatic(res, url.pathname);
  send(res, 405, { ok: false, error: "method not allowed" });
});

server.listen(PORT, () => {
  console.log(`flavour wall on http://localhost:${PORT}`);
});

export { server };
