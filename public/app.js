/* Flavour cupping wall — client. */
const state = {
  lang: "zh",
  wall: null,
  catFilter: "all",
  selected: new Set(),
  merges: [], // [{surface, concept}]
  seal: null,
  ledger: null,
  populationSurface: null,
  rescan: null,
  teaching: null,
};

const t = () => I18N[state.lang];
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const pct = (x, d = 2) => (x * 100).toFixed(d) + "%";
const pp = (x) => (x * 100).toFixed(3) + "pp";

async function api(path, params = {}) {
  const url = new URL(path, location.origin);
  for (const [k, v] of Object.entries(params)) {
    if (v == null) continue;
    url.searchParams.set(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.json();
}

function mergesParam() {
  return state.merges.length ? JSON.stringify(state.merges) : null;
}

// ---------- language ----------
function applyLang(lang) {
  state.lang = lang;
  document.documentElement.lang = lang === "zh" ? "zh" : "en";
  $("#lang-zh").classList.toggle("active", lang === "zh");
  $("#lang-en").classList.toggle("active", lang === "en");
  for (const el of document.querySelectorAll("[data-i18n]")) {
    const key = el.dataset.i18n;
    if (t()[key]) el.textContent = t()[key];
  }
  renderStatics();
  refresh();
  if (state.teaching) renderTeaching(state.teaching);
}
function renderStatics() {
  $("#wall-grid").dataset.empty = t().none;
  const sel = $("#cat-filter");
  sel.innerHTML = `<option value="all">${esc(t().allCats)}</option>` +
    (state.wall ? state.wall.categories.map((c) => `<option value="${c.id}" ${state.catFilter === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("") : "");
  sel.value = state.catFilter;
  renderLegend();
}

function renderLegend() {
  const colors = ["#d8a24a", "#6fc2b0", "#8b9bd8", "#c98cc4", "#8fbf73"];
  $("#legend").innerHTML = `
    <span><i class="dot" style="background:var(--accent)"></i>${esc(t().rate)}</span>
    <span><i class="dot" style="background:var(--accent-2)"></i>${esc(t().sealed)}</span>
    <span><i class="dot" style="background:var(--bad)"></i>${esc(t().deviationBad)}</span>
    <span>${esc(t().wallHint)}</span>`;
  void colors;
}

function renderStats() {
  if (!state.wall) return;
  const entries = state.wall.entries.length;
  const judges = new Set(state.wall.entries.map((e) => e.judge)).size;
  const cups = new Set(state.wall.entries.map((e) => e.cup)).size;
  $("#stats").innerHTML = [
    [t().stats.entries, entries.toLocaleString()],
    [t().stats.judges, judges],
    [t().stats.cups, cups],
    [t().stats.denom, state.wall.denominator.toLocaleString()],
  ].map(([k, v]) => `<div class="stat"><div class="k">${esc(k)}</div><div class="v">${v}</div></div>`).join("");
}

// ---------- wall ----------
function renderWall() {
  if (!state.wall) return;
  renderStats();
  const lang = state.lang;
  const grid = $("#wall-grid");
  const cards = state.wall.concepts
    .filter((c) => state.catFilter === "all" || c.category === state.catFilter)
    .sort((a, b) => b.rate - a.rate);

  grid.innerHTML = cards.map((c) => {
    const cat = state.wall.categories.find((x) => x.id === c.category);
    const selected = c.aliases.filter((s) => state.selected.has(s));
    const aliases = c.aliases.map((s) => {
      const on = state.selected.has(s);
      const split = state.merges.some((m) => m.surface === s && m.concept === "__split__");
      return `<span class="alias ${on ? "on" : ""} ${split ? "split" : ""}" data-alias="${esc(s)}" title="${esc(s)}">${esc(s)}</span>`;
    }).join("");
    const maxRate = Math.max(c.rate, c.sealed, 0.01);
    const bad = !c.isSplit && c.sealedDeviationPp >= 0.1;
    const manualInto = c.manual.length;
    const mergeBtn = selected.length >= 2
      ? `<button class="solid" data-merge="${c.isSplit ? c.canonical : c.id}">${esc(t().merge)}</button>`
      : selected.length === 0
        ? `<button class="ghost" data-pick="${c.aliases[0] ? esc(c.aliases[0]) : ""}">${esc(t().merge)}</button>`
        : `<button class="ghost" disabled>${esc(t().selectHint)}</button>`;
    const splitBtn = !c.isSplit && c.aliases.length >= 2 && c.manual.length === 0
      ? `<button class="ghost" data-split="${c.id}">${esc(t().splitOne)}</button>` : "";
    return `
      <div class="card ${bad ? "hot" : ""} ${c.isSplit ? "is-split" : ""}">
        <div class="card-head">
          <div>
            <div class="card-title">${esc(c.name)}${c.isSplit ? ` <span class="pill">${esc(t().splitMark)}</span>` : ""}</div>
            <div class="card-cat">${esc(cat ? cat.name : c.category)}</div>
          </div>
          <div style="text-align:right">
            <div class="rate"><span class="r">${pct(c.rate)}</span></div>
            ${c.isSplit
              ? `<div class="deviation">${esc(t().splitHint)}</div>`
              : `<div class="deviation ${bad ? "bad" : ""}">${esc(t().sealed)} ${pct(c.sealed)} · ${pp(c.sealedDeviationPp)}</div>`}
          </div>
        </div>
        <div class="bar"><i style="width:${(c.rate / maxRate) * 100}%"></i>${c.isSplit ? "" : `<b style="left:calc(${(c.sealed / maxRate) * 100}% - 1px)"></b>`}</div>
        <div class="aliases">${aliases}</div>
        ${manualInto ? `<div class="merged-note">${manualInto} ${esc(t().mergedInto)}</div>` : ""}
        <div class="card-actions">
          ${mergeBtn}
          ${splitBtn}
          <button class="ghost" data-entries="${c.id}">${esc(t().viewEntries)}</button>
        </div>
      </div>`;
  }).join("");

  for (const el of grid.querySelectorAll("[data-alias]")) {
    el.addEventListener("click", () => {
      const s = el.dataset.alias;
      if (state.selected.has(s)) state.selected.delete(s);
      else state.selected.add(s);
      renderWall();
    });
  }
  for (const el of grid.querySelectorAll("[data-merge]")) {
    el.addEventListener("click", () => mergeInto(el.dataset.merge));
  }
  for (const el of grid.querySelectorAll("[data-split]")) {
    el.addEventListener("click", () => {
      const cid = el.dataset.split;
      const c = state.wall.concepts.find((x) => x.id === cid);
      if (!c) return;
      const keep = c.aliases[0];
      state.merges = state.merges.filter((m) => !c.aliases.includes(m.surface));
      for (const s of c.aliases) if (s !== keep) state.merges.push({ surface: s, concept: "__split__" });
      state.selected.clear();
      refresh();
    });
  }
  for (const el of grid.querySelectorAll("[data-pick]")) {
    el.addEventListener("click", () => {
      const s = el.dataset.pick;
      if (s) state.selected.add(s);
      renderWall();
    });
  }
  for (const el of grid.querySelectorAll("[data-entries]")) {
    el.addEventListener("click", () => openEntries(el.dataset.entries));
  }
}

function mergeInto(conceptId) {
  const picked = [...state.selected];
  if (picked.length < 2) return;
  for (const s of picked) {
    state.merges = state.merges.filter((m) => m.surface !== s);
    state.merges.push({ surface: s, concept: conceptId });
  }
  state.selected.clear();
  refresh();
}

async function refresh() {
  const [wall, ledger, rescan] = await Promise.all([
    api("/api/wall", { lang: state.lang, merges: mergesParam() }),
    api("/api/ledger", { lang: state.lang }),
    api("/api/rescan", { lang: state.lang }),
  ]);
  state.wall = wall;
  state.ledger = ledger;
  state.rescan = rescan;
  renderStatics();
  renderWall();
  renderLedger();
  renderRescan();
  if (state.seal) renderSeal(state.seal);
}

// ---------- entries drawer ----------
async function openEntry(id) {
  const data = await api("/api/entry", { id });
  if (!data.ok) return;
  const e = data.entry;
  const lang = state.lang;
  const who = lang === "zh" ? e.judge.zh : e.judge.en;
  const cup = lang === "zh" ? e.cup.zh : e.cup.en;
  const terms = e.parsed.map((p) => `<span class="term">${esc(p.surface)}<small>${esc(conceptName(p.concept))}</small></span>`).join("");
  $("#drawer-title").textContent = t().rawTitle;
  $("#drawer-body").innerHTML = `
    <div class="meta">
      <span class="chip">${esc(who)} · ${esc(e.judge.id)}</span>
      <span class="chip">${esc(cup)} · ${esc(e.cup.id)}</span>
      <span class="chip">${esc(t().batch)} ${esc(e.batch)}</span>
      <span class="chip">${e.lang.toUpperCase()}</span>
    </div>
    <div class="raw">${esc(e.text)}</div>
    <h4 style="margin:0;font-size:13px">${esc(t().aliasList)}</h4>
    <div class="terms-list">${terms}</div>
    <div class="merged-note">${esc(t().sealTruth)}: ${e.truth.map((c) => esc(conceptName(c))).join(" · ")}</div>`;
  toggleDrawer(true);
}

function conceptName(cid) {
  if (cid.startsWith("own:")) return cid.slice(4);
  const c = state.wall?.concepts.find((x) => x.id === cid);
  if (c) return c.name;
  const g = state.wall?.aliasGroups.find((x) => x.concept === cid);
  if (!g) return cid;
  return state.lang === "zh" ? g.zh : g.en;
}

function openEntries(conceptId) {
  const lang = state.lang;
  const rows = state.wall.entries.filter((e) => e.parsed.some((p) => p.concept === conceptId));
  $("#drawer-title").textContent = `${t().viewEntries} · ${conceptName(conceptId)}`;
  $("#drawer-body").innerHTML = rows.length
    ? `<div class="entrylist">${rows.map((e) => {
        const who = lang === "zh" ? e.judgeZh : e.judgeEn;
        const cup = lang === "zh" ? e.cupZh : e.cupEn;
        return `<div class="entryrow" data-id="${e.id}">
          <span class="who">${esc(who)}<br>${esc(cup)}</span>
          <span class="txt">${esc(e.text)}</span>
          <span class="tg">${e.parsed.filter((p) => p.concept === conceptId).map((p) => esc(p.surface)).join(" ")}</span>
        </div>`;
      }).join("")}</div>`
    : `<div class="empty">${esc(t().noEntries)}</div>`;
  for (const row of $("#drawer-body").querySelectorAll("[data-id]")) {
    row.addEventListener("click", () => openEntry(row.dataset.id));
  }
  toggleDrawer(true);
}

function toggleDrawer(open) {
  $("#drawer").classList.toggle("open", open);
  $("#drawer").setAttribute("aria-hidden", open ? "false" : "true");
  $("#scrim").hidden = !open;
}

// ---------- seal checks ----------
async function runSeal() {
  const btn = $("#run-seal");
  btn.disabled = true;
  try {
    const data = await api("/api/benchmark");
    state.seal = data;
    renderSeal(data);
  } catch (err) {
    $("#seal-body").innerHTML = `<div class="err">${esc(err.message)}</div>`;
  } finally {
    btn.disabled = false;
  }
}

function passPill(ok) {
  return `<span class="pill ${ok ? "ok" : "warn"}">${ok ? esc(t().labels.pass) : esc(t().labels.fail)}</span>`;
}

function renderSeal(d) {
  const L = t().labels;
  const b = t().sealBlocks;
  const split = d.split;
  const inj = d.injection;
  const aud = d.audit;

  const baselineRows = d.baseline.rows.map((r) => {
    const cat = state.wall?.categories.find((c) => c.id === r.category);
    return `<tr><td>${esc(cat ? cat.name : r.category)}</td>
      <td class="num">${pct(r.actual)}</td><td class="num">${pct(r.sealed)}</td>
      <td class="num">${pp(r.deviationPp)}</td></tr>`;
  }).join("");

  const splitBlocks = split.unmerged.parts.map((p) => `${esc(p.concept.split(":")[2])}: ${pct(p.rate)}`).join(" · ");

  const auditSurfaces = aud.surfaces.map((s) =>
    `<tr><td>${esc(s.surface)}</td><td class="num">${s.entries}</td><td class="num">${s.pairs}</td>
      <td class="num">${s.wrongPairs}</td><td>${s.versionMapped ? `<span class="semantic">${esc(t().semanticYes)}</span>` : esc(t().semanticNo)}</td>
      <td><button class="ghost" data-inspect="${esc(s.surface)}">${esc(t().pairInspect)}</button></td></tr>`).join("");

  $("#seal-body").innerHTML = `
    <div class="seal-block">
      <h3>${esc(b.split)} ${passPill(split.ok)}</h3>
      <div class="kv">
        <div class="item"><div class="k">${esc(t().unmerged)}</div><div class="v">${pct(split.unmerged.rate)}</div>
          <div class="deviation ${split.unmerged.ok ? "" : "bad"}">${esc(L.target)} ${pct(split.unmerged.sealed)} · ${pp(split.unmerged.deviationPp)}</div></div>
        <div class="item"><div class="k">${esc(t().mergedRate)}</div><div class="v">${pct(split.merged.rate)}</div>
          <div class="deviation ${split.merged.ok ? "" : "bad"}">${esc(L.target)} ${pct(split.merged.sealed)} · ${pp(split.merged.deviationPp)}</div></div>
        <div class="item"><div class="k">${esc(b.lang)}</div><div class="v">${pp(split.languageSwitch.deltaPp)}</div>
          <div class="deviation ${split.languageSwitch.ok ? "" : "bad"}">zh ${pct(split.languageSwitch.zh)} / en ${pct(split.languageSwitch.en)}</div></div>
        <div class="item"><div class="k">${esc(t().labels.category)} ${esc(L.dev)}</div><div class="v">${pp(split.categoryMaxDeviationPp)}</div></div>
      </div>
      <table class="mini"><thead><tr><th>${esc(L.category)}</th><th style="text-align:right">${esc(L.rate)}</th><th style="text-align:right">${esc(L.target)}</th><th style="text-align:right">${esc(L.dev)}</th></tr></thead><tbody>${baselineRows}</tbody></table>
      <div class="hint">${esc(splitBlocks)}</div>
    </div>

    <div class="seal-block">
      <h3>${esc(b.inject)} ${passPill(inj.ok)}</h3>
      <div class="kv">
        <div class="item"><div class="k">${esc(L.before)}</div><div class="v">${pct(inj.beforeRate)}</div></div>
        <div class="item"><div class="k">${esc(L.after)}</div><div class="v">${pct(inj.afterRate)}</div></div>
        <div class="item"><div class="k">${esc(L.delta)}</div><div class="v">+${pp(inj.deltaPp)}</div></div>
        <div class="item"><div class="k">${esc(L.target)} ${esc(L.delta)}</div><div class="v">${pp((inj.sealedAfter - inj.sealedBefore) * 100)}</div></div>
      </div>
    </div>

    <div class="seal-block">
      <h3>${esc(b.audit)} ${passPill(aud.ok)}</h3>
      <div class="kv">
        <div class="item"><div class="k">${esc(L.decl)}</div><div class="v">${pct(aud.declRate)}</div>
          <div class="deviation ${aud.sealedDeviationPp >= 0.1 ? "bad" : ""}">${esc(L.target)} ${pct(aud.sealed)} · ${pp(aud.sealedDeviationPp)}</div></div>
        <div class="item"><div class="k">${esc(L.deflated)}</div><div class="v">${pct(aud.deflatedRate)}</div>
          <div class="deviation ${aud.deflatedDeviationPp >= 0.1 ? "bad" : ""}">${pp(aud.deflatedDeviationPp)}</div></div>
        <div class="item"><div class="k">${esc(L.inflation)}</div><div class="v">${aud.inflationPairs}</div></div>
        <div class="item"><div class="k">${esc(L.old)}</div><div class="v">${aud.oldSurfaces.map(esc).join(" · ")}</div></div>
      </div>
      <table class="mini"><thead><tr><th>${esc(t().auditSurface)}</th><th style="text-align:right">${esc(t().mentions)}</th><th style="text-align:right">${esc(t().stats.denom)}</th><th style="text-align:right">${esc(L.inflation)}</th><th>${esc(t().labels.old)}</th><th></th></tr></thead><tbody>${auditSurfaces}</tbody></table>
      <div class="hint">${esc(aud.note)}</div>
    </div>`;

  for (const btn of $("#seal-body").querySelectorAll("[data-inspect]")) {
    btn.addEventListener("click", () => inspectSurface(btn.dataset.inspect));
  }
}

function inspectSurface(surface) {
  const aud = state.seal?.audit;
  if (!aud) return;
  const row = aud.surfaces.find((s) => s.surface === surface);
  if (!row) return;
  const pairs = (row.wrongPairIds || []).slice(0, 50);
  const lang = state.lang;
  $("#drawer-title").textContent = `${t().rawTitle} · ${surface}`;
  $("#drawer-body").innerHTML = `<div class="entrylist">${pairs.map((pair) => {
    const [judge, cup] = pair.split("|");
    const entry = state.wall.entries.find((e) => e.judge === judge && e.cup === cup);
    if (!entry) return "";
    const who = lang === "zh" ? entry.judgeZh : entry.judgeEn;
    const cname = lang === "zh" ? entry.cupZh : entry.cupEn;
    return `<div class="entryrow" data-id="${entry.id}">
      <span class="who">${esc(who)}<br>${esc(cname)}</span>
      <span class="txt">${esc(entry.text)}</span>
      <span class="tg">${esc(surface)}</span></div>`;
  }).join("")}</div>`;
  for (const row of $("#drawer-body").querySelectorAll("[data-id]")) {
    row.addEventListener("click", () => openEntry(row.dataset.id));
  }
  toggleDrawer(true);
}

// ---------- ledger ----------
function renderLedger() {
  if (!state.ledger || !state.wall) return;
  const L = t();
  const cleanBody = state.ledger.rows.map((row) => {
    const cell = (c) => `<div class="cell ${c.annotated ? "flagged" : ""} ${c.semanticChange ? "changed" : ""}" data-surface="${esc(c.surface)}" data-period="${c.period}">
      <div class="a">${pct(c.share)}</div>
      <div class="b">${pct(c.trueRate)} · ${c.denom}</div>
    </div>`;
    const e = row.cells.find((x) => x.period === "early");
    const l = row.cells.find((x) => x.period === "late");
    const sem = row.cells[0].semanticChange
      ? `<span class="semantic">${esc(L.semanticYes)}</span><div class="sub">${esc(row.cells[0].semanticNote)}</div>`
      : esc(L.semanticNo);
    return `<tr>
      <td><b>${esc(row.surface)}</b><div class="sub">${row.lang.toUpperCase()}</div></td>
      <td>${cell(e)}</td><td>${e.annotated ? `<span class="pill warn">${esc(L.ledgerCols.flag)}</span>` : ""}</td>
      <td>${cell(l)}</td><td>${l.annotated ? `<span class="pill warn">${esc(L.ledgerCols.flag)}</span>` : ""}</td>
      <td style="text-align:left">${sem}</td></tr>`;
  }).join("");

  $("#ledger-table").innerHTML = `<thead>
      <tr><th rowspan="2">${esc(L.ledgerCols.term)}</th>
      <th colspan="2" class="grp">early</th><th colspan="2" class="grp">late</th>
      <th rowspan="2">${esc(L.ledgerCols.semantic)}</th></tr>
      <tr><th>${esc(L.ledgerCols.earlyShare)}</th><th>${esc(L.ledgerCols.earlyTrue)}</th>
      <th>${esc(L.ledgerCols.lateShare)}</th><th>${esc(L.ledgerCols.lateTrue)}</th></tr>
    </thead><tbody>${cleanBody}</tbody>`;

  for (const cell of $("#ledger-table").querySelectorAll(".cell")) {
    cell.addEventListener("click", () => openPopulation(cell.dataset.surface, cell.dataset.period));
  }
  if (state.populationSurface) openPopulation(state.populationSurface.surface, state.populationSurface.period, true);
}

async function openPopulation(surface, period, silent = false) {
  state.populationSurface = { surface, period };
  const pop = await api("/api/ledger/population", { surface, period });
  if (!pop) { $("#population").innerHTML = ""; return; }
  const L = t();
  $("#population").innerHTML = `<div class="pop-card">
    <h4>${esc(L.popTitle)} · ${esc(surface)} · ${esc(period)}</h4>
    <div class="meta">
      <span class="chip">${esc(L.popScope)}: ${esc(pop.cupScope)}</span>
      <span class="chip">${esc(L.popBatches)}: ${esc(pop.batches.join(", "))}</span>
      <span class="chip">${esc(L.popDenom)}: ${pop.denominator}</span>
    </div>
    <div class="hint">${esc(L.cup)}: ${esc(pop.cups.join(", "))}</div>
    <div class="chips">${pop.judges.map((j) => `<span class="chip">${esc(j)}</span>`).join("")}</div>
  </div>`;
  if (!silent) $("#population").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// ---------- rescan ----------
function renderRescan() {
  if (!state.rescan) return;
  const L = t();
  const r = state.rescan;
  const prefs = r.preference.map((p) => `<div class="p">
      <div class="k">${esc(state.lang === "zh" ? p.zh : p.en)}</div>
      <div class="v">${p.raw}</div>
      <div class="k">${p.preferenceWeight.toFixed(2)}</div>
    </div>`).join("");
  const rows = r.judges.map((j) => `<tr>
      <td>${esc(state.lang === "zh" ? j.zh : j.en)}<div class="sub">${esc(j.judge)}</div></td>
      <td class="num">${j.cups}</td>
      <td class="num">${j.terms}</td>
      <td><span class="swatch" style="background:${j.aligned ? "var(--good)" : "var(--bad)"}"></span>${esc(j.top ? (state.lang === "zh" ? j.top.zh : j.top.en) : "—")}</td>
      <td>${j.aligned ? `<span class="pill ok">${esc(L.aligned)}</span>` : `<span class="pill warn">${esc(L.drift)}</span>`}</td>
    </tr>`).join("");
  $("#rescan").innerHTML = `
    <div class="seal-block" style="padding:0;background:transparent;border:0">
      <h3>${esc(L.rescanPref)}</h3>
      <div class="pref">${prefs}</div>
    </div>
    <div class="judutable">
      <table><thead><tr><th>${esc(L.rescanJudge)}</th><th style="text-align:right">${esc(L.cup)}</th>
        <th style="text-align:right">${esc(L.mentions)}</th><th>${esc(L.topPref)}</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table>
    </div>`;
}

// ---------- teaching cards ----------
async function runTeaching() {
  const btn = $("#run-teaching");
  btn.disabled = true;
  try {
    const data = await api("/api/teaching");
    state.teaching = data;
    renderTeaching(data);
  } catch (err) {
    $("#teaching-body").innerHTML = `<div class="err">${esc(err.message)}</div>`;
  } finally {
    btn.disabled = false;
  }
}

function teachingStatusPill(status) {
  const L = t();
  if (status === "enrolled") return `<span class="pill ok">${esc(L.enrolled)}</span>`;
  if (status === "pending") return `<span class="pill warn">${esc(L.pendingStatus)}</span>`;
  return `<span class="pill">${esc(L.belowThreshold)}</span>`;
}

function renderTeaching(d) {
  const L = t();
  const B = L.teachingBlocks;
  const lang = state.lang;
  const cname = (cid) => {
    const c = state.wall?.concepts.find((x) => x.id === cid);
    return c ? c.name : cid;
  };

  const issuanceRows = d.issuance.cards.map((c) => `
    <tr>
      <td>${esc(c.cardId)}</td>
      <td>${esc(lang === "zh" ? c.zh : c.en)}<div class="sub">${esc(c.concept)}</div></td>
      <td class="num">${c.judgeCount}/${c.denominator}</td>
      <td class="num">${pct(c.judgeRate)}</td>
      <td class="num">${pct(c.threshold, 0)}</td>
      <td>${teachingStatusPill(c.status)}</td>
      <td style="text-align:left">${c.surfaces.slice(0, 4).map((s) => `<span class="chip">${esc(s.surface)}</span>`).join(" ")}</td>
    </tr>`).join("");

  const pendingRows = d.issuance.pendingCards.map((c) => `
    <tr>
      <td>${esc(c.cardId)}</td>
      <td><b>${esc(c.surface)}</b><div class="sub">${c.lang.toUpperCase()}</div></td>
      <td class="num">${c.judgeCount}/${c.denominator}</td>
      <td class="num">${pct(c.judgeRate)}</td>
      <td style="text-align:left">${c.candidates.map((cid) => `<span class="chip">${esc(cname(cid))}</span>`).join(" ")}</td>
      <td>${teachingStatusPill(c.status)}</td>
    </tr>`).join("");

  const consistencyRows = d.consistency.rows.map((r) => `
    <tr>
      <td>${esc(lang === "zh" ? r.zh : r.en)}</td>
      <td class="num">${r.oneTermJudges}</td>
      <td class="num">${r.threeTermJudges}</td>
      <td class="num">${pct(r.oneTermRate)}</td>
      <td class="num">${pct(r.threeTermRate)}</td>
      <td class="num">${pp(r.deltaPp)}</td>
      <td>${r.sameJudges ? `<span class="pill ok">${esc(L.labels.pass)}</span>` : `<span class="pill warn">${esc(L.labels.fail)}</span>`}</td>
    </tr>`).join("");

  const ts = d.thresholdCrossing;
  const ph = d.pendingHold;
  const tr = d.trace;
  const traceRows = tr.cards.map((c) => `
    <tr>
      <td>${esc(c.cardId)}</td>
      <td>${esc(cname(c.concept))}</td>
      <td class="num">${c.events}</td>
      <td style="text-align:left">${c.surfaces.map((s) => `<span class="chip">${esc(s)}</span>`).join(" ")}</td>
    </tr>`).join("");

  $("#teaching-body").innerHTML = `
    <div class="seal-block">
      <h3>${esc(B.issuance)} ${passPill(d.issuance.enrolled.length > 0 && d.issuance.pendingCards.length === d.pendingRegistry.length)}</h3>
      <div class="judutable"><table>
        <thead><tr><th>${esc(L.cardId)}</th><th>${esc(L.judge)}</th><th style="text-align:right">${esc(L.independentJudges)}</th>
          <th style="text-align:right">${esc(L.judgeRate)}</th><th style="text-align:right">${esc(L.thresholdCol)}</th><th></th><th>${esc(L.aliasList)}</th></tr></thead>
        <tbody>${issuanceRows}${pendingRows}</tbody>
      </table></div>
    </div>

    <div class="seal-block">
      <h3>${esc(B.consistency)} ${passPill(d.consistency.ok)}</h3>
      <div class="kv">
        <div class="item"><div class="k">${esc(L.maxDelta)}</div><div class="v">${pp(d.consistency.maxDeltaPp)}</div>
          <div class="deviation">&lt; ${pp(d.consistency.rateTolerancePp)}</div></div>
        <div class="item"><div class="k">${esc(L.cardStable)}</div><div class="v">${d.consistency.sameEnrolled ? `<span class="pill ok">${esc(L.labels.pass)}</span>` : `<span class="pill warn">${esc(L.labels.fail)}</span>`}</div>
          <div class="deviation">${d.consistency.enrolledIds.length} · ${esc(L.cardId)}</div></div>
      </div>
      <div class="judutable"><table>
        <thead><tr><th>${esc(L.judge)}</th><th style="text-align:right">${esc(L.oneTerm)}</th><th style="text-align:right">${esc(L.threeTerm)}</th>
          <th style="text-align:right">${esc(L.oneTerm)} ${esc(L.rate)}</th><th style="text-align:right">${esc(L.threeTerm)} ${esc(L.rate)}</th>
          <th style="text-align:right">Δ</th><th></th></tr></thead>
        <tbody>${consistencyRows}</tbody>
      </table></div>
      <div class="hint">${esc(d.consistency.note)}</div>
    </div>

    <div class="seal-block">
      <h3>${esc(B.threshold)} ${passPill(ts.ok)}</h3>
      <div class="kv">
        <div class="item"><div class="k">${esc(L.beforeInjection)}</div><div class="v">${pct(ts.before.judgeRate)}</div>
          <div class="deviation">${ts.before.judgeCount}/${ts.before.denominator} · ${teachingStatusPill(ts.before.status)}</div></div>
        <div class="item"><div class="k">${esc(L.afterInjection)}</div><div class="v">${pct(ts.after.judgeRate)}</div>
          <div class="deviation">${ts.after.judgeCount}/${ts.after.denominator} · ${teachingStatusPill(ts.after.status)}</div></div>
        <div class="item"><div class="k">${esc(L.cardId)}</div><div class="v" style="font-size:14px">${esc(ts.before.cardId)}</div>
          <div class="deviation">${ts.priorCardsStable ? esc(L.cardStable) : ""}</div></div>
      </div>
      <div class="hint">${esc(ts.note)}</div>
    </div>

    <div class="seal-block">
      <h3>${esc(B.pending)} ${passPill(ph.ok)}</h3>
      <div class="kv">
        <div class="item"><div class="k">${esc(L.pendingCandidates)}</div><div class="v" style="font-size:13px">${ph.candidates.map((c) => `<span class="chip">${esc(cname(c))}</span>`).join(" ")}</div></div>
        <div class="item"><div class="k">${esc(L.judgeRate)}</div><div class="v">${pct(ph.judgeRate)}</div>
          <div class="deviation">${ph.judgeCount}/${ph.denominator} · ≥ ${pct(ph.threshold, 0)} ${esc(L.pendingStatus)}</div></div>
      </div>
      <div class="hint">${esc(ph.note)}</div>
    </div>

    <div class="seal-block">
      <h3>${esc(B.trace)} ${passPill(tr.eventCount === tr.plantedCount)}</h3>
      <div class="kv">
        <div class="item"><div class="k">${esc(L.tracePlanted)}</div><div class="v">${tr.plantedCount}</div></div>
        <div class="item"><div class="k">${esc(L.traceRecovered)}</div><div class="v">${tr.eventCount}</div></div>
        <div class="item"><div class="k">${esc(L.legacyWeight)} → ${esc(L.correctedWeight)}</div><div class="v">2 → 1</div></div>
      </div>
      <div class="judutable"><table>
        <thead><tr><th>${esc(L.cardId)}</th><th>${esc(L.judge)}</th><th style="text-align:right">${esc(L.traceEvents)}</th><th>${esc(L.aliasList)}</th></tr></thead>
        <tbody>${traceRows}</tbody>
      </table></div>
      <div class="hint">${esc(L.traceClean)}</div>
    </div>`;
}

// ---------- wiring ----------
$("#lang-zh").addEventListener("click", () => applyLang("zh"));
$("#lang-en").addEventListener("click", () => applyLang("en"));
$("#cat-filter").addEventListener("change", (e) => { state.catFilter = e.target.value; renderWall(); });
$("#clear-merges").addEventListener("click", () => { state.merges = []; state.selected.clear(); refresh(); });
$("#run-seal").addEventListener("click", runSeal);
$("#run-teaching").addEventListener("click", runTeaching);
$("#drawer-close").addEventListener("click", () => toggleDrawer(false));
$("#scrim").addEventListener("click", () => toggleDrawer(false));

applyLang("zh");
