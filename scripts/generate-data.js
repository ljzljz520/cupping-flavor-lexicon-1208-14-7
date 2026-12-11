// Deterministic mock data generator for the cupping wall.
// Emits two vocabularies (v1 early / v2 current), 40 judges, 24 cups,
// per-cup remarks, hand-read sealed truth and ledger configuration.
import fs from "node:fs";
import path from "node:path";

const OUT = path.resolve("src/data");
fs.mkdirSync(OUT, { recursive: true });

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20241211);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const chance = (p) => rand() < p;

const categories = [
  { id: "citrus", zh: "柑橘", en: "Citrus" },
  { id: "berry", zh: "莓果", en: "Berry" },
  { id: "tropical", zh: "热带水果", en: "Tropical" },
  { id: "floral", zh: "花香", en: "Floral" },
  { id: "spice", zh: "香料", en: "Spice" },
  { id: "nut", zh: "坚果", en: "Nut" },
  { id: "sweet", zh: "甜感", en: "Sweet" },
  { id: "roast", zh: "烘焙", en: "Roast" },
];

// aliases: {s, lang, v: ["v1","v2"], legacy?}
const concepts = [
  { id: "lemon", category: "citrus", zh: "柠檬", en: "Lemon", aliases: [
    { s: "柠檬", lang: "zh" }, { s: "柠檬皮", lang: "zh" }, { s: "柠黄", lang: "zh" },
    { s: "lemon", lang: "en" }, { s: "lemon peel", lang: "en" },
  ]},
  { id: "orange", category: "citrus", zh: "橙子", en: "Orange", aliases: [
    { s: "橙子", lang: "zh" }, { s: "甜橙", lang: "zh" }, { s: "橙皮", lang: "zh" },
    { s: "orange", lang: "en" }, { s: "orange zest", lang: "en" },
  ]},
  { id: "blackcurrant", category: "berry", zh: "黑醋栗", en: "Blackcurrant", aliases: [
    { s: "黑醋栗", lang: "zh" }, { s: "黑加仑", lang: "zh", legacy: true },
    { s: "blackcurrant", lang: "en" }, { s: "cassis", lang: "en" },
  ]},
  { id: "raspberry", category: "berry", zh: "覆盆子", en: "Raspberry", aliases: [
    { s: "覆盆子", lang: "zh" }, { s: "树莓", lang: "zh" }, { s: "红莓", lang: "zh" },
    { s: "raspberry", lang: "en" }, { s: "framboise", lang: "en" },
  ]},
  { id: "mango", category: "tropical", zh: "芒果", en: "Mango", aliases: [
    { s: "芒果", lang: "zh" }, { s: "杧果", lang: "zh" }, { s: "mango", lang: "en" },
  ]},
  { id: "pineapple", category: "tropical", zh: "菠萝", en: "Pineapple", aliases: [
    { s: "菠萝", lang: "zh" }, { s: "凤梨", lang: "zh" }, { s: "pineapple", lang: "en" },
  ]},
  { id: "jasmine", category: "floral", zh: "茉莉", en: "Jasmine", aliases: [
    { s: "茉莉", lang: "zh" }, { s: "茉莉花", lang: "zh" }, { s: "jasmine", lang: "en" },
  ]},
  { id: "rose", category: "floral", zh: "玫瑰", en: "Rose", aliases: [
    { s: "玫瑰", lang: "zh" }, { s: "玫瑰花", lang: "zh" }, { s: "rose", lang: "en" },
  ]},
  { id: "cinnamon", category: "spice", zh: "肉桂", en: "Cinnamon", aliases: [
    { s: "肉桂", lang: "zh" }, { s: "桂皮", lang: "zh" }, { s: "cinnamon", lang: "en" },
  ]},
  { id: "clove", category: "spice", zh: "丁香", en: "Clove", aliases: [
    { s: "丁香", lang: "zh" }, { s: "丁子香", lang: "zh" }, { s: "clove", lang: "en" },
  ]},
  { id: "almond", category: "nut", zh: "杏仁", en: "Almond", aliases: [
    { s: "杏仁", lang: "zh" }, { s: "almond", lang: "en" }, { s: "marzipan", lang: "en" },
  ]},
  { id: "hazelnut", category: "nut", zh: "榛子", en: "Hazelnut", aliases: [
    { s: "榛子", lang: "zh" }, { s: "榛果", lang: "zh" }, { s: "hazelnut", lang: "en" },
  ]},
  { id: "caramel", category: "sweet", zh: "焦糖", en: "Caramel", aliases: [
    { s: "焦糖", lang: "zh" }, { s: "太妃糖", lang: "zh" }, { s: "caramel", lang: "en" }, { s: "toffee", lang: "en" },
  ]},
  { id: "honey", category: "sweet", zh: "蜂蜜", en: "Honey", aliases: [
    { s: "蜂蜜", lang: "zh" }, { s: "蜜香", lang: "zh" }, { s: "honey", lang: "en" },
  ]},
  { id: "dark_chocolate", category: "roast", zh: "黑巧克力", en: "Dark chocolate", aliases: [
    { s: "黑巧克力", lang: "zh" }, { s: "巧克力", lang: "zh" },
    { s: "dark chocolate", lang: "en" }, { s: "chocolate", lang: "en" },
  ]},
  { id: "toasted", category: "roast", zh: "烤香", en: "Toasted", aliases: [
    { s: "烤香", lang: "zh" }, { s: "烘烤香", lang: "zh" }, { s: "面包香", lang: "zh" },
    { s: "toasted", lang: "en" }, { s: "baked", lang: "en" },
  ]},
];

