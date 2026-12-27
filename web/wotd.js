"use strict";

// Word of the day, on the Play hub. One word a day (the same for everyone on that date),
// shown with its photo and split into its ፊደል letters. The child hears the word, then taps
// each letter to hear its sound. When the word and every letter have been heard, the word
// goes into the sticker book. Settings and wording: config.json → wotd and text.wotd*.
// Uses helpers from app.js, games.js and fidel.js: cfg, state, text, icon, play, setPicture,
// loadJSON, saveJSON, collect, addStars, bumpStat, successChime, confetti, fidel, practice,
// renderRank, renderChallenges.

const wotd = {
  card: document.getElementById("wotdCard"),
  word: null,
  letters: [],          // [{ ch, letter | null }]
  heard: new Set(),     // indexes of letters heard today
  wordHeard: false,

  today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  },

  // A stable shuffle of the date, so days next to each other get unrelated words.
  pick(date) {
    const pool = [...state.words.values()].filter((w) => w.image && w.audio && (!cfg.wotd.onlyChecked || w.pronunciation === "ok" || w.recorded));
    if (!pool.length) return null;
    let h = 2166136261;
    for (const c of date + cfg.wotd.salt) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
    return pool[(h >>> 0) % pool.length];
  },

  async render() {
    if (!this.card || !cfg.wotd?.enabled) return;
    const date = this.today();
    this.word = this.pick(date);
    if (!this.word) { this.card.hidden = true; return; }
    await fidel.load();
    const byChar = new Map();
    for (const row of fidel.data.rows) for (const l of row.letters) byChar.set(l.ch, l);
    this.letters = [...this.word.am].map((ch) => ({ ch, letter: byChar.get(ch) || null }));
    const saved = loadJSON("wotd", null);
    const done = saved?.date === date && saved.done;
    if (saved?.date !== date) { this.heard.clear(); this.wordHeard = false; }
    this.draw(done);
  },

  sayable() { return this.letters.map((l, i) => (l.letter ? i : -1)).filter((i) => i >= 0); },

  draw(done) {
    const w = this.word, c = this.card;
    c.hidden = false;
    c.classList.toggle("done", !!done);
    c.replaceChildren();

    const pic = document.createElement("button");
    pic.type = "button"; pic.className = "wotd-pic";
    pic.setAttribute("aria-label", text("wotdHear", { word: w.en }));
    setPicture(pic, w);
    pic.addEventListener("click", () => this.hearWord());

    const body = document.createElement("div");
    body.className = "wotd-body";
    const kicker = document.createElement("span"); kicker.className = "wotd-kicker"; kicker.textContent = text("wotdKicker");
    const tiles = document.createElement("div"); tiles.className = "wotd-tiles"; tiles.lang = "am";
    tiles.setAttribute("role", "group"); tiles.setAttribute("aria-label", text("wotdLettersLabel"));
    this.letters.forEach((l, i) => {
      if (/\s/.test(l.ch)) { const gap = document.createElement("span"); gap.className = "wotd-gap"; tiles.append(gap); return; }
      const b = document.createElement("button");
      b.type = "button"; b.className = "wotd-tile" + (this.heard.has(i) || done ? " heard" : "");
      b.textContent = l.ch;
      b.style.setProperty("--i", i);
      if (l.letter) {
        b.setAttribute("aria-label", `${l.ch} ${l.letter.tr}`);
        b.addEventListener("click", () => this.hearLetter(i, b));
      } else b.disabled = true;
      tiles.append(b);
    });
    const meta = document.createElement("p"); meta.className = "wotd-meta";
    meta.textContent = `${w.tr || ""} · ${w.en}`;
    const status = document.createElement("p"); status.className = "wotd-status"; status.setAttribute("aria-live", "polite");
    body.append(kicker, tiles, meta, status);

    const say = document.createElement("button");
    say.type = "button"; say.className = "wotd-say btn btn-gold";
    say.append(icon("speaker"), document.createTextNode(" " + text("wotdHearBtn")));
    say.addEventListener("click", () => this.hearWord());

    c.append(pic, body, say);
    this.status = status;
    this.updateStatus(done);
  },

  updateStatus(done) {
    if (!this.status) return;
    const total = this.sayable().length;
    const n = this.sayable().filter((i) => this.heard.has(i)).length;
    if (done) this.status.replaceChildren(icon("check"), document.createTextNode(" " + text("wotdDone")));
    else if (!this.wordHeard) this.status.textContent = text("wotdStart");
    else this.status.textContent = text("wotdProgress", { n, total });
  },

  hearWord() {
    play(this.word.id);
    this.wordHeard = true;
    this.card.querySelector(".wotd-pic")?.classList.add("heard");
    this.check();
  },

  hearLetter(i, b) {
    fidel.say(this.letters[i].letter);
    fidel.markHeard(this.letters[i].letter);   // counts on the ፊደል tab too
    this.heard.add(i);
    b.classList.remove("ring"); void b.offsetWidth; b.classList.add("ring", "heard");
    this.check();
  },

  check() {
    const saved = loadJSON("wotd", null);
    const date = this.today();
    if (saved?.date === date && saved.done) return;
    const all = this.wordHeard && this.sayable().every((i) => this.heard.has(i));
    this.updateStatus(false);
    if (!all) return;
    saveJSON("wotd", { date, done: true });
    bumpStat("wotdDays");
    setTimeout(() => {
      successChime();
      collect(this.word.id);
      addStars(cfg.wotd.stars);
      confetti(this.card, cfg.confetti.smallSize);
      this.card.classList.add("done");
      this.updateStatus(true);
      // The rank bar, challenges and daily practice on the same page count this word too.
      practice.renderCard(); renderRank(); renderChallenges();
    }, cfg.wotd.rewardDelayMs);
  },
};
