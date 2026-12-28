"use strict";

// The ፊደል tab: the Amharic alphabet as a chart. One row per consonant family, one column per
// vowel order. Tap a letter to hear it and see words that start with it; tap the speaker at the
// start of a row to hear the whole family in order. The chart comes from fidel.json (made by
// scripts/make_fidel.py); timings and wording come from config.json.
// Uses helpers from app.js and games.js: cfg, state, text, icon, play, setPicture, loadJSON,
// saveJSON, bumpStat.

const fidel = {
  panel: document.getElementById("fidelPanel"),
  grid: document.getElementById("fidelGrid"),
  sheet: document.getElementById("fidelSheet"),
  count: document.getElementById("fidelCount"),
  data: null,
  heard: new Set(),
  audio: new Map(),
  token: 0,   // bumps to cancel a family that is still playing

  // The chart data, loaded once; Word of the day uses it too, before the tab is opened.
  async load() {
    if (!this.loading) {
      this.loading = fetch(cfg.fidel.data).then((r) => r.json()).then((d) => {
        this.data = d;
        const h = loadJSON("fidelHeard", []);
        this.heard = new Set(Array.isArray(h) ? h : []);
      });
    }
    return this.loading;
  },
  async show() {
    await this.load();
    if (!this.rendered) { this.render(); this.rendered = true; }
    this.updateCount();
  },
  hide() { this.token += 1; this.closeSheet(false); },

  src(letter) { return `${state.voice.dir}${cfg.fidel.audioDir}${letter.audio}.${state.voice.ext}`; },
  say(letter) {
    if (!state.voice) return Promise.resolve();
    const key = state.voice.id + "/" + letter.audio;
    let a = this.audio.get(key);
    if (!a) { a = new Audio(this.src(letter)); this.audio.set(key, a); }
    a.playbackRate = state.slow ? cfg.speech.slowRate : 1;
    a.currentTime = 0;
    tell("spoke", { ch: letter.ch });
    return a.play().catch(() => {});
  },
  markHeard(letter) {
    if (this.heard.has(letter.audio)) return;
    this.heard.add(letter.audio);
    saveJSON("fidelHeard", [...this.heard]);
    this.updateCount();
  },
  total() { return this.data ? this.data.rows.length * this.data.orders : 0; },
  updateCount() { if (this.count && this.data) this.count.textContent = text("fidelHeard", { n: this.heard.size, total: this.total() }); },

  render() {
    this.grid.replaceChildren(...this.data.rows.map((row) => {
      const li = document.createElement("li");
      li.className = "fd-row";
      const playRow = document.createElement("button");
      playRow.type = "button";
      playRow.className = "fd-play";
      playRow.append(icon("speaker"));
      // Shown on narrow phones, where the play button becomes a labelled bar above the row.
      const playLabel = document.createElement("span");
      playLabel.className = "fd-play-label";
      playLabel.lang = "en";
      playLabel.textContent = text("fidelPlayRow", { ch: row.letters[0].ch });
      playRow.append(playLabel);
      playRow.setAttribute("aria-label", text("fidelPlayRow", { ch: row.letters[0].ch }));
      playRow.addEventListener("click", () => this.playRow(row, li));
      li.append(playRow);
      row.letters.forEach((letter) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "fd-letter" + (this.heard.has(letter.audio) ? " heard" : "");
        b.lang = "am";
        b.dataset.audio = letter.audio;
        b.innerHTML = `<b></b><span></span>`;
        b.querySelector("b").textContent = letter.ch;
        b.querySelector("span").textContent = letter.tr;
        b.addEventListener("click", () => this.tap(letter, b));
        li.append(b);
      });
      return li;
    }));
  },

  glow(b) { b.classList.remove("ring"); void b.offsetWidth; b.classList.add("ring", "heard"); },
  tap(letter, b) {
    this.token += 1;
    this.say(letter);
    this.glow(b);
    this.markHeard(letter);
    this.openSheet(letter);
  },

  // Plays the seven sounds of one family in order, lighting each letter as it sounds.
  async playRow(row, li) {
    const my = ++this.token;
    const tiles = [...li.querySelectorAll(".fd-letter")];
    li.classList.add("singing");
    for (let i = 0; i < row.letters.length; i++) {
      if (my !== this.token) break;
      this.say(row.letters[i]);
      this.glow(tiles[i]);
      this.markHeard(row.letters[i]);
      await new Promise((r) => setTimeout(r, cfg.fidel.rowGapMs));
    }
    li.classList.remove("singing");
    if (my === this.token) { bumpStat("fidelRows"); successChime(); confetti(li, cfg.confetti.smallSize); }
  },

  openSheet(letter) {
    const words = [...state.words.values()].filter((w) => w.am.startsWith(letter.ch) && w.image).slice(0, cfg.fidel.wordsShown);
    const s = this.sheet;
    s.replaceChildren();
    const head = document.createElement("div");
    head.className = "fs-head";
    const big = document.createElement("button");
    big.type = "button"; big.className = "fs-big"; big.lang = "am";
    big.textContent = letter.ch;
    big.setAttribute("aria-label", letter.tr);
    big.addEventListener("click", () => this.say(letter));
    const info = document.createElement("div");
    info.className = "fs-info";
    const tr = document.createElement("b"); tr.textContent = letter.tr;
    const h = document.createElement("span");
    h.textContent = text(words.length ? "fidelWords" : "fidelNoWords", { ch: letter.ch });
    info.append(tr, h);
    const close = document.createElement("button");
    close.type = "button"; close.className = "fs-close btn btn-ghost";
    close.textContent = text("fidelClose");
    close.addEventListener("click", () => this.closeSheet());
    head.append(big, info, close);
    s.append(head);
    if (words.length) {
      const list = document.createElement("ul");
      list.className = "fs-words";
      words.forEach((w) => {
        const li = document.createElement("li");
        const b = document.createElement("button");
        b.type = "button"; b.className = "fs-word";
        const pic = document.createElement("span"); pic.className = "fs-pic"; setPicture(pic, w);
        const am = document.createElement("b"); am.lang = "am"; am.textContent = w.am;
        const en = document.createElement("span"); en.textContent = w.en;
        b.append(pic, am, en);
        b.addEventListener("click", () => play(w.id));
        li.append(b);
        list.append(li);
      });
      s.append(list);
    }
    // Keyboard: focus goes into the sheet, Escape closes it, and focus returns to the letter.
    if (!this.sheet.contains(document.activeElement)) this.opener = document.activeElement;
    if (!this.onKey) this.onKey = (e) => { if (e.key === "Escape" && !this.sheet.hidden) this.closeSheet(); };
    document.addEventListener("keydown", this.onKey);
    s.hidden = false;
    s.classList.remove("open"); void s.offsetWidth; s.classList.add("open");
    close.focus({ preventScroll: true });
  },
  closeSheet(restoreFocus = true) {
    if (!this.sheet) return;
    const wasOpen = !this.sheet.hidden;
    this.sheet.hidden = true; this.sheet.classList.remove("open");
    if (this.onKey) document.removeEventListener("keydown", this.onKey);
    if (wasOpen && restoreFocus && this.opener?.isConnected) this.opener.focus({ preventScroll: true });
    this.opener = null;
  },
};