// 醋栗 / currant genuinely changed meaning between batches.
const overrides = [
  { s: "醋栗", lang: "zh", v1: "blackcurrant", v2: "raspberry" },
  { s: "currant", lang: "en", v1: "blackcurrant", v2: "raspberry" },
];

const batchVersion = { R1: "v1", R2: "v1", R3: "v1", R4: "v2", R5: "v2", R6: "v2" };
const batches = [
  { id: "R1", zh: "2024 春季第一批", en: "2024 Spring round 1" },
  { id: "R2", zh: "2024 春季第二批", en: "2024 Spring round 2" },
  { id: "R3", zh: "2024 夏季第一批", en: "2024 Summer round 1" },
  { id: "R4", zh: "2024 夏季第二批", en: "2024 Summer round 2" },
  { id: "R5", zh: "2024 秋季第一批", en: "2024 Autumn round 1" },
  { id: "R6", zh: "2024 秋季第二批", en: "2024 Autumn round 2" },
];

const vocabulary = {
  batches,
  batchVersion,
  categories,
  concepts,
  overrides,
  events: [
    {
      id: "ev-merge",
      type: "alias_merge",
      version: "v1",
      batch: "R1",
      concept: "blackcurrant",
      aliases: ["黑醋栗", "黑加仑"],
      zh: "早期两条别名「黑醋栗」「黑加仑」在合并词表时落入同一术语 blackcurrant。",
      en: "Two early aliases (黑醋栗 / 黑加仑) happened to merge into the same term blackcurrant.",
      status: "validated",
    },
    {
      id: "ev-semantic",
      type: "semantic_change",
      version: "v2",
      batch: "R4",
      concept: "raspberry",
      from: "blackcurrant",
      to: "raspberry",
      aliases: ["醋栗", "currant"],
      zh: "「醋栗 / currant」自 R4 起确实改了含义：早期指黑醋栗，后期评委用它指覆盆子。",
      en: "醋栗 / currant genuinely shifted meaning from R4: earlier blackcurrant, later raspberry.",
      status: "validated_by_sealed",
    },
  ],
};

// 40 judges, each with a flavour bias used by the rescan preference view.
const judges = [];
for (let i = 0; i < 40; i++) {
  const id = "JF" + String(i + 1).padStart(2, "0");
  judges.push({
    id,
    zh: `评委 ${String(i + 1).padStart(2, "0")}`,
    en: `Judge ${String(i + 1).padStart(2, "0")}`,
    biasCategory: categories[Math.floor(rand() * categories.length)].id,
  });
}

const cups = [];
for (let i = 0; i < 24; i++) {
  const id = "C" + String(i + 1).padStart(2, "0");
  const batch = batches[Math.floor(i / 4)].id;
  cups.push({
    id,
    batch,
    zh: `杯样 ${String(i + 1).padStart(2, "0")}`,
    en: `Cup ${String(i + 1).padStart(2, "0")}`,
  });
}
// Fixed ledger cups: two cups from every batch.
const fixedCups = cups.filter((c, i) => i % 4 === 1 || i % 4 === 2).map((c) => c.id);

const conceptW = new Map(concepts.map((c) => [c.id, 0.7 + rand() * 0.7]));
const judgesBias = new Map(judges.map((j) => [j.id, j.biasCategory]));

const zhTemplates = [
  (list) => `${list}的调性很清楚，杯中段干净，回温后层次还在。`,
  (list) => `入口先出来的是${list}，酸质撑得住，尾段收得利落。`,
  (list) => `${list}一路都在，和甜感接得自然，余韵悠长。`,
];
const enTemplates = [
  (list) => `${list} on the nose, clean through the mid-cup, still layered as it cools.`,
  (list) => `${list} up front, with acidity that holds the structure and a tidy finish.`,
  (list) => `${list} throughout, sitting naturally with the sweetness, long finish.`,
];
const zhJoin = (a) => a.join("、");
const enJoin = (a) => a.length === 1 ? a[0] : a.slice(0, -1).join(", ") + " and " + a.at(-1);

const remarks = [];
const truthByRemark = {};

