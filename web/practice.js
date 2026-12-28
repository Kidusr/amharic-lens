"use strict";

// Daily practice: the words a child has already found come back on a spaced schedule.
// A word answered right moves up a box and waits longer before it returns; a miss sends it
// back to the first box, so it returns tomorrow. Box lengths, session size and rewards come
// from config.json → practice; all wording from config.json → text.
// Uses helpers from app.js and games.js: cfg, state, text, play, icon, setPicture, shuffle,
// successChime, loadJSON, saveJSON, hub, hud, pill, showScore, addStars, toast, renderRank,
// renderChallenges.

const dayKey = (d = new Date()) => d.toISOString().slice(0, 10);
const addDays = (key, n) => { const d = new Date(key + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return dayKey(d); };

const practice = {
  board: document.getElementById("practice"),
  card: document.getElementById("practiceCard"),
  boxes: {},   // word id -> { box, due }
  days: [],    // days on which a practice was finished

  init() {
    const b = loadJSON("srs", {}), d = loadJSON("practiceDays", []);
    this.boxes = b && typeof b === "object" && !Array.isArray(b) ? b : {};
    this.days = Array.isArray(d) ? d : [];
  },
  reset() { this.boxes = {}; this.days = []; saveJSON("srs", {}); saveJSON("practiceDays", []); },

  known() { return state.collected.filter((id) => state.words.has(id)); },
  // Words due today first (oldest first), then words never practised.
  dueToday() {
    const today = dayKey();
    const known = this.known();
    const due = known.filter((id) => this.boxes[id] && this.boxes[id].due <= today)
      .sort((a, b) => this.boxes[a].due.localeCompare(this.boxes[b].due));
    const fresh = shuffle(known.filter((id) => !this.boxes[id]));
    return [...due, ...fresh].slice(0, cfg.practice.perDay);
  },
  streak() {
    let n = 0, day = dayKey();
    if (!this.days.includes(day)) day = addDays(day, -1);   // today not done yet: count up to yesterday
    while (this.days.includes(day)) { n += 1; day = addDays(day, -1); }
    return n;
  },

  // ---------- the card at the top of the game hub ----------
  renderCard() {
    const c = this.card;
    if (!c) return;
    const need = cfg.practice.minWords - this.known().length;
    const due = need > 0 ? [] : this.dueToday();
    const doneToday = this.days.includes(dayKey());
    c.replaceChildren();
    c.className = "practice-card" + (need <= 0 && !due.length ? " done" : "");
    const art = document.createElement("img");
    art.src = cfg.practice.art;
    art.alt = ""; art.className = "pc-art"; art.draggable = false;
    const body = document.createElement("div");
    body.className = "pc-body";
    const h = document.createElement("h2");
    h.textContent = text("practiceTitle");
    const p = document.createElement("p");
    p.textContent = need > 0 ? text("practiceNeed", { n: need }) : due.length ? text("practiceDue", { n: due.length }) : text("practiceDone");
    body.append(h, p);
    const streak = this.streak();
    if (streak) {
      const s = document.createElement("span");
      s.className = "pc-streak";
      s.append(icon("badge"), document.createTextNode(" " + text("practiceStreak", { n: streak })));
      body.append(s);
    }
    c.append(art, body);
    if (need <= 0 && (due.length || doneToday)) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-lg " + (due.length ? "btn-gold" : "btn-ghost");
      b.textContent = text(due.length ? "practiceStart" : "practiceAgain");
      b.addEventListener("click", () => this.open(due.length ? due : shuffle(this.known()).slice(0, cfg.practice.perDay)));
      c.append(b);
    }
  },

  // ---------- a session ----------
  open(ids) {
    stopGame(); memory.stop(); letters.stop();
    hub.view = "practice";
    hub.menu.hidden = true;
    hub.map.hidden = true;
    Object.values(hub.boards).forEach((b) => (b.hidden = true));
    hub.back.hidden = false;
    hub.backLabel.textContent = text("practiceBack");
    this.board.hidden = false;
    this.board.scrollIntoView({ block: "start", behavior: "smooth" });
    this.queue = ids.slice();
    this.total = ids.length;
    this.asked = 0; this.score = 0; this.missed = new Set(); this.over = false;
    this.next();
  },
  stop() { clearTimeout(this.wait); this.over = true; if (this.board) this.board.hidden = true; },

  next() {
    const board = this.board;
    board.replaceChildren();
    if (!this.queue.length) return this.end();
    const word = state.words.get(this.queue.shift());
    this.word = word;
    this.asked += 1;
    const modes = cfg.practice.modes;
    const mode = modes[(this.asked - 1) % modes.length];

    const round = pill(); round.textContent = text("round", { n: Math.min(this.asked, this.total), total: this.total });
    const score = pill("game-score"); showScore(score, this.score);
    const say = document.createElement("button");
    say.type = "button"; say.className = "say";
    say.innerHTML = els.gameSay.innerHTML;   // same speaker as the other games
    say.setAttribute("aria-label", text("hearAgain"));
    say.addEventListener("click", () => play(word.id));
    hud(board, say, round, score);

    const stage = document.createElement("div");
    stage.className = "pr-stage " + mode;
    const ask = document.createElement("p");
    ask.className = "pr-ask";
    ask.textContent = text(mode === "pickWord" ? "practiceAskWord" : "practiceAskPicture");

    // Wrong choices come from all words, so a child with few words still gets real choices.
    const others = shuffle([...state.words.keys()].filter((id) => id !== word.id && state.words.get(id).image)).slice(0, cfg.practice.choices - 1);
    const options = shuffle([word.id, ...others]);
    const choices = document.createElement("div");
    choices.className = "pr-choices";

    if (mode === "pickWord") {
      const pic = document.createElement("div");
      pic.className = "pr-pic";
      setPicture(pic, word);
      stage.append(pic, ask);
    } else {
      const big = document.createElement("button");
      big.type = "button"; big.className = "lb-listen pr-listen";
      big.append(icon("speaker"));
      big.setAttribute("aria-label", text("hearAgain"));
      big.addEventListener("click", () => play(word.id));
      stage.append(big, ask);
      this.wait = setTimeout(() => play(word.id), 300);
    }
    options.forEach((id) => {
      const w = state.words.get(id);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pr-choice";
      if (mode === "pickWord") {
        b.lang = "am";
        b.innerHTML = `<b></b><span></span>`;
        b.querySelector("b").textContent = w.am;
        b.querySelector("span").textContent = w.tr;
      } else {
        b.classList.add("pic");
        setPicture(b, w);
        b.setAttribute("aria-label", w.en);
      }
      b.addEventListener("click", () => this.answer(b, word, id === word.id, choices));
      choices.append(b);
    });
    stage.append(choices);
    board.append(stage);
  },

  answer(btn, word, right, choices) {
    if (this.over || choices.classList.contains("answered")) return;
    const p = cfg.practice;
    const last = p.intervalsDays.length - 1;
    const first = !this.missed.has(word.id);
    if (right) {
      choices.classList.add("answered");
      btn.classList.add("right");
      successChime();
      play(word.id);
      if (first) {
        this.score += 1;
        const box = Math.min(last, (this.boxes[word.id]?.box ?? -1) + 1);
        this.boxes[word.id] = { box, due: addDays(dayKey(), p.intervalsDays[box]) };
      }
      saveJSON("srs", this.boxes);
      showScore(this.board.querySelector(".game-score"), this.score);
      this.wait = setTimeout(() => this.next(), p.nextMs);
    } else {
      btn.classList.remove("wrong"); void btn.offsetWidth; btn.classList.add("wrong"); tell("mood", "sad");
      btn.disabled = true;
      if (first) {
        // Back to the first box (returns tomorrow), and once more at the end of this session.
        this.missed.add(word.id);
        this.boxes[word.id] = { box: 0, due: addDays(dayKey(), p.intervalsDays[0]) };
        saveJSON("srs", this.boxes);
        this.queue.push(word.id);
        this.total += 1;
      }
    }
  },

  end() {
    this.over = true;
    const today = dayKey();
    const firstToday = !this.days.includes(today);
    if (firstToday) { this.days.push(today); saveJSON("practiceDays", this.days); addStars(cfg.practice.reward); }
    const words = this.total - this.missed.size;
    const card = document.createElement("div");
    card.className = "game-card result";
    card.innerHTML = `<span class="res-icon"></span><p class="end-am" lang="am"></p><p class="end-title"></p><p class="end-score"></p><div class="res-actions"></div>`;
    card.querySelector(".res-icon").append(icon("trophy"));
    card.querySelector(".end-am").textContent = text("wellDoneAm");
    card.querySelector(".end-title").textContent = text("practiceFinished");
    card.querySelector(".end-score").textContent =
      `${text("practiceResult", { score: this.score, total: words })} · ${text("practiceStrong", { n: this.score })}`;
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn btn-lg btn-gold"; b.textContent = text("practiceBack");
    b.addEventListener("click", () => showGameMenu());
    card.querySelector(".res-actions").append(b);
    this.board.replaceChildren(card);
    successChime();
    confetti(card.querySelector(".res-icon"));
  },
};
