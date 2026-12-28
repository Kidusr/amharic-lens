"use strict";

// Game hub (rank, challenges, games), level maps, Memory Match, Letter Builder and the
// Sticker Book. Every level, challenge, rank and message comes from config.json.
// Daily practice lives in practice.js. Uses shared helpers from app.js: cfg, state, els, text, play, icon, setPicture, collect,
// successChime, loadJSON, saveJSON, shuffle, gamePool, startGame, stopGame.

const hub = {
  menu: document.getElementById("gameMenu"),
  cards: document.getElementById("gameCards"),
  rank: document.getElementById("rankCard"),
  challenges: document.getElementById("challenges"),
  back: document.getElementById("backToGames"),
  backLabel: document.getElementById("backLabel"),
  map: document.getElementById("levelMap"),
  boards: { bubble: document.getElementById("game"), memory: document.getElementById("memory"), letters: document.getElementById("letters") },
  current: null,   // game id
  view: "menu",    // menu | map | play
};

// Each game's settings live under its own key: bubble -> cfg.play, others -> cfg[id].
const gameCfg = (id) => (id === "bubble" ? cfg.play : cfg[id]);
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// ---------- progress (stars per level, stats, claimed challenges, days played) ----------
const progress = { levels: {}, stats: {}, claimed: [], days: [] };

function initProgress() {
  // Damaged saved data falls back to a fresh start for that piece instead of breaking the games.
  const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const list = (v) => (Array.isArray(v) ? v : []);
  progress.levels = obj(loadJSON("levels", {}));
  progress.stats = obj(loadJSON("stats", {}));
  progress.claimed = list(loadJSON("claimed", []));
  progress.days = list(loadJSON("days", []));
  practice.init();
  const today = new Date().toISOString().slice(0, 10);
  if (!progress.days.includes(today)) { progress.days.push(today); saveJSON("days", progress.days); }
}

function resetProgress() {
  progress.levels = {}; progress.stats = {}; progress.claimed = [];
  ["levels", "stats", "claimed"].forEach((k) => saveJSON(k, k === "claimed" ? [] : {}));
  practice.reset();
}

function bumpStat(key, n = 1) {
  progress.stats[key] = (progress.stats[key] || 0) + n;
  saveJSON("stats", progress.stats);
}

const levelStars = (game) => progress.levels[game] || [];

function isUnlocked(game, i) {
  return i === 0 || (levelStars(game)[i - 1] || 0) >= cfg.progress.unlockStars;
}

function addStars(n) {
  if (!n) return;
  const before = currentRank();
  state.stars += n;
  saveJSON("stars", state.stars);
  els.stars.textContent = state.stars;
  const after = currentRank();
  if (after !== before) { toast(text("newRank", { rank: `${after.am} · ${after.en}` })); confetti(null, cfg.confetti.rankSize); }
}

function currentRank() {
  return cfg.progress.ranks.filter((r) => state.stars >= r.xp).at(-1);
}

// Numbers that challenges count.
function metric(name) {
  const all = cfg.games.map((g) => g.id);
  const cleared = (g) => levelStars(g).filter((s) => s >= cfg.progress.unlockStars).length;
  switch (name) {
    case "found": return state.collected.filter((id) => state.words.has(id)).length;
    case "levels": return all.reduce((n, g) => n + cleared(g), 0);
    case "perfect": return all.reduce((n, g) => n + levelStars(g).filter((s) => s >= 3).length, 0);
    case "bosses": return all.reduce((n, g) => n + gameCfg(g).levels.filter((lv, i) => lv.boss && (levelStars(g)[i] || 0) >= cfg.progress.unlockStars).length, 0);
    case "days": return progress.days.length;
    case "practiceDays": return practice.days.length;
    case "albums": return cfg.categories.filter((c) => { const w = albumWords(c.id); return w.length && w.every((x) => state.collected.includes(x.id)); }).length;
    default: {
      const m = name.match(/^(\w+)Levels$/);
      if (m && all.includes(m[1])) return cleared(m[1]);
      return progress.stats[name] || 0;
    }
  }
}

