"use strict";

// The jebena: a coffee pot whose belly is a camera lens. The lens is its eye. It watches the
// pointer, blinks like a shutter, shows the first letter of whatever is being said, and teaches
// a word when tapped. Settings: config.json → buddy. Uses cfg, state, text, play, setPicture, tell and sky.

const buddy = {
  me: document.getElementById("buddy"), bubble: document.getElementById("buddyBubble"),
  still: matchMedia("(prefers-reduced-motion: reduce)"),
  point: null, frame: 0, moved: 0,

  drawing: `<svg viewBox="-6 -22 144 180" aria-hidden="true">
    <ellipse class="floor" cx="66" cy="150" rx="36" ry="5"/>
    <g class="steam"><path d="M8 32q-7-8 0-16t0-16"/><path d="M20 30q-6-7 0-14t0-14"/></g>
    <g class="jump"><g class="lean">
      <path class="line" d="M79 41q33 0 27 35" stroke-width="14"/><path class="handle" d="M79 41q33 0 27 35" stroke-width="6.500"/>
      <path class="pot" d="M30 74Q8 68 9 43l12-3q2 18 20 22z"/>
      <path class="pot" d="M50 62 53 27h26l3 35a43 43 0 1 1-32 0z"/>
      <g class="lid"><path d="M50 27q0-14 16-14t16 14z"/><circle cx="66" cy="10" r="4.500"/></g>
      <circle class="ring" cx="66" cy="100" r="31"/><circle class="glass" cx="66" cy="100" r="25.500"/>
      <g class="iris"><circle cx="66" cy="100" r="15"/><text x="66" y="101" text-anchor="middle" dominant-baseline="central" lang="am"></text></g>
      <circle class="glint" cx="77" cy="88" r="4.500"/>
      <g class="shutter"><path d="M40.500 100a25.500 25.500 0 0 1 51 0z"/><path d="M40.500 100a25.500 25.500 0 0 0 51 0z"/></g>
      <path class="mouth smile" d="M59 136q7 4.500 14 0"/><path class="mouth sad" d="M59 139q7-5 14 0"/>
      <g class="hat"></g>
    </g></g></svg>`,

  start() {
    const me = this.me;
    me.innerHTML = this.drawing;   // the fixed drawing above, nothing from outside
    this.iris = me.querySelector(".iris"); this.letter = me.querySelector(".iris text");
    this.rest();
    addEventListener("pointermove", (e) => { this.moved = performance.now(); this.look(e.clientX, e.clientY); }, { passive: true });
    addEventListener("pointerdown", (e) => { this.look(e.clientX, e.clientY); this.wake(); }, { passive: true });
    // With the keyboard it looks at whatever has the focus.
    addEventListener("focusin", (e) => { if (!e.target.matches?.(":focus-visible")) return; const b = e.target.getBoundingClientRect(); this.look(b.x + b.width / 2, b.y + b.height / 2); });
    addEventListener("click", (e) => { if (e.target.closest?.("button, a, .btn") && !e.target.closest("#buddy")) this.feel("happy"); }, true);
    addEventListener("mood", (e) => this.feel(e.detail));
    addEventListener("spoke", (e) => this.say(e.detail));
    const dress = () => { me.querySelector(".hat").innerHTML = sky.hat || ""; me.classList.toggle("dressed", !!sky.hat); };
    addEventListener("season", dress); dress();
    addEventListener("season", (e) => { if (e.detail && !this.greeted && this.bubble.hidden) this.greet(e.detail); this.greeted = true; });
    me.addEventListener("click", () => { if (this.bubble.hidden || this.bubble.dataset.kind === "hello") this.teach(); else this.close(); });
    addEventListener("pointerdown", (e) => { if (!this.bubble.hidden && !e.target.closest("#buddyBubble, #buddy")) this.close(); });
    addEventListener("keydown", (e) => { if (e.key === "Escape" && !this.bubble.hidden) { const inside = this.bubble.contains(document.activeElement); this.close(); if (inside) me.focus(); } });
    setInterval(() => { if (performance.now() - this.moved < 2000) this.wake(); }, 2000);
    this.wake();
  },

  rest() { this.letter.textContent = cfg.text.tabFidel ? "አ" : ""; },
  look(x, y) {
    this.point = [x, y];
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      const b = this.me.getBoundingClientRect(), o = cfg.buddy;
      if (!b.width) return;
      const dx = this.point[0] - (b.x + b.width / 2), dy = this.point[1] - (b.y + b.height * 0.68), far = Math.hypot(dx, dy) || 1, r = o.reach * Math.min(1, far / o.near);
      this.iris.style.transform = `translate(${(dx / far) * r}px, ${(dy / far) * r}px)`;
      this.me.style.setProperty("--lean", `${Math.max(-1, Math.min(1, dx / innerWidth)) * o.lean}deg`);
    });
  },
  wake() { this.me.classList.remove("asleep"); clearTimeout(this.dozing); this.dozing = setTimeout(() => this.me.classList.add("asleep"), cfg.buddy.sleepAfter * 1000); },
  feel(name) {
    this.wake();
    clearTimeout(this.ending);
    this.me.dataset.mood = ""; void this.me.offsetWidth;   // so the same mood can start again at once
    this.me.dataset.mood = name;
    this.ending = setTimeout(() => { this.me.dataset.mood = ""; }, cfg.buddy.lastsMs[name] || 1500);
  },
  // The lens shows the letter that is being heard.
  say({ ch }) {
    this.wake();
    this.letter.textContent = [...ch][0];
    this.me.classList.remove("saying"); void this.me.offsetWidth; this.me.classList.add("saying");
    clearTimeout(this.saying);
    this.saying = setTimeout(() => { this.me.classList.remove("saying"); this.rest(); }, cfg.buddy.letterMs);
  },

  el(tag, props = {}, ...inside) { const e = Object.assign(document.createElement(tag), props); e.append(...inside); return e; },
  show(kind, ...inside) { clearTimeout(this.closing); this.bubble.dataset.kind = kind; this.bubble.replaceChildren(...inside); this.bubble.hidden = false; this.me.setAttribute("aria-expanded", "true"); },
  close() { clearTimeout(this.closing); this.bubble.hidden = true; this.me.setAttribute("aria-expanded", "false"); },
  greet(season) {
    if (state.tab !== "explore" || state.stream) return;
    this.show("hello", this.el("p", { textContent: season.greeting }), this.el("p", { className: "hint", textContent: text("buddyHello") }));
    this.closing = setTimeout(() => this.close(), cfg.buddy.greetMs);
    this.feel("happy");
  },
  teach() {
    const pool = [...state.words.values()].filter((w) => w.image && w.audio && w.id !== this.word?.id && (w.pronunciation === "ok" || w.recorded));
    this.word = pool[(Math.random() * pool.length) | 0];
    if (!this.word) return;
    const w = this.word, pic = this.el("span", { className: "bb-pic" }), am = this.el("b", { textContent: w.am, lang: "am" });
    setPicture(pic, w);
    const button = (key, run, cls = "btn btn-ghost") => this.el("button", { type: "button", className: cls, textContent: text(key), onclick: run });
    this.show("word", this.el("div", { className: "bb-word" }, pic, this.el("div", { role: "status" }, am, this.el("span", { textContent: `${w.tr} · ${w.en}` }))),
      this.el("div", { className: "bb-row" }, button("buddyHear", () => play(w.id), "btn btn-gold"), button("buddyAnother", () => { this.teach(); this.bubble.querySelectorAll("button")[1].focus({ preventScroll: true }); }), button("buddyDress", () => this.outfits())));
    play(w.id);
    this.feel("happy");
    const b = this.me.getBoundingClientRect();
    sky.burst(b.x + b.width * 0.15, b.y + b.height * 0.25, [...w.am].filter((c) => c.trim()));
  },
  outfits() {
    const list = [{ id: "auto", name: text("outfitAuto") }, { id: "none", name: text("outfitNone") }, ...cfg.seasons.list];
    const row = this.el("div", { className: "bb-row bb-outfits", role: "group", ariaLabel: text("buddyPick") }), line = this.el("p", { textContent: sky.season?.greeting || text("buddyPick") });
    line.setAttribute("role", "status");
    for (const s of list) {
      const b = this.el("button", { type: "button", className: "chip-btn", textContent: s.name });
      b.setAttribute("aria-pressed", String(sky.choice === s.id));
      b.onclick = async () => { await sky.dress(s.id); for (const o of row.children) o.setAttribute("aria-pressed", String(o === b)); line.textContent = sky.season?.greeting || text("buddyPick"); this.feel("happy"); const r = this.me.getBoundingClientRect(); sky.burst(r.x + r.width / 2, r.y + r.height / 3); };
      row.append(b);
    }
    this.show("outfits", line, row);
    row.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
  },
};
