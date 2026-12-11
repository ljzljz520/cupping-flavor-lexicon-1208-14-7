// Lexicon construction and surface -> concept resolution.
// Two vocabularies (v1 early / v2 current) share concept identifiers; a handful
// of surfaces are version-dependent and some aliases are legacy.

export const SPLIT = "__split__";

const isZh = (s) => /[㐀-鿿]/.test(s);

export function conceptDisplay(vocab, conceptId, lang) {
  if (conceptId == null) return "";
  if (conceptId.startsWith("own:")) {
    return conceptId.slice(4);
  }
  if (conceptId.startsWith("split:")) {
    const parts = conceptId.split(":");
    return parts.slice(2).join(":");
  }
  const c = vocab.concepts.find((x) => x.id === conceptId);
  if (!c) return conceptId;
  return lang === "zh" ? c.zh : c.en;
}

export function buildLexicon(vocab, manualMerges = {}, extras = [], opts = {}) {
  const concepts = new Map(vocab.concepts.map((c) => [c.id, c]));
  const conceptCategory = new Map(vocab.concepts.map((c) => [c.id, c.category]));
  const overrides = new Map(vocab.overrides.map((o) => [o.s, o]));
  const staticVersion = opts.staticVersion || null; // when set, override surfaces ignore entry version

  const surfaces = new Map(); // surface -> default record
  for (const c of vocab.concepts) {
    for (const a of c.aliases) {
      if (!surfaces.has(a.s)) {
        surfaces.set(a.s, {
          surface: a.s, lang: a.lang, concept: c.id, category: c.category,
          legacy: !!a.legacy, known: true,
        });
      }
    }
  }
  for (const x of extras) {
    surfaces.set(x.surface, {
      surface: x.surface, lang: x.lang || (isZh(x.surface) ? "zh" : "en"),
      concept: x.concept, category: x.category, legacy: !!x.legacy, known: true, extra: true,
    });
    conceptCategory.set(x.concept, x.category);
  }

  function defaultResolve(surface, version) {
    const ov = overrides.get(surface);
    if (ov) {
      const v = staticVersion || version;
      const cid = v === "v1" ? ov.v1 : ov.v2;
      return {
        surface, concept: cid, category: conceptCategory.get(cid) || "other",
        lang: isZh(surface) ? "zh" : "en", legacy: true, versionMapped: true, known: true,
      };
    }
    const d = surfaces.get(surface);
    if (!d) {
      return {
        surface, concept: "own:" + surface, category: "other",
        lang: isZh(surface) ? "zh" : "en", legacy: false, versionMapped: false, known: false,
      };
    }
    return { ...d, versionMapped: false };
  }

  function resolve(surface, version) {
    const merge = manualMerges[surface];
    if (merge === SPLIT) {
      const d = defaultResolve(surface, version);
      const cid = "split:" + d.concept + ":" + surface;
      conceptCategory.set(cid, d.category);
      return { ...d, concept: cid, split: true, versionMapped: false };
    }
    if (merge && merge !== SPLIT && concepts.has(merge)) {
      const d = defaultResolve(surface, version);
      return { ...d, concept: merge, category: conceptCategory.get(merge) || d.category, merged: true };
    }
    return defaultResolve(surface, version);
  }

  const aliasGroups = vocab.concepts.map((c) => ({
    concept: c.id,
    category: c.category,
    zh: c.zh,
    en: c.en,
    aliases: c.aliases.map((a) => ({
      surface: a.s, lang: a.lang, legacy: !!a.legacy,
    })),
  }));

  const migration = vocab.overrides.map((o) => ({
    surface: o.s, lang: isZh(o.s) ? "zh" : "en",
    v1: conceptDisplay(vocab, o.v1, "zh"),
    v2: conceptDisplay(vocab, o.v2, "zh"),
    v1en: conceptDisplay(vocab, o.v1, "en"),
    v2en: conceptDisplay(vocab, o.v2, "en"),
    v1id: o.v1, v2id: o.v2,
  }));

  return {
    resolve, defaultResolve, aliasGroups, migration, conceptCategory,
    surfaces, overrides, concepts,
    name: (cid, lang) => conceptDisplay(vocab, cid, lang),
  };
}