// ---------- hub ----------
function showGameMenu() {
  stopGame();
  practice.stop();
  hub.current = null;
  hub.view = "menu";
  Object.values(hub.boards).forEach((b) => (b.hidden = true));
  hub.map.hidden = true;
  hub.back.hidden = true;
  hub.menu.hidden = false;
  practice.renderCard();
  wotd.render();
  renderRank();
  renderChallenges();
  hub.cards.replaceChildren(...cfg.games.map((g) => {
    const lv = gameCfg(g.id).levels;
    const stars = levelStars(g.id);
    const done = stars.filter((s) => s >= cfg.progress.unlockStars).length;
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = "game-tile";
    b.style.setProperty("--hue", g.hue);
    const key = "game" + cap(g.id);
    b.innerHTML = `<span class="gt-art"></span><span class="gt-skill"></span><span class="gt-name"></span>
      <span class="gt-desc"></span><span class="gt-prog"><span class="bar"><i></i></span><span class="gt-count"></span></span>`;
    const art = document.createElement("img");
    art.src = g.art; art.alt = ""; art.draggable = false;
    b.querySelector(".gt-art").append(art);
    b.querySelector(".gt-skill").textContent = text(key + "Skill");
    b.querySelector(".gt-name").textContent = text(key + "Name");
    b.querySelector(".gt-desc").textContent = text(key + "Desc");
    b.querySelector(".bar i").style.setProperty("--fill", `${(done / lv.length) * 100}%`);
    b.querySelector(".gt-count").textContent = text("levelProgress", { done, total: lv.length, stars: stars.reduce((a, s) => a + s, 0) });
    b.addEventListener("click", () => openGame(g.id));
    li.append(b);
    return li;
  }));
}

function renderRank() {
  const ranks = cfg.progress.ranks;
  const r = currentRank();
  const next = ranks[ranks.indexOf(r) + 1];
  hub.rank.innerHTML = `<span class="rk-icon"></span><span class="rk-body"><span class="rk-label"></span>
    <span class="rk-name"><b lang="am"></b> <span></span></span><span class="bar"><i></i></span><span class="rk-next"></span></span>`;
  hub.rank.querySelector(".rk-icon").append(icon("trophy"));
  hub.rank.querySelector(".rk-label").textContent = text("rankTitle");
  hub.rank.querySelector(".rk-name b").textContent = r.am;
  hub.rank.querySelector(".rk-name span").textContent = r.en;
  const pct = next ? ((state.stars - r.xp) / (next.xp - r.xp)) * 100 : 100;
  hub.rank.querySelector(".bar i").style.setProperty("--fill", `${Math.min(100, pct)}%`);
  hub.rank.querySelector(".rk-next").textContent = next
    ? text("rankNext", { n: next.xp - state.stars, rank: `${next.am} · ${next.en}` })
    : text("rankMax");
}

function renderChallenges() {
  const open = cfg.challenges.filter((c) => !progress.claimed.includes(c.id)).slice(0, cfg.challengesShown);
  if (!open.length) {
    const li = document.createElement("li");
    li.className = "challenge all-done";
    li.textContent = text("allChallengesDone");
    hub.challenges.replaceChildren(li);
    return;
  }
  hub.challenges.replaceChildren(...open.map((c) => {
    const have = Math.min(c.goal, metric(c.metric));
    const ready = have >= c.goal;
    const li = document.createElement("li");
    li.className = "challenge" + (ready ? " ready" : "");
    li.innerHTML = `<span class="ch-icon"></span><span class="ch-body"><span class="ch-text"></span>
      <span class="bar"><i></i></span><span class="ch-count"></span></span>`;
    li.querySelector(".ch-icon").append(icon(ready ? "check" : "trophy"));
    li.querySelector(".ch-text").textContent = text(c.text, { goal: c.goal });
    li.querySelector(".bar i").style.setProperty("--fill", `${(have / c.goal) * 100}%`);
    li.querySelector(".ch-count").textContent = `${have} / ${c.goal}`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn " + (ready ? "btn-gold" : "btn-ghost");
    btn.disabled = !ready;
    btn.append(icon("star"), document.createTextNode(" " + text("claim", { n: c.reward })));
    btn.addEventListener("click", () => {
      progress.claimed.push(c.id);
      saveJSON("claimed", progress.claimed);
      successChime();
      confetti(btn);
      addStars(c.reward);
      renderRank();
      renderChallenges();
    });
    li.append(btn);
    return li;
  }));
}

