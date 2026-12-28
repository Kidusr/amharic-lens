"use strict";

// The landing part of Explore: a lens that wanders over a real photo and names what it finds.
// Move it yourself and it follows; tap to hear the word. Below it runs a band of words to tap.
// Photos and their objects come from scenes.json. Settings: config.json → landing.

const landing = {
  still: matchMedia("(prefers-reduced-motion: reduce)"),
  at: 0, on: null, own: 0,

  async start() {
    const $ = (id) => document.getElementById(id);
    Object.assign(this, { stage: $("heroStage"), photo: $("heroPhoto"), glass: $("heroLens"), tag: $("heroTag"), word: $("heroWord"), panel: $("startPanel") });
    // The landing makes room for the camera view as soon as there is something to show.
    const swap = () => { document.body.classList.toggle("landing", !this.panel.hidden && !this.panel.parentElement.hidden); if (this.on) this.go(this.on); }, watch = new MutationObserver(swap);
    for (const el of [this.panel, this.panel.parentElement]) watch.observe(el, { attributes: true, attributeFilter: ["hidden"] });
    swap();
    await scenes.load();
    this.list = cfg.landing.scenes.map((id) => scenes.data.scenes.find((s) => s.id === id)).filter((s) => s?.image && s.objects?.length);
    this.band();
    if (!this.list.length) return;
    this.open(0);
    const follow = (e) => { this.own = performance.now(); const b = this.photo.getBoundingClientRect(); this.move((e.clientX - b.x) / b.width, (e.clientY - b.y) / b.height, true); };
    this.stage.addEventListener("pointermove", follow);
    this.stage.addEventListener("pointerdown", follow);
    this.stage.addEventListener("click", () => this.hear());
    $("heroHear").addEventListener("click", () => this.hear());
    $("heroNext").addEventListener("click", () => this.open((this.at + 1) % this.list.length));
    $("toScenes").addEventListener("click", () => { scenes.open(this.scene, "explore"); scrollTo({ top: 0, behavior: this.still.matches ? "auto" : "smooth" }); });
    addEventListener("resize", () => this.on && this.go(this.on));
    if (!this.still.matches) setInterval(() => this.wander(), cfg.landing.wanderMs);
  },

  open(i) {
    const s = (this.scene = this.list[this.at = i]);
    this.turn = 0;
    this.photo.onload = () => { this.glass.style.backgroundImage = `url("${s.image}")`; this.go(this.middle(s)); };
    this.photo.src = s.image;
    document.getElementById("heroCredit").textContent = [s.credit?.artist, s.credit?.license].filter(Boolean).join(" · ");
  },
  // Start with something near the middle, so the first word is easy to see.
  middle(s) { return [...s.objects].filter((o) => state.words.has(o.word)).sort((a, b) => this.away(a, 0.5, 0.5) - this.away(b, 0.5, 0.5))[0]; },
  centre: (o) => [o.box[0] + o.box[2] / 2, o.box[1] + o.box[3] / 2],
  away(o, x, y) { const [a, b] = this.centre(o); return Math.hypot(a - x, b - y); },

  wander() {
    if (document.hidden || !document.body.classList.contains("landing") || state.tab !== "explore" || performance.now() - this.own < cfg.landing.restMs) return;
    const list = this.scene.objects.filter((o) => state.words.has(o.word));
    this.turn = (this.turn + 1) % list.length;
    if (list[this.turn] === this.on) this.turn = (this.turn + 1) % list.length;
    this.go(list[this.turn]);
  },
  go(o) { if (!o) return; const [x, y] = this.centre(o); this.move(x, y, false, o); },

  move(x, y, byHand, target) {
    const o = cfg.landing, W = this.stage.clientWidth, H = this.stage.clientHeight, size = Math.min(o.lensPx, W * 0.42), z = o.lensZoom, g = this.glass;
    if (!W) return;
    g.classList.toggle("by-hand", byHand); this.tag.classList.toggle("by-hand", byHand);
    g.style.width = g.style.height = `${size}px`;
    g.style.backgroundSize = `${W * z}px ${H * z}px`;
    g.style.backgroundPosition = `${size / 2 - x * W * z}px ${size / 2 - y * H * z}px`;
    g.style.transform = `translate(${x * W - size / 2}px, ${y * H - size / 2}px)`;
    // The word sits under the lens, or above it near the bottom edge.
    const under = y * H + size / 2 + 74 < H;
    this.tag.style.transform = `translate(${Math.min(W - 92, Math.max(92, x * W))}px, ${under ? y * H + size / 2 + 8 : y * H - size / 2 - 66}px) translateX(-50%)`;
    const near = target || this.scene.objects.filter((q) => state.words.has(q.word) && this.within(q, x, y)).sort((a, b) => a.box[2] * a.box[3] - b.box[2] * b.box[3])[0];
    this.name(near || null);
  },
  within({ box: [a, b, w, h] }, x, y) { const r = cfg.landing.reach * 0.3; return x > a - r && x < a + w + r && y > b - r && y < b + h + r; },

  name(o) {
    this.tag.classList.toggle("on", !!o);
    if (!o || o === this.on) { if (o) this.tag.classList.add("on"); return; }
    this.on = o;
    const w = state.words.get(o.word);
    this.tag.querySelector("b").textContent = w.am;
    this.tag.querySelector("span").textContent = w.tr;
    this.word.textContent = w.en;
    if (!this.still.matches) this.word.animate([{ opacity: 0, transform: "translateY(0.35em)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: "cubic-bezier(.2,.8,.2,1)" });
  },
  hear() { if (this.on) { play(this.on.word); this.tag.animate?.([{ scale: 1 }, { scale: 1.12 }, { scale: 1 }], { duration: this.still.matches ? 0 : 340 }); } },

  band() {
    const el = document.getElementById("band"), words = cfg.landing.band.map((id) => state.words.get(id)).filter((w) => w?.image);
    const strip = (copy) => {
      const ul = document.createElement("ul");
      if (copy) { ul.setAttribute("aria-hidden", "true"); ul.className = "copy"; }
      for (const w of words) {
        const b = document.createElement("button"), pic = document.createElement("span"), am = document.createElement("b"), en = document.createElement("small"), li = document.createElement("li");
        b.type = "button"; if (copy) b.tabIndex = -1;
        setPicture(pic, w); am.lang = "am"; am.textContent = w.am; en.textContent = w.en;
        b.append(pic, am, en); b.addEventListener("click", () => play(w.id)); li.append(b); ul.append(li);
      }
      return ul;
    };
    const run = document.createElement("div"); run.className = "band-run"; run.append(strip(false), strip(true));
    el.replaceChildren(run);
  },
};
