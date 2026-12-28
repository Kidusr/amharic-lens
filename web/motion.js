"use strict";

// Motion that explains what just happened. Everything here is skipped when the device asks
// for reduced motion. Timings: config.json → motion; slide distance and stagger: style.css.
//   motion.sticker(word)   a new word's photo flies into the My words tab
//   motion.bump(el)        a counter pops when its number goes up (stars, words)
//   motion.slide(dir, fn)  tab change: the page slides the way you move (View Transitions)
// Uses cfg from app.js.

const motion = {
  still: matchMedia("(prefers-reduced-motion: reduce)"),
  pointer: null,

  init() {
    addEventListener("pointerdown", (e) => { this.pointer = { x: e.clientX, y: e.clientY, t: performance.now() }; }, { capture: true, passive: true });
    // The star count pops whenever it goes up, wherever the stars came from.
    const stars = document.getElementById("starCount");
    let last = Number(stars.textContent) || 0;
    new MutationObserver(() => {
      const n = Number(stars.textContent) || 0;
      if (n > last) this.bump(stars.closest(".stars"));
      last = n;
    }).observe(stars, { childList: true, characterData: true, subtree: true });
  },

  visible(el) {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.width && r.height && getComputedStyle(el).visibility !== "hidden" ? r : null;
  },

  // Where the sticker starts: where the child just tapped, else the flashcard photo, else the middle.
  origin() {
    const m = cfg.motion;
    if (this.pointer && performance.now() - this.pointer.t < m.pointerFreshMs) return this.pointer;
    const card = this.visible(document.getElementById("fcPic"));
    if (card) return { x: card.left + card.width / 2, y: card.top + card.height / 2 };
    return { x: innerWidth / 2, y: innerHeight / 2 };
  },

  bump(el) {
    if (!el || this.still.matches) return;
    const m = cfg.motion;
    el.animate([{ transform: "scale(1)" }, { transform: `scale(${m.bumpScale})` }, { transform: "scale(1)" }],
      { duration: m.bumpMs, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" });
  },

  sticker(word) {
    const tab = document.querySelector('.tabs [data-tab="words"]');
    const badge = document.getElementById("wordCount");
    const to = this.visible(badge) || this.visible(tab);
    if (!word?.image || !to || this.still.matches) { this.bump(badge); return; }
    const m = cfg.motion, s = m.stickerPx;
    const from = this.origin();
    const img = document.createElement("img");
    img.src = word.image; img.alt = ""; img.className = "fly-sticker";
    img.style.width = img.style.height = s + "px";
    document.body.append(img);
    const x0 = from.x - s / 2, y0 = from.y - s / 2;
    const x1 = to.left + to.width / 2 - s / 2, y1 = to.top + to.height / 2 - s / 2;
    // A short hop up, then an arc into the tab, shrinking as it lands.
    const midX = x0 + (x1 - x0) * 0.35, midY = Math.min(y0, y1) - m.arcPx;
    const fly = img.animate([
      { transform: `translate(${x0}px, ${y0}px) scale(0.4) rotate(-10deg)`, opacity: 0 },
      { transform: `translate(${x0}px, ${y0 - m.hopPx}px) scale(1.1) rotate(4deg)`, opacity: 1, offset: 0.22 },
      { transform: `translate(${midX}px, ${midY}px) scale(0.85) rotate(-4deg)`, opacity: 1, offset: 0.6 },
      { transform: `translate(${x1}px, ${y1}px) scale(0.3) rotate(0deg)`, opacity: 0.85 },
    ], { duration: m.flyMs, easing: "cubic-bezier(0.45, 0, 0.25, 1)", fill: "forwards" });
    const land = () => { img.remove(); this.bump(this.visible(badge) ? badge : tab); };
    fly.onfinish = land; fly.oncancel = land;
  },

  // Tab change. dir is +1 (to a tab further right) or -1. Falls back to an instant change.
  slide(dir, change) {
    if (!document.startViewTransition || this.still.matches || document.hidden) { change(); return; }
    const root = document.documentElement;
    root.style.setProperty("--vt-dir", dir);
    root.classList.add("vt-sliding");
    const t = document.startViewTransition(change);
    t.ready.catch(() => {});   // resizing the window cuts the slide short, which is fine
    t.finished.catch(() => {}).finally(() => root.classList.remove("vt-sliding"));
  },
};
