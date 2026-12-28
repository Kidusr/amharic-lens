"use strict";

// The living background: ፊደል letters drift behind the page and the pointer pushes them aside.
// Around a holiday, things that belong to it drift along. It also knows the season and dresses
// the logo. Settings: config.json → sky and seasons. Uses cfg, loadJSON, saveJSON and fidel.

const sky = {
  canvas: document.getElementById("sky"),
  still: matchMedia("(prefers-reduced-motion: reduce)"),
  letters: [], bits: [], season: null, art: null, image: null,
  point: [-999, -999], going: false,

  async start() {
    this.g = this.canvas.getContext("2d");
    await fidel.load();
    this.letters = fidel.data.rows.flatMap((r) => r.letters.map((l) => l.ch));
    try { this.art = new DOMParser().parseFromString(await (await fetch(cfg.seasons.art)).text(), "image/svg+xml"); } catch { /* everyday clothes, then */ }
    const kept = new URLSearchParams(location.search).get("season") || loadJSON("outfit", "auto");
    this.choice = kept === "none" || this.find(kept) ? kept : "auto";
    await this.dress(this.choice, true);
    addEventListener("pointermove", (e) => { this.point = [e.clientX, e.clientY]; }, { passive: true });
    document.addEventListener("visibilitychange", () => this.run());
    new MutationObserver(() => { this.colour = null; }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  },

  find(id) { return cfg.seasons.list.find((s) => s.id === id) || null; },
  drawing(id) { return (id && this.art?.getElementById(id)?.innerHTML) || ""; },

  // choice: "auto" goes by the date, "none" is everyday, otherwise the id of a season.
  async dress(choice, first = false) {
    this.choice = choice;
    if (!first) saveJSON("outfit", choice);
    this.season = choice === "auto" ? seasonOn(cfg.seasons.list) : this.find(choice);
    const wear = this.drawing(this.season?.wear);
    // The hats were drawn for a head 76 wide at (22, 14); this puts them on the jebena's neck.
    this.hat = wear ? `<g transform="translate(33 17) scale(.55)">${wear}</g>` : "";
    document.querySelectorAll(".logo").forEach((el) => {
      el.querySelector("svg")?.remove();
      if (this.hat) el.insertAdjacentHTML("beforeend", `<svg viewBox="0 0 64 64" aria-hidden="true"><g transform="translate(5.300 3.600) scale(.4)">${this.hat}</g></svg>`);
    });
    this.tabIcon();
    this.image = null;
    const drift = this.drawing(this.season?.drift);
    if (drift) {
      const img = new Image();
      img.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="80" height="80">${drift}</svg>`)}`;
      try { await img.decode(); this.image = img; } catch { /* letters only */ }
    }
    const n = Math.round(cfg.sky.letters * Math.min(1, innerWidth / 1100 + 0.2));
    this.bits = Array.from({ length: n }, (_, i) => this.bit(i));
    dispatchEvent(new CustomEvent("season", { detail: this.season }));
    this.run();
  },

  async tabIcon() {
    const link = document.querySelector('link[rel="icon"]');
    if (!this.hat) { link.href = cfg.seasons.logo; return; }
    const hat = this.hat, logo = (await (await fetch(cfg.seasons.logo)).text()).replace(/^[^]*?<svg[^>]*>|<\/svg>\s*$/g, "");
    if (hat === this.hat) link.href = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -8 72 72">${`<g transform="translate(4 0)">${logo}<g transform="translate(5.300 3.600) scale(.4)">${hat}</g></g>`}</svg>`)}`;
  },

  bit(i) {
    const o = cfg.sky, size = o.size[0] + Math.random() * (o.size[1] - o.size[0]);
    return { x: Math.random() * innerWidth, y: Math.random() * innerHeight, vx: 0, vy: 0, size, turn: (Math.random() - 0.5) * 0.7, phase: Math.random() * 6.28, speed: 0.6 + Math.random() * 0.8,
      ch: this.image && i % 2 ? null : this.letters[(Math.random() * this.letters.length) | 0] };
  },

  // The camera and the games need the graphics chip more than the background does.
  resting() { return document.hidden || !!state.stream || !els.game.hidden; },
  run() {
    if (this.going || this.resting() || !this.bits.length) return;
    if (this.still.matches) { this.paint(0); return; }
    this.going = true;
    let last = performance.now();
    const step = (now) => {
      if (this.resting()) { this.going = false; setTimeout(() => this.wait(), 1000); return; }
      this.paint(Math.min(0.05, (now - last) / 1000));
      last = now;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  },
  wait() { if (this.going || document.hidden) return; if (this.resting()) setTimeout(() => this.wait(), 1000); else this.run(); },

  paint(dt) {
    const o = cfg.sky, g = this.g, W = innerWidth, H = innerHeight, k = Math.min(o.sharpness, devicePixelRatio || 1), c = this.canvas;
    if (c.width !== Math.round(W * k) || c.height !== Math.round(H * k)) { c.width = Math.round(W * k); c.height = Math.round(H * k); }
    this.colour ||= getComputedStyle(document.documentElement).getPropertyValue("--drift").trim();
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, W, H);
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = this.colour;
    this.bits = this.bits.filter((b) => {
      const dx = b.x - this.point[0], dy = b.y - this.point[1], far = Math.hypot(dx, dy) || 1;
      if (far < o.push) { const f = (1 - far / o.push) * 900 * dt; b.vx += (dx / far) * f; b.vy += (dy / far) * f; }
      b.vx *= 0.96; b.vy *= 0.96; b.phase += dt;
      b.x += (b.vx + Math.sin(b.phase) * o.sway) * dt;
      b.y += (b.vy + o.fall * b.speed) * dt;
      if (b.life !== undefined) { b.life -= dt; if (b.life <= 0) return false; }
      else { if (b.y > H + 50) { b.y = -50; b.x = Math.random() * W; } if (b.x < -60) b.x = W + 50; if (b.x > W + 60) b.x = -50; if (b.y < -60) b.y = H + 40; }
      g.save();
      g.globalAlpha = o.strength * Math.min(1, b.life ?? 1);
      g.translate(b.x, b.y); g.rotate(b.turn + Math.sin(b.phase * 0.6) * 0.2);
      if (b.ch) { g.font = `800 ${b.size}px "Noto Sans Ethiopic", Nyala, Kefa, sans-serif`; g.fillText(b.ch, 0, 0); } else g.drawImage(this.image, -b.size / 2, -b.size / 2, b.size, b.size);
      g.restore();
      return true;
    });
  },

  // Letters fly out of a place, such as the jebena's spout.
  burst(x, y, chars) {
    if (this.still.matches || !this.bits.length) return;
    for (let i = 0; i < cfg.sky.burst && this.bits.length < 90; i++) {
      const a = Math.random() * 6.28, v = 200 + Math.random() * 420;
      this.bits.push({ ...this.bit(i), x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, life: 1.4 + Math.random(), ...(chars && i % 2 === 0 && { ch: chars[i % chars.length] }) });
    }
    this.run();
  },
};