function surfacesFor(concept, batch, wantLang) {
  const version = batchVersion[batch];
  const extraAmbiguous = concept.id === "blackcurrant" || concept.id === "raspberry";
  const eligible = concept.aliases.filter(
    (a) => a.lang === wantLang && (!a.v || a.v.includes(version)) && (!a.legacy || version === "v1"),
  );
  let s = eligible.length ? pick(eligible).s : (concept.aliases.find((a) => a.lang === wantLang)?.s ?? concept.zh);
  if (extraAmbiguous && wantLang === "zh" && chance(0.2)) {
    if (concept.id === "blackcurrant" && version === "v1") s = "醋栗";
    if (concept.id === "raspberry" && version === "v2") s = "醋栗";
  }
  if (extraAmbiguous && wantLang === "en" && chance(0.2)) {
    if (concept.id === "blackcurrant" && version === "v1") s = "currant";
    if (concept.id === "raspberry" && version === "v2") s = "currant";
  }
  return s;
}

let remarkNo = 0;
for (const cup of cups) {
  const version = batchVersion[cup.batch];
  for (const judge of judges) {
    const bias = judgesBias.get(judge.id);
    const weights = concepts.map((c) => conceptW.get(c.id) * (c.category === bias ? 2.4 : 1));
    const k = 3 + Math.floor(rand() * 5);
    const chosen = [];
    const localW = weights.slice();
    for (let n = 0; n < k; n++) {
      let total = localW.reduce((a, b) => a + b, 0);
      let r = rand() * total;
      let idx = 0;
      for (; idx < localW.length; idx++) {
        r -= localW[idx];
        if (r <= 0) break;
      }
      idx = Math.min(idx, localW.length - 1);
      chosen.push(concepts[idx]);
      localW[idx] = 0;
    }
    const lang = chance(0.6) ? "zh" : "en";
    const terms = [];
    const truths = [];
    for (const c of chosen) {
      terms.push(surfacesFor(c, cup.batch, lang));
      truths.push(c.id);
      // The "same judge writes two synonyms in one cup" case.
      let dupChance = 0.12;
      if (c.id === "blackcurrant" && lang === "zh") dupChance = 0.28;
      if (chance(dupChance)) {
        const eligible = c.aliases.filter((a) => a.lang === lang);
        let second = pick(eligible).s;
        if (second === terms.at(-1)) second = eligible.find((a) => a.s !== terms.at(-1))?.s || second + "味";
        terms.push(second);
        truths.push(c.id);
      }
    }
    if (chance(0.03)) { // hand-read raw mention repeated verbatim
      const t = pick(terms);
      const cid = truths[terms.indexOf(t)];
      terms.push(t);
      truths.push(cid);
    }
    remarkNo++;
    const id = "R" + String(remarkNo).padStart(4, "0");
    const list = lang === "zh" ? zhJoin(terms) : enJoin(terms);
    const text = pick(lang === "zh" ? zhTemplates : enTemplates)(list);
    remarks.push({ id, judge: judge.id, cup: cup.id, batch: cup.batch, lang, text, terms });
    truthByRemark[id] = truths;
  }
}

// Sealed hand-read reference: distinct judge-cup per concept/category.
const denom = judges.length * cups.length;
const conceptPairs = {};
const catPairs = {};
for (const c of concepts) conceptPairs[c.id] = new Set();
for (const cat of categories) catPairs[cat.id] = new Set();
for (const r of remarks) {
  const truths = truthByRemark[r.id];
  truths.forEach((cid, i) => {
    const pair = r.judge + "|" + r.cup;
    conceptPairs[cid].add(pair);
    const cat = concepts.find((c) => c.id === cid).category;
    catPairs[cat].add(pair);
    void i;
  });
}
const sealed = {
  denominator: denom,
  concepts: Object.fromEntries(concepts.map((c) => [c.id, {
    pairs: conceptPairs[c.id].size,
    rate: conceptPairs[c.id].size / denom,
  }])),
  categories: Object.fromEntries(categories.map((cat) => [cat.id, {
    pairs: catPairs[cat.id].size,
    rate: catPairs[cat.id].size / denom,
  }])),
  note: "hand-read sealed signatures, independent of the automated lexicon",
};

const ledgerConfig = {
  fixedCups,
  earlyBatches: ["R1", "R2", "R3"],
  lateBatches: ["R4", "R5", "R6"],
  terms: ["黑醋栗", "黑加仑", "醋栗", "currant", "焦糖", "茉莉", "覆盆子"],
};

const write = (name, obj) => {
  fs.writeFileSync(path.join(OUT, name), JSON.stringify(obj, null, 2) + "\n");
  console.log(`wrote ${name}`);
};
write("vocabulary.json", vocabulary);
write("judges.json", judges);
write("cups.json", cups);
write("entries.json", remarks);
write("truth.json", truthByRemark);
write("sealed.json", sealed);
write("ledger.json", ledgerConfig);
console.log(`remarks=${remarks.length} terms=${remarks.reduce((a, r) => a + r.terms.length, 0)} sealedPairs=${denom}`);
