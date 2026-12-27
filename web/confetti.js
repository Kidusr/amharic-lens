"use strict";

// Celebration confetti in the Ethiopian colours. confetti() bursts from the middle of the
// screen; confetti(el) bursts from an element; size scales the burst (bigger for boss levels
// and new ranks). Amounts and physics come from config.json → confetti, colours from the CSS
// variables it names. Skipped for people who ask for reduced motion.
const confetti = (() => {
  let canvas, ctx, parts = [], running = false;
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  function colours() {
    const cs = getComputedStyle(document.documentElement);
    return cfg.confetti.colors.map((v) => cs.getPropertyValue(v).trim()).filter(Boolean);
  }
  function setup() {
    if (canvas) return;
    canvas = document.createElement("canvas");
    canvas.className = "confetti";
    canvas.setAttribute("aria-hidden", "true");
    document.body.append(canvas);
    ctx = canvas.getContext("2d");
    const fit = () => { const k = devicePixelRatio || 1; canvas.width = innerWidth * k; canvas.height = innerHeight * k; ctx.setTransform(k, 0, 0, k, 0, 0); };
    fit(); addEventListener("resize", fit);
  }
  function tick() {
    const c = cfg.confetti;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    const now = performance.now();
    parts = parts.filter((p) => now - p.born < c.lifeMs && p.y < innerHeight + 40);
    for (const p of parts) {
      p.vx *= c.drag; p.vy = p.vy * c.drag + c.gravity;
      p.x += p.vx; p.y += p.vy; p.spin += p.vs;
      const fade = 1 - Math.max(0, (now - p.born - c.lifeMs * 0.7) / (c.lifeMs * 0.3));
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.spin);
      ctx.scale(1, Math.cos(p.spin * 2));   // flutter like paper
      ctx.fillStyle = p.color;
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2); ctx.fill(); }
      else ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    }
    if (parts.length) requestAnimationFrame(tick); else { running = false; ctx.clearRect(0, 0, innerWidth, innerHeight); }
  }
  return function burst(from, size = 1) {
    if (still.matches || !cfg?.confetti) return;
    setup();
    const c = cfg.confetti;
    let x = innerWidth / 2, y = innerHeight * c.originY;
    const r = from?.getBoundingClientRect?.();
    if (r && r.width && r.height) { x = r.left + r.width / 2; y = r.top + r.height / 2; }   // hidden elements burst from the centre
    const cols = colours();
    const n = Math.round(c.count * size);
    const born = performance.now();
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * c.spread;
      const v = c.speed * (0.45 + Math.random() * 0.75) * Math.sqrt(size);
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, spin: Math.random() * 6, vs: (Math.random() - 0.5) * 0.3,
        size: c.sizePx * (0.6 + Math.random() * 0.8), color: cols[i % cols.length], round: Math.random() < 0.3, born });
    }
    if (!running) { running = true; requestAnimationFrame(tick); }
  };
})();