function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast";
  t.setAttribute("role", "status"); // read out by screen readers without taking focus
  t.append(icon("badge"), document.createTextNode(" " + msg));
  document.body.append(t);
  setTimeout(() => t.remove(), 3200);
}

// ---------- level map ----------
function openGame(id) {
  hub.current = id;
  showLevelMap();
}

function showLevelMap() {
  stopGame();
  practice.stop();
  const id = hub.current;
  hub.view = "map";
  hub.menu.hidden = true;
  Object.values(hub.boards).forEach((b) => (b.hidden = true));
  hub.back.hidden = false;
  hub.backLabel.textContent = text("backToGames");
  hub.map.hidden = false;
  hub.map.replaceChildren();

  const head = document.createElement("div");
  head.className = "lm-head";
  const art = document.createElement("img");
  art.src = cfg.games.find((g) => g.id === id).art; art.alt = "";
  const h = document.createElement("h2");
  h.textContent = text("game" + cap(id) + "Name");
  head.append(art, h);

  const list = document.createElement("ol");
  list.className = "levels-grid";
  const stars = levelStars(id);
  gameCfg(id).levels.forEach((lv, i) => {
    const open = isUnlocked(id, i);
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = "lvl" + (lv.boss ? " boss" : "") + (open ? "" : " locked") + ((stars[i] || 0) >= 3 ? " perfect" : "");
    b.disabled = !open;
    b.innerHTML = `<span class="lvl-top"></span><span class="lvl-n"></span><span class="lvl-info"></span><span class="lvl-stars"></span>`;
    if (lv.boss) b.querySelector(".lvl-top").append(icon("crown"), document.createTextNode(text("bossLevel")));
    b.querySelector(".lvl-n").textContent = open ? i + 1 : "";
    if (!open) b.querySelector(".lvl-n").append(icon("lock"));
    b.querySelector(".lvl-info").textContent = levelInfo(id, lv);
    b.querySelector(".lvl-stars").append(...[0, 1, 2].map((k) => icon(k < (stars[i] || 0) ? "star" : "starEmpty")));
    b.setAttribute("aria-label", `${text("levelN", { n: i + 1 })}${open ? "" : " · " + text("levelLocked")}`);
    b.addEventListener("click", () => startLevel(id, i));
    li.append(b);
    list.append(li);
  });
  hub.map.append(head, list);
  hub.map.scrollIntoView({ block: "start", behavior: "smooth" });
}

// A short description of what makes a level different, e.g. "8 rounds · 4 choices · 3 lives".
function levelInfo(id, lv) {
  const bits = [];
  if (lv.rounds) bits.push(text("levelInfo_rounds", { n: lv.rounds }));
  if (lv.choices) bits.push(text("levelInfo_choices", { n: lv.choices }));
  if (lv.pairs) bits.push(text("levelInfo_pairs", { n: lv.pairs }));
  if (lv.maxLetters) bits.push(text("levelInfo_letters", { min: lv.minLetters, max: lv.maxLetters }));
  if (lv.show) bits.push(text("levelInfo_" + lv.show));
  if (lv.picture === false) bits.push(text("levelInfo_listen"));
  if (lv.peekMs) bits.push(text("levelInfo_peek"));
  if (lv.lives) bits.push(text("levelInfo_lives", { n: lv.lives }));
  if (lv.timeLimit) bits.push(text("levelInfo_time", { n: lv.timeLimit }));
  return bits.join(" · ");
}

