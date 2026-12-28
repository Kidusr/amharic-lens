"use strict";

// Picture worlds: real photos of everyday places that children explore with a finger, no camera
// needed. The objects in each photo were found ahead of time by the app's own detector
// (scripts/detect_scenes.mjs), so a picture opens instantly without the big model download.
//   Explore: tap anything in the picture to hear its name; it joins the word collection.
//   Find it: a button in the open picture turns it round. The app says a word, the child hunts for it.
// A glass magnifier follows the finger. Photos and hotspots are in scenes.json; every setting
// and every word of text is in config.json.
// Uses helpers from app.js and games.js: cfg, state, text, icon, play, collect, successChime,
// loadJSON, saveJSON, shuffle, bumpStat, addStars, toast, confetti.

const scenes = {
  data: null,
  found: {},        // scene id -> words tapped there
  done: {},         // scene id -> { explore: true, find: true } rewards already given
  strip: document.getElementById("sceneStrip"),
  view: document.getElementById("sceneView"),

  async load() {
    if (this.data) return this.data;
    try { this.data = await (await fetch(cfg.scenes.data)).json(); } catch { this.data = { scenes: [] }; }
    const f = loadJSON("sceneFound", {}), d = loadJSON("sceneDone", {});
    this.found = f && typeof f === "object" && !Array.isArray(f) ? f : {};
    this.done = d && typeof d === "object" && !Array.isArray(d) ? d : {};
    return this.data;
  },
  list() { return (this.data?.scenes || []).filter((s) => s.image && (s.objects?.length || 0) >= cfg.scenes.minObjects); },
  foundIn(s) { return new Set((this.found[s.id] || []).filter((w) => s.objects.some((o) => o.word === w))); },
  completed() { return Object.values(this.done).filter((d) => d.explore).length; },

  // ---------- the strip of picture cards (Explore tab) ----------
  async renderStrip() {
    const el = this.strip;
    await this.load();
    if (state.tab !== "explore" || !this.view.hidden) return;   // the child moved on while it loaded
    const list = this.list();
    el.parentElement.hidden = !list.length;
    el.replaceChildren(...list.map((s) => {
      const have = this.foundIn(s).size;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "scene-card lg-panel" + (this.done[s.id]?.explore ? " done" : "");
      const pic = document.createElement("span"); pic.className = "sc-pic";
      const img = document.createElement("img"); img.src = s.image; img.alt = ""; img.loading = "lazy"; img.className = "photo"; img.draggable = false;
      pic.append(img);
      if (this.done[s.id]?.explore) pic.append(icon("check", "icon sc-done"));
      const am = document.createElement("b"); am.lang = "am"; am.textContent = s.am;
      const en = document.createElement("span"); en.className = "sc-en"; en.textContent = s.en;
      const prog = document.createElement("span"); prog.className = "sc-prog";
      prog.textContent = text("sceneProgress", { n: have, total: s.objects.length });
      b.append(pic, am, en, prog);
      b.addEventListener("click", () => this.open(s, "explore"));
      return li(b);
    }));
    function li(child) { const l = document.createElement("li"); l.append(child); return l; }
  },

  // ---------- the picture ----------
  open(s, mode) {
    this.scene = s; this.mode = mode; this.over = false;
    clearTimeout(this.wait);
    els.viewRow.hidden = true;
    $("landing").hidden = true;
    setFinding(false);   // the camera part steps aside while a picture is open
    this.strip.parentElement.hidden = true;
    const v = this.view;
    v.hidden = false;
    v.replaceChildren();

    const head = document.createElement("div");
    head.className = "sv-head";
    const back = document.createElement("button");
    back.type = "button"; back.className = "btn btn-ghost";
    back.textContent = text("sceneBack");
    back.addEventListener("click", () => this.close());
    const title = document.createElement("div");
    title.className = "sv-title";
    title.innerHTML = `<b lang="am"></b><span></span>`;
    title.querySelector("b").textContent = s.am;
    title.querySelector("span").textContent = s.en;
    this.progress = document.createElement("span");
    this.progress.className = "game-pill sv-prog";
    // One picture, two directions: explore it, or be asked to find things in it.
    const swap = document.createElement("button");
    swap.type = "button"; swap.className = "btn btn-gold sv-swap";
    swap.textContent = text(mode === "find" ? "findStop" : "findStart");
    swap.addEventListener("click", () => {
      this.open(s, mode === "find" ? "explore" : "find");
      this.view.querySelector(".sv-swap").focus({ preventScroll: true });
    });
    head.append(back, title, this.progress, swap);

    this.prompt = document.createElement("div");
    this.prompt.className = "sv-prompt";
    this.prompt.hidden = mode !== "find";

    const stage = document.createElement("div");
    stage.className = "sv-stage" + (mode === "find" ? " finding" : "");   // Find it hides the glowing dots
    const img = document.createElement("img");
    img.src = s.image; img.alt = s.en; img.className = "sv-photo"; img.draggable = false;
    stage.append(img);
    this.stage = stage;
    this.spots = new Map();
    s.objects.forEach((o) => {
      const [x, y, w, h] = o.box;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "sv-spot";
      b.style.left = `${x * 100}%`; b.style.top = `${y * 100}%`;
      b.style.width = `${w * 100}%`; b.style.height = `${h * 100}%`;
      b.setAttribute("aria-label", state.words.get(o.word)?.en || o.word);
      const dot = document.createElement("span"); dot.className = "sv-dot";
      b.append(dot);
      b.addEventListener("click", (e) => { e.stopPropagation(); this.tap(o.word, b); });
      stage.append(b);
      this.spots.set(o.word, b);
    });
    stage.addEventListener("click", (e) => this.miss(e));
    this.lens(stage, img);

    const hint = document.createElement("p");
    hint.className = "hint sv-hint";
    hint.textContent = text(mode === "find" ? "sceneFindHint" : "sceneExploreHint");
    const credit = document.createElement("p");
    credit.className = "sv-credit";
    credit.textContent = [s.credit?.artist, s.credit?.license].filter(Boolean).join(" · ");

    v.append(head, this.prompt, stage, hint, credit);
    const have = this.foundIn(s);
    have.forEach((w) => this.spots.get(w)?.classList.add("found"));
    this.queue = mode === "find" ? shuffle(s.objects.map((o) => o.word)) : [];
    this.score = 0;
    this.updateProgress();
    v.scrollIntoView({ block: "start", behavior: "smooth" });
    if (mode === "find") this.askNext();
  },
  close() {
    clearTimeout(this.wait);
    this.over = true;
    this.view.hidden = true;
    this.view.replaceChildren();
    els.viewRow.hidden = state.tab !== "explore";
    $("landing").hidden = state.tab !== "explore";
    updateFinding();
    if (state.tab === "explore") this.renderStrip();
  },
  updateProgress() {
    const s = this.scene;
    this.progress.textContent = this.mode === "find"
      ? text("round", { n: Math.min(s.objects.length - this.queue.length, s.objects.length), total: s.objects.length })
      : text("sceneProgress", { n: this.foundIn(s).size, total: s.objects.length });
  },

  // A label bubble over an object: Amharic, how to say it, English.
  bubble(word, spot) {
    this.stage.querySelector(".sv-bubble")?.remove();
    const w = state.words.get(word);
    if (!w) return;
    const b = document.createElement("div");
    b.className = "sv-bubble lg-panel";
    b.innerHTML = `<b lang="am"></b><span class="tr"></span><span class="en"></span>`;
    b.querySelector("b").textContent = w.am;
    b.querySelector(".tr").textContent = w.tr;
    b.querySelector(".en").textContent = w.en;
    b.querySelector(".en").hidden = w.en.toLowerCase() === (w.tr || "").toLowerCase();
    const x = parseFloat(spot.style.left) + parseFloat(spot.style.width) / 2;
    const top = parseFloat(spot.style.top);
    b.style.left = `${Math.min(88, Math.max(12, x))}%`;
    b.style.top = `${Math.max(2, top)}%`;
    if (top < 18) {   // too close to the top edge: show it under the object instead
      b.classList.add("below");
      b.style.top = `${top + parseFloat(spot.style.height)}%`;
    }
    this.stage.append(b);
    clearTimeout(this.bubbleWait);
    this.bubbleWait = setTimeout(() => b.remove(), cfg.scenes.bubbleMs);
  },

  remember(word) {
    const s = this.scene;
    const list = this.found[s.id] || (this.found[s.id] = []);
    if (!list.includes(word)) { list.push(word); saveJSON("sceneFound", this.found); }
    const isNew = !state.collected.includes(word);
    collect(word);
    if (isNew) toast(text("sceneNewWord", { word: state.words.get(word).am }));
  },
  reward(kind, stars) {
    const s = this.scene;
    const d = this.done[s.id] || (this.done[s.id] = {});
    if (d[kind]) return false;
    d[kind] = true;
    saveJSON("sceneDone", this.done);
    addStars(stars);
    return true;
  },

  tap(word, spot) {
    if (this.over) return;
    play(word);
    spot.classList.remove("ping"); void spot.offsetWidth; spot.classList.add("ping");
    this.bubble(word, spot);
    if (this.mode === "explore") {
      spot.classList.add("found");
      this.remember(word);
      this.updateProgress();
      if (this.foundIn(this.scene).size === this.scene.objects.length && this.reward("explore", cfg.scenes.exploreReward)) {
        bumpStat("scenesExplored");
        successChime();
        confetti(this.stage);
        toast(text("sceneAllFound", { n: cfg.scenes.exploreReward }));
      }
      return;
    }
    // Find it: the right object, or a chance to learn the one tapped by mistake.
    if (word === this.target) {
      spot.classList.add("found", "right");
      this.remember(word);
      if (this.firstTry) this.score += 1;
      successChime();
      this.wait = setTimeout(() => { spot.classList.remove("right"); this.askNext(); }, cfg.scenes.nextMs);
    } else {
      this.firstTry = false;
      spot.classList.remove("nope"); void spot.offsetWidth; spot.classList.add("nope"); tell("mood", "sad");
    }
  },
  miss(e) {
    if (this.over || e.target.closest(".sv-spot")) return;
    const r = this.stage.getBoundingClientRect();
    const ring = document.createElement("span");
    ring.className = "sv-ripple";
    ring.style.left = `${e.clientX - r.left}px`; ring.style.top = `${e.clientY - r.top}px`;
    this.stage.append(ring);
    setTimeout(() => ring.remove(), 700);
  },

  askNext() {
    if (this.over) return;
    if (!this.queue.length) { this.updateProgress(); return this.finish(); }
    this.target = this.queue.shift();
    this.updateProgress();
    this.firstTry = true;
    const w = state.words.get(this.target);
    const p = this.prompt;
    p.replaceChildren();
    const say = document.createElement("button");
    say.type = "button"; say.className = "say";
    say.innerHTML = els.gameSay.innerHTML;
    say.setAttribute("aria-label", text("hearAgain"));
    say.addEventListener("click", () => play(this.target));
    const label = document.createElement("span");
    label.className = "sv-ask";
    label.innerHTML = `<span></span> <b lang="am"></b>`;
    label.querySelector("span").textContent = text("sceneFind");
    label.querySelector("b").textContent = w.am;
    p.append(say, label);
    this.wait = setTimeout(() => play(this.target), 250);
  },
  finish() {
    this.over = true;
    const s = this.scene, total = s.objects.length;
    const first = this.reward("find", cfg.scenes.findReward);
    if (first) bumpStat("scenesFound");
    successChime();
    confetti(this.stage, first ? 1 : cfg.confetti.smallSize);
    const p = this.prompt;
    p.replaceChildren();
    const msg = document.createElement("span");
    msg.className = "sv-ask";
    msg.textContent = text("sceneFindDone", { score: this.score, total });
    const again = document.createElement("button");
    again.type = "button"; again.className = "btn btn-gold";
    again.textContent = text("playAgain");
    again.addEventListener("click", () => this.open(s, "find"));
    p.append(msg, again);
  },

  // A liquid-glass magnifier that follows the finger or the mouse over the picture.
  lens(stage, img) {
    const lens = document.createElement("div");
    lens.className = "sv-lens";
    lens.setAttribute("aria-hidden", "true");
    stage.append(lens);
    const z = cfg.scenes.lensZoom, size = cfg.scenes.lensPx, lift = cfg.scenes.lensLiftPx;
    const move = (e) => {
      const r = stage.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (x < 0 || y < 0 || x > r.width || y > r.height) { lens.classList.remove("on"); return; }
      const up = e.pointerType === "mouse" ? 0 : lift;   // keep it clear of the finger
      lens.style.width = lens.style.height = `${size}px`;
      lens.style.left = `${x - size / 2}px`;
      lens.style.top = `${y - size / 2 - up}px`;
      lens.style.backgroundImage = `url("${img.src}")`;
      lens.style.backgroundSize = `${r.width * z}px ${r.height * z}px`;
      lens.style.backgroundPosition = `${size / 2 - x * z}px ${size / 2 - y * z}px`;
      lens.classList.add("on");
    };
    stage.addEventListener("pointermove", move);
    stage.addEventListener("pointerdown", move);
    stage.addEventListener("pointerleave", () => lens.classList.remove("on"));
    stage.addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") lens.classList.remove("on"); });
  },
};
