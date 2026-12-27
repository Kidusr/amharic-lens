"use strict";

// The parents page: a read-only summary of what the child has done on this device, built
// from the same saved progress the app writes. All wording and settings come from config.json.
(async () => {
  const cfg = await (await fetch("config.json")).json();
  const words = await (await fetch(cfg.words)).json();
  const byId = new Map(words.map((w) => [w.id, w]));
  const t = (k, vars = {}) => (cfg.text[k] ?? k).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? "");
  const load = (key, fallback) => {
    try { const v = JSON.parse(localStorage.getItem(cfg.storagePrefix + key)); return v ?? fallback; } catch { return fallback; }
  };
  const list = (v) => (Array.isArray(v) ? v : []);
  const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const icon = (name) => { const i = document.createElement("img"); i.src = cfg.icons[name]; i.alt = ""; i.className = "icon"; return i; };
  document.title = t("parentsTitle");
  document.querySelectorAll("[data-t]").forEach((e) => (e.textContent = t(e.dataset.t)));

  const found = list(load("collected", [])).filter((id) => byId.has(id));
  const stars = Number(load("stars", 0)) || 0;
  const days = list(load("days", []));
  const pdays = list(load("practiceDays", []));
  const srs = obj(load("srs", {}));
  const levels = obj(load("levels", {}));
  const heard = list(load("fidelHeard", []));
  const rank = cfg.progress.ranks.filter((r) => stars >= r.xp).at(-1);

  const dayKey = (d) => d.toISOString().slice(0, 10);
  const back = (key, n) => { const d = new Date(key + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - n); return dayKey(d); };
  const today = dayKey(new Date());
  let streak = 0, day = pdays.includes(today) ? today : back(today, 1);
  while (pdays.includes(day)) { streak += 1; day = back(day, 1); }

  // ---------- numbers ----------
  const tiles = [
    ["pStatWords", found.length, t("pOf", { total: words.length }), "badge"],
    ["pStatStars", stars, "", "star"],
    ["pStatRank", rank.am, rank.en, "trophy"],
    ["pStatDays", days.length, "", "check"],
    ["pStatStreak", streak, "", "crown"],
    ["pStatLetters", heard.length, "", "speaker"],
  ];
  let chartSize = 0;
  try { const f = await (await fetch(cfg.fidel.data)).json(); chartSize = f.rows.length * f.orders; } catch { /* offline and never opened */ }
  if (chartSize) tiles[5][2] = t("pOf", { total: chartSize });
  $("stats").replaceChildren(...tiles.map(([label, value, sub, ic]) => {
    const li = el("li", "p-stat lg-panel");
    const v = el("b", "", String(value));
    if (label === "pStatRank") v.lang = "am";
    li.append(icon(ic), el("span", "p-label", t(label)), v, el("span", "p-sub", sub));
    return li;
  }));

  // ---------- calendar ----------
  const cal = $("calendar");
  for (let i = cfg.parents.calendarDays - 1; i >= 0; i--) {
    const k = back(today, i);
    const c = el("span", "p-day" + (days.includes(k) ? " played" : "") + (pdays.includes(k) ? " practised" : ""), String(Number(k.slice(8))));
    c.title = k;
    cal.append(c);
  }

  // ---------- word strength ----------
  let audio;
  const voice = cfg.voices.find((v) => v.id === cfg.defaultVoice) || cfg.voices[0];
  const say = (w) => {
    const src = w.recorded ? `${cfg.recorded.dir}${w.audio}.${w.recorded}` : `${voice.dir}${w.audio}.${voice.ext}`;
    audio?.pause(); audio = new Audio(src); audio.play().catch(() => {});
  };
  const groups = { pStrong: [], pLearning: [], pWeak: [], pNew: [] };
  found.forEach((id) => {
    const s = srs[id];
    if (!s) groups.pNew.push(id);
    else if (s.box >= cfg.parents.strongBox) groups.pStrong.push(id);
    else if (s.box >= 1) groups.pLearning.push(id);
    else groups.pWeak.push(id);
  });
  $("strength").replaceChildren(...Object.entries(groups).map(([key, ids]) => {
    const box = el("div", "p-group " + key);
    const h = el("h3"); h.append(el("span", "", t(key)), el("span", "p-count", String(ids.length)));
    box.append(h);
    if (!ids.length) { box.append(el("p", "hint", t("pEmpty"))); return box; }
    const ul = el("ul", "p-words");
    ids.slice(0, cfg.parents.wordsShown).forEach((id) => {
      const w = byId.get(id);
      const b = el("button", "p-word");
      b.type = "button";
      if (w.image) { const img = document.createElement("img"); img.src = w.image; img.alt = ""; img.loading = "lazy"; b.append(img); }
      const am = el("b", "", w.am); am.lang = "am";
      b.append(am, el("span", "", w.en));
      b.addEventListener("click", () => say(w));
      const li = el("li"); li.append(b); ul.append(li);
    });
    box.append(ul);
    if (ids.length > cfg.parents.wordsShown) box.append(el("p", "hint", t("pMore", { n: ids.length - cfg.parents.wordsShown })));
    return box;
  }));

  // ---------- games and topics ----------
  const bar = (label, pct, note, img) => {
    const li = el("li", "p-bar");
    if (img) { const i = document.createElement("img"); i.src = img; i.alt = ""; i.className = "p-art"; li.append(i); }
    const body = el("div");
    const top = el("div", "p-bar-top"); top.append(el("b", "", label), el("span", "", note));
    const track = el("span", "bar"); const fill = el("i"); fill.style.setProperty("--fill", `${Math.round(pct * 100)}%`); track.append(fill);
    body.append(top, track); li.append(body);
    return li;
  };
  const gameCfg = (id) => (id === "bubble" ? cfg.play : cfg[id]);
  $("games").replaceChildren(...cfg.games.map((g) => {
    const lv = gameCfg(g.id).levels, s = list(levels[g.id]);
    const done = s.filter((x) => x >= cfg.progress.unlockStars).length;
    const key = "game" + g.id[0].toUpperCase() + g.id.slice(1) + "Name";
    return bar(t(key), done / lv.length, t("pLevels", { done, total: lv.length, stars: s.reduce((a, x) => a + (x || 0), 0) }), g.art);
  }));
  $("albums").replaceChildren(...cfg.categories.map((c) => {
    const ws = words.filter((w) => w.category === c.id);
    const have = ws.filter((w) => found.includes(w.id)).length;
    const cover = byId.get(c.cover)?.image;
    return bar(`${c.am} · ${c.en}`, ws.length ? have / ws.length : 0, `${have} / ${ws.length}`, cover);
  }));
})();