function startLevel(id, i) {
  if (!isUnlocked(id, i)) return;
  const lv = gameCfg(id).levels[i];
  hub.view = "play";
  hub.map.hidden = true;
  hub.backLabel.textContent = text("toLevels");
  Object.entries(hub.boards).forEach(([k, b]) => (b.hidden = k !== id));
  hub.boards[id].scrollIntoView({ block: "start", behavior: "smooth" });
  const done = (correct, total, failed) => finishLevel(id, i, correct, total, failed);
  if (id === "bubble") startGame(lv, done);
  if (id === "memory") memory.start(lv, done);
  if (id === "letters") letters.start(lv, done);
}

hub.back.addEventListener("click", () => {
  memory.stop(); letters.stop(); practice.stop();
  if (hub.view === "play") showLevelMap(); else showGameMenu();
});

// Stars from accuracy; replaying only pays for improvement, plus one for a pass.
function finishLevel(id, i, correct, total, failed) {
  memory.stop(); letters.stop();
  const ratio = total ? correct / total : 0;
  const earned = failed ? 0 : gameCfg(id).stars.filter((t) => ratio >= t).length;
  const all = levelStars(id).slice();
  const best = all[i] || 0;
  const passed = earned >= cfg.progress.unlockStars;
  if (earned > best) { all[i] = earned; progress.levels[id] = all; saveJSON("levels", progress.levels); }
  if (passed) addStars(Math.max(0, earned - best) + 1);

  const board = hub.boards[id];
  board.querySelector(".game-card")?.remove();
  const card = document.createElement("div");
  card.className = "game-card result";
  card.innerHTML = `<span class="res-icon"></span><p class="end-am" lang="am"></p><div class="res-stars"></div><p class="end-score"></p><div class="res-actions"></div>`;
  card.querySelector(".res-icon").append(icon(passed ? (gameCfg(id).levels[i].boss ? "crown" : "trophy") : "heartEmpty"));
  card.querySelector(".end-am").textContent = text(passed ? "wellDoneAm" : "failedAm");
  card.querySelector(".res-stars").append(...[0, 1, 2].map((k) => {
    const s = icon(k < earned ? "star" : "starEmpty", "res-star");
    s.style.animationDelay = `${0.25 + k * 0.3}s`;
    return s;
  }));
  const score = id === "memory" ? text("memoryResult", { moves: memory.moves }) : text("levelResult", { score: correct, total });
  card.querySelector(".end-score").textContent = failed ? text("levelFailed") : score;
  const actions = card.querySelector(".res-actions");
  const btn = (label, cls, fn) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn btn-lg " + cls; b.textContent = text(label);
    b.addEventListener("click", fn);
    actions.append(b);
  };
  const hasNext = i + 1 < gameCfg(id).levels.length && isUnlocked(id, i + 1);
  if (passed && hasNext) btn("nextLevel", "btn-gold", () => { card.remove(); startLevel(id, i + 1); });
  btn(passed ? "playAgain" : "retry", passed && hasNext ? "btn-ghost" : "btn-gold", () => { card.remove(); startLevel(id, i); });
  btn("toLevels", "btn-ghost", () => { card.remove(); showLevelMap(); });
  board.append(card);
  if (passed) { successChime(); confetti(card.querySelector(".res-icon"), gameCfg(id).levels[i].boss ? cfg.confetti.bossSize : 1); }
}

// ---------- shared game bits ----------
function hud(board, ...pills) {
  const h = document.createElement("div");
  h.className = "game-hud";
  h.append(...pills);
  board.append(h);
}
function pill(cls = "") { const s = document.createElement("span"); s.className = "game-pill " + cls; return s; }

// A countdown pill; calls onEnd when it reaches zero.
function countdown(seconds, onEnd) {
  const el = pill("timer");
  let left = seconds;
  const draw = () => { el.replaceChildren(icon("timer"), document.createTextNode(" " + text("timeLeft", { n: left }))); el.classList.toggle("low", left <= 10); };
  draw();
  const id = setInterval(() => { left -= 1; draw(); if (left <= 0) { clearInterval(id); onEnd(); } }, 1000);
  return { el, stop: () => clearInterval(id) };
}

function livesPill(n) {
  const el = pill("lives");
  const draw = (left) => el.replaceChildren(...Array.from({ length: n }, (_, i) => icon(i < left ? "heart" : "heartEmpty")));
  draw(n);
  return { el, draw };
}

