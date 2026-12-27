// Liquid glass: glass pieces bend the page behind their rounded edges like a thick lens,
// catch the light where the pointer is, and a glass "drop" slides to the selected tab.
// Every setting lives in config.json → glass. Colours and blur live in style.css (--lg-*).
(async () => {
  let opt;
  try { opt = (await (await fetch("config.json")).json()).glass; } catch { return; }
  if (!opt) return;
  const root = document.documentElement;

  // ---------- light that follows the pointer ----------
  const shineSel = (opt.shine || []).join(",");
  if (shineSel) {
    document.addEventListener("pointermove", (e) => {
      const el = e.target.closest?.(shineSel);
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--lg-x", (((e.clientX - r.left) / r.width) * 100).toFixed(1) + "%");
      el.style.setProperty("--lg-y", (((e.clientY - r.top) / r.height) * 100).toFixed(1) + "%");
    }, { passive: true });
    document.addEventListener("pointerout", (e) => {
      const el = e.target.closest?.(shineSel);
      if (el && !el.contains(e.relatedTarget)) { el.style.removeProperty("--lg-x"); el.style.removeProperty("--lg-y"); }
    }, { passive: true });
  }

  // ---------- the glass drop behind the selected tab ----------
  const slideSel = (opt.slide || []).join(",");
  function placeDrops() {
    if (!slideSel) return;
    document.querySelectorAll(slideSel).forEach((box) => {
      const on = box.querySelector(opt.selected);
      if (!on || !on.offsetWidth) { if (box.classList.contains("has-drop")) box.classList.remove("has-drop"); return; }
      box.style.setProperty("--drop-x", on.offsetLeft + "px");
      box.style.setProperty("--drop-y", on.offsetTop + "px");
      box.style.setProperty("--drop-w", on.offsetWidth + "px");
      box.style.setProperty("--drop-h", on.offsetHeight + "px");
      if (!box.classList.contains("has-drop")) box.classList.add("has-drop");
    });
  }

  // ---------- edge bending (Chromium only; elsewhere the glass is simply clear) ----------
  const canBend = opt.refraction && !!navigator.userAgentData &&
    CSS.supports("backdrop-filter", "url(#a)") && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NS = "http://www.w3.org/2000/svg";
  let defs, made = 0;
  const filters = new Map();

  // A displacement map: grey in the flat middle, pushed along the edge near the rounded rim.
  function mapFor(w, h, radius) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(w, h), d = img.data;
    const r = Math.min(radius, w / 2, h / 2), bezel = Math.min(opt.bezelPx, w / 2, h / 2);
    const hw = w / 2, hh = h / 2;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const px = x + 0.5 - hw, py = y + 0.5 - hh;
        const qx = Math.abs(px) - (hw - r), qy = Math.abs(py) - (hh - r);
        const depth = r - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0);
        let nx = 0, ny = 0, m = 0;
        if (depth >= 0 && depth < bezel) {
          if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy) || 1; nx = qx / l; ny = qy / l; }
          else if (qx > qy) nx = 1; else ny = 1;
          nx *= Math.sign(px) || 1; ny *= Math.sign(py) || 1;
          m = Math.pow(1 - depth / bezel, opt.falloff);
        }
        const i = (y * w + x) * 4;
        d[i] = 128 - nx * m * 127; d[i + 1] = 128 - ny * m * 127; d[i + 2] = 128; d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  }

  // Chrome runs backdrop filters in screen pixels, so on sharp (Retina) screens every size is scaled up.
  function filterFor(w, h, radius, soft) {
    const k = devicePixelRatio || 1;
    const key = w + "x" + h + "r" + radius + "s" + soft + "@" + k;
    if (filters.has(key)) return filters.get(key);
    if (!defs) {
      const svg = document.createElementNS(NS, "svg");
      svg.setAttribute("aria-hidden", "true");
      svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
      defs = document.createElementNS(NS, "defs");
      svg.append(defs); document.body.append(svg);
    }
    const id = "lg-bend-" + ++made;
    const f = document.createElementNS(NS, "filter");
    const set = (el, a) => Object.entries(a).forEach(([k, v]) => el.setAttribute(k, v));
    set(f, { id, x: 0, y: 0, width: w * k, height: h * k, filterUnits: "userSpaceOnUse", primitiveUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB" });
    const im = document.createElementNS(NS, "feImage");
    set(im, { href: mapFor(w, h, radius), x: 0, y: 0, width: w * k, height: h * k, preserveAspectRatio: "none", result: "map" });
    // The blur lives inside the filter: Chrome ignores a CSS blur() written after url().
    const bl = document.createElementNS(NS, "feGaussianBlur");
    set(bl, { in: "SourceGraphic", stdDeviation: soft * k, edgeMode: "duplicate", result: "soft" });
    const dm = document.createElementNS(NS, "feDisplacementMap");
    set(dm, { in: "soft", in2: "map", scale: opt.strength * k, xChannelSelector: "R", yChannelSelector: "G" });
    f.append(im, bl, dm); defs.append(f);
    const url = `url(#${id})`;
    filters.set(key, url);
    return url;
  }

  const sized = new WeakMap();
  const ro = canBend ? new ResizeObserver((list) => list.forEach((e) => bend(e.target))) : null;
  function bend(el) {
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
    if (!w || !h || w * h > opt.maxArea) { el.style.removeProperty("--lg-bend"); return; }
    const cs = getComputedStyle(el);
    const radius = Math.round(parseFloat(cs.borderTopLeftRadius) || 0);
    const soft = parseFloat(cs.getPropertyValue("--lg-soft")) || 0;   // blur amount, from style.css
    const key = w + "x" + h + "r" + radius + "s" + soft + "@" + devicePixelRatio;
    if (sized.get(el) === key) return;
    sized.set(el, key);
    el.style.setProperty("--lg-bend", filterFor(w, h, radius, soft));
  }
  const bendSel = (opt.refract || []).join(",");
  function scan() {
    if (canBend && bendSel) document.querySelectorAll(bendSel).forEach((el) => { if (!sized.has(el)) { sized.set(el, ""); ro.observe(el); } bend(el); });
    placeDrops();
  }

  if (canBend) root.classList.add("lg-bend");
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; scan(); }); } };
  new MutationObserver(later).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-selected", "aria-checked", "hidden", "class"] });
  addEventListener("resize", later);   // also fires when the window moves to a screen with a different sharpness
  document.fonts?.ready.then(later);
  scan();
})();