// ---------- Memory Match: pair each picture with its Amharic word ----------
const memory = {
  start(lv, done) {
    this.stop();
    this.lv = lv; this.done = done;
    const board = hub.boards.memory;
    board.replaceChildren();
    const ids = shuffle(gamePool().ids.slice()).slice(0, lv.pairs);
    this.moves = 0; this.open = []; this.matched = 0; this.total = ids.length; this.busy = false; this.over = false;
    this.movesEl = pill();
    const pills = [this.movesEl];
    if (lv.timeLimit) { this.timer = countdown(lv.timeLimit, () => this.end(true)); pills.push(this.timer.el); }
    hud(board, ...pills);
    this.update();

    const grid = document.createElement("div");
    grid.className = "memory-grid";
    grid.style.setProperty("--cols", ids.length * 2 > 12 ? 5 : ids.length * 2 > 8 ? 4 : 3);
    const faces = shuffle(ids.flatMap((id) => [{ id, kind: "picture" }, { id, kind: "word" }]));
    this.cards = faces.map((f) => this.card(f));
    grid.append(...this.cards);
    board.append(grid);
    // Peek levels show every card for a moment first.
    if (lv.peekMs) {
      this.busy = true;
      this.cards.forEach((c) => c.classList.add("up"));
      setTimeout(() => { this.cards.forEach((c) => c.classList.remove("up")); this.busy = false; }, lv.peekMs);
    }
  },
  stop() { this.timer?.stop(); this.timer = null; this.over = true; },
  card(f) {
    const word = state.words.get(f.id);
    const b = document.createElement("button");
    b.type = "button";
    b.className = "mem-card";
    b.dataset.word = f.id;
    b.innerHTML = `<span class="mem-back" aria-hidden="true"></span><span class="mem-front"></span>`;
    const front = b.querySelector(".mem-front");
    if (f.kind === "picture") setPicture(front, word);
    else { front.lang = "am"; front.classList.add("mem-word"); front.textContent = word.am; }
    b.setAttribute("aria-label", text("unsure"));
    b.addEventListener("click", () => this.flip(b, f));
    return b;
  },
  flip(b, f) {
    if (this.over || this.busy || b.classList.contains("up")) return;
    b.classList.add("up");
    b.setAttribute("aria-label", f.kind === "word" ? state.words.get(f.id).am : state.words.get(f.id).en);
    if (f.kind === "word") play(f.id);
    this.open.push({ b, f });
    if (this.open.length < 2) return;
    this.moves += 1;
    this.update();
    const [a, c] = this.open;
    this.open = [];
    if (a.f.id === c.f.id) {
      a.b.classList.add("done"); c.b.classList.add("done");
      play(a.f.id);
      collect(a.f.id);
      this.matched += 1;
      if (this.matched === this.total) { this.over = true; setTimeout(() => this.end(false), 700); }
    } else {
      this.busy = true;
      setTimeout(() => {
        a.b.classList.remove("up"); c.b.classList.remove("up");
        a.b.setAttribute("aria-label", text("unsure")); c.b.setAttribute("aria-label", text("unsure"));
        this.busy = false;
      }, cfg.memory.flipBackMs);
    }
  },
  update() { this.movesEl.textContent = text("moves", { n: this.moves }); },
  // Accuracy = pairs / moves (a perfect game takes one move per pair).
  end(failed) {
    this.stop();
    this.done(this.total, Math.max(this.moves, this.total), failed);
  },
};

// ---------- Letter Builder: spell the word with fidel tiles ----------
const letters = {
  start(lv, done) {
    this.stop();
    this.lv = lv; this.done = done; this.over = false;
    const len = (id) => [...state.words.get(id).am.replace(/\s/g, "")].length;
    const fits = (ids) => ids.filter((id) => len(id) >= lv.minLetters && len(id) <= lv.maxLetters);
    let ids = fits(gamePool().ids);
    if (ids.length < lv.rounds) ids = [...new Set([...ids, ...fits(shuffle([...state.words.keys()]))])];
    this.queue = shuffle(ids.slice()).slice(0, lv.rounds);
    this.round = 0; this.score = 0; this.lives = lv.lives || 0;
    this.next();
  },
  stop() { clearTimeout(this.wait); this.over = true; },
  next() {
    const board = hub.boards.letters;
    board.replaceChildren();
    if (this.round >= this.queue.length) return this.end(false);
    const lv = this.lv;
    const word = state.words.get(this.queue[this.round]);
    this.round += 1;
    this.word = word;
    this.clean = true;

    const say = document.createElement("button");
    say.type = "button";
    say.className = "say";
    say.innerHTML = els.gameSay.innerHTML;
    say.setAttribute("aria-label", text("hearAgain"));
    say.addEventListener("click", () => play(word.id));
    const round = pill(); round.textContent = text("round", { n: this.round, total: this.queue.length });
    const score = pill("game-score"); showScore(score, this.score);
    const pills = [say, round];
    if (lv.lives) { this.livesEl = livesPill(lv.lives); this.livesEl.draw(this.lives); pills.push(this.livesEl.el); }
    pills.push(score);
    hud(board, ...pills);

    const stage = document.createElement("div");
    stage.className = "lb-stage";
    const pic = document.createElement("div");
    // Listening levels hide the picture: the child spells what they hear.
    if (lv.picture === false) {
      pic.className = "lb-pic listen";
      const big = document.createElement("button");
      big.type = "button"; big.className = "lb-listen";
      big.append(icon("speaker"));
      big.setAttribute("aria-label", text("hearAgain"));
      big.addEventListener("click", () => play(word.id));
      pic.append(big);
    } else {
      pic.className = "lb-pic";
      setPicture(pic, word);
    }
    const prompt = document.createElement("p");
    prompt.className = "lb-prompt";
    prompt.textContent = lv.picture === false ? text("lettersPrompt") : `${text("lettersPrompt")} · ${word.en}`;

    // Each fidel is one character, so the word splits cleanly into tiles.
    const chars = [...word.am];
    const slots = document.createElement("div");
    slots.className = "lb-slots";
    slots.lang = "am";
    this.slots = chars.map((ch) => {
      const s = document.createElement("span");
      s.className = ch === " " ? "lb-gap" : "lb-slot";
      s.dataset.ch = ch;
      slots.append(s);
      return s;
    }).filter((s) => s.className === "lb-slot");
    this.pos = 0;

    const letterSet = new Set(chars.filter((c) => c !== " "));
    const others = shuffle([...new Set([...state.words.values()].flatMap((w) => [...w.am]).filter((c) => c !== " " && !letterSet.has(c)))]);
    const tiles = document.createElement("div");
    tiles.className = "lb-tiles";
    tiles.lang = "am";
    shuffle([...chars.filter((c) => c !== " "), ...others.slice(0, lv.extraTiles)]).forEach((ch) => {
      const t = document.createElement("button");
      t.type = "button";
      t.className = "lb-tile";
      t.textContent = ch;
      t.addEventListener("click", () => this.tap(t, ch));
      tiles.append(t);
    });

    stage.append(pic, prompt, slots, tiles);
    board.append(stage);
    this.wait = setTimeout(() => play(word.id), 300);
  },
  tap(tile, ch) {
    const slot = this.slots[this.pos];
    if (this.over || !slot || tile.disabled) return;
    if (ch !== slot.dataset.ch) {
      this.clean = false;
      tile.classList.remove("wrong"); void tile.offsetWidth; tile.classList.add("wrong"); tell("mood", "sad");
      if (this.lv.lives) {
        this.lives -= 1;
        this.livesEl.draw(this.lives);
        if (this.lives <= 0) return this.end(true);
      }
      return;
    }
    slot.textContent = ch;
    slot.classList.add("filled");
    tile.disabled = true;
    tile.classList.add("used");
    this.pos += 1;
    if (this.pos === this.slots.length) {
      if (this.clean) this.score += 1;
      collect(this.word.id);
      successChime();
      setTimeout(() => play(this.word.id), 300);
      hub.boards.letters.querySelector(".lb-prompt").textContent = `${this.word.tr} · ${this.word.en}`;
      hub.boards.letters.querySelector(".lb-slots").classList.add("solved");
      if (this.lv.picture === false) setPicture(hub.boards.letters.querySelector(".lb-pic"), this.word);
      this.wait = setTimeout(() => this.next(), 1800);
    }
  },
  end(failed) {
    this.stop();
    this.done(this.score, this.queue.length, failed);
  },
};

// ---------- Sticker Book (My words) ----------
const book = { album: "all", el: document.getElementById("albums"), note: document.getElementById("albumNote") };

function albumWords(id) {
  return [...state.words.values()].filter((w) => id === "all" || w.category === id);
}

function renderAlbums() {
  const found = new Set(state.collected);
  const chips = [{ id: "all", en: text("albumAll"), am: "" }, ...cfg.categories].map((c) => {
    const words = albumWords(c.id);
    const have = words.filter((w) => found.has(w.id)).length;
    const done = c.id !== "all" && have === words.length;
    const b = document.createElement("button");
    b.type = "button";
    b.role = "tab";
    b.className = "album" + (done ? " done" : "");
    b.setAttribute("aria-selected", String(book.album === c.id));
    b.innerHTML = `<span class="al-art" aria-hidden="true"></span><span class="al-name"></span><span class="al-count"></span>`;
    const art = b.querySelector(".al-art");
    const cover = state.words.get(c.cover);
    if (cover) setPicture(art, cover); else art.append(icon("all"));
    if (done) art.append(icon("badge", "al-badge"));
    b.querySelector(".al-name").textContent = c.am ? `${c.am} · ${c.en}` : c.en;
    b.querySelector(".al-count").textContent = text("albumProgress", { found: have, total: words.length });
    b.addEventListener("click", () => { book.album = c.id; renderWords(); });
    return b;
  });
  book.el.replaceChildren(...chips);
}

// The chosen album shows found stickers and locked ones.
function renderStickerBook(newId) {
  renderAlbums();
  const found = new Set(state.collected);
  const all = book.album === "all";
  const words = albumWords(book.album);
  const have = state.collected.filter((id) => state.words.has(id));
  // "All" lists only what was found, newest first; an album also shows what is still missing.
  const items = all
    ? have.slice().reverse().map((id) => state.words.get(id))
    : [...words.filter((w) => found.has(w.id)), ...words.filter((w) => !found.has(w.id))];
  els.grid.replaceChildren(...items.map((w) => found.has(w.id) ? card(w, w.id === newId) : lockedCard(w)));
  els.wordCount.textContent = have.length;
  els.wordsEmpty.hidden = !all || have.length > 0;
  if (!els.wordsEmpty.hidden) renderEmptyStickers();
  els.reset.hidden = have.length === 0;
  const complete = !all && words.length && words.every((w) => found.has(w.id));
  book.note.replaceChildren();
  if (complete) book.note.append(icon("badge"), document.createTextNode(" " + text("albumDone")));
}

// Empty book: a few album covers as silhouettes, a taste of what there is to collect.
function renderEmptyStickers() {
  const box = document.getElementById("wordsEmptyStickers");
  if (!box || box.childElementCount) return;
  const covers = cfg.categories.map((c) => state.words.get(c.cover)).filter((w) => w?.image).slice(0, cfg.wordsPage.emptyStickers);
  box.replaceChildren(...covers.map((w) => { const li = document.createElement("li"); setPicture(li, w); li.querySelector("img").alt = ""; return li; }));
}

// A locked sticker: the photo as a dark silhouette, so the child knows what to look for.
function lockedCard(word) {
  const li = document.createElement("li");
  li.innerHTML = `<div class="card locked" aria-label=""><span class="pic"></span><span class="lock-badge"></span>
    <span class="am"></span><span class="meta"><span class="tr"></span></span></div>`;
  setPicture(li.querySelector(".pic"), word);
  li.querySelector(".lock-badge").append(icon("lock"));
  li.querySelector(".am").textContent = text("unsure");
  li.querySelector(".tr").textContent = text("lockedSticker");
  li.querySelector(".card").setAttribute("aria-label", text("lockedSticker"));
  return li;
}
