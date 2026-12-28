"use strict";

// All settings, words and messages come from config.json and the word list it names.
// Nothing about the vocabulary or tuning lives in this file.

const $ = (id) => document.getElementById(id);
const els = {
  canvas: $("view"), video: $("video"), start: $("startPanel"), startBtn: $("startBtn"),
  startMsg: $("startMsg"), photo: $("photoInput"), photo2: $("photoInput2"),
  tools: $("stageTools"), flip: $("flipBtn"), seen: $("seenList"),
  exploreHint: $("exploreHint"), findBanner: $("findBanner"), findWord: $("findWord"),
  findHint: $("findHint"), hintBtn: $("hintBtn"), skipBtn: $("skipBtn"),
  findStart: $("findStart"), findStop: $("findStop"), modelStatus: $("modelStatus"),
  celebrate: $("celebrate"), stars: $("starCount"), wordCount: $("wordCount"),
  grid: $("wordGrid"), wordsEmpty: $("wordsEmpty"), reset: $("resetBtn"),
  stage: $("stage"), stats: $("stats"), voiceSelect: $("voiceSelect"), slow: $("slowToggle"),
  voiceLabel: $("voiceLabel"), slowLabel: $("slowLabel"),
  zone: $("zone"), zoneLabel: $("zoneLabel"), zoneBtn: $("zoneBtn"),
  viewRow: $("viewRow"), flashcard: $("flashcard"), fcInner: $("fcInner"), fcPic: $("fcPic"),
  fcAm: $("fcAm"), fcTr: $("fcTr"), fcEn: $("fcEn"), fcPlay: $("fcPlay"), fcEmpty: $("fcEmpty"),
  game: $("game"), bubbles: $("bubbles"), gameSay: $("gameSay"), gameRound: $("gameRound"),
  gameScore: $("gameScore"), gameMsg: $("gameMsg"), gameLives: $("gameLives"),
};
const ctx = els.canvas.getContext("2d");

let cfg;                     // loaded from config.json
const state = {
  words: new Map(),          // id -> word entry
  model: null,
  modelLoading: null,
  stream: null,
  facing: null,
  source: null,              // "camera" | "photo"
  photo: null,               // ImageBitmap when using a photo
  detections: [],
  tab: null,          // set by setTab at start: the first tab button, or the one in the address
  lastSpoken: new Map(),     // id -> time
  lastAnySpoken: 0,
  collected: [],
  stars: 0,
  finding: false,            // Explore turned round: the app names a thing, the child finds it
  target: null,
  targetStreak: 0,
  showHint: false,
  paused: false,
  voice: null,               // entry from cfg.voices
  slow: false,
  backend: null,
  detectMs: null,            // smoothed detection time
  cardId: null,              // word on the flashcard
  zoneOn: true,              // only detect inside the scan frame
  streak: new Map(),         // id -> consecutive confident frames
};

const text = (key, vars = {}) =>
  (cfg.text[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");

// Fill every element that names a text key: data-t (text), data-t-title, data-t-label.
function applyTexts() {
  document.querySelectorAll("[data-t]").forEach((el) => { el.textContent = text(el.dataset.t); });
  document.querySelectorAll("[data-t-title]").forEach((el) => { el.title = text(el.dataset.tTitle); });
  document.querySelectorAll("[data-t-label]").forEach((el) => { el.setAttribute("aria-label", text(el.dataset.tLabel)); });
}

// Auto follows the system; light and dark override it.
function applyTheme(choice) {
  if (choice === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = choice;
  document.querySelectorAll("[data-theme-choice]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.themeChoice === choice)));
}

// ---------- storage (optional; the app works without it) ----------
function loadJSON(key, fallback) {
  try { const v = localStorage.getItem(cfg.storagePrefix + key); return v ? JSON.parse(v) : fallback; }
  catch { return fallback; }
}
function saveJSON(key, value) {
  try { localStorage.setItem(cfg.storagePrefix + key, JSON.stringify(value)); } catch { /* private mode */ }
}

// Lets the jebena and the background react: "spoke" (a word or letter), "mood" (happy or sad).
const tell = (name, detail) => dispatchEvent(new CustomEvent(name, { detail }));

// ---------- audio ----------
const audioCache = new Map();
function play(id) {
  const word = state.words.get(id);
  if (!word?.audio || !state.voice) return;
  // A human recording, when there is one, always wins over the computer voices.
  const key = word.recorded ? "recorded/" + id : state.voice.id + "/" + id;
  const src = word.recorded ? `${cfg.recorded.dir}${word.audio}.${word.recorded}` : `${state.voice.dir}${word.audio}.${state.voice.ext}`;
  let a = audioCache.get(key);
  if (!a) { a = new Audio(src); audioCache.set(key, a); }
  a.playbackRate = state.slow ? cfg.speech.slowRate : 1;
  a.currentTime = 0;
  a.play().catch(() => {});
  tell("spoke", { ch: word.am, word });
  const now = performance.now();
  state.lastSpoken.set(id, now);
  state.lastAnySpoken = now;
}
function maybeSpeak(id) {
  const now = performance.now();
  if (now - state.lastAnySpoken < cfg.speech.gapMs) return;
  if (now - (state.lastSpoken.get(id) ?? -Infinity) < cfg.speech.repeatMs) return;
  play(id);
}

let chime;
function successChime() {
  tell("mood", "happy");
  try {
    chime = chime || new (window.AudioContext || window.webkitAudioContext)();
    const t = chime.currentTime;
    // C major arpeggio
    [523.25, 659.25, 783.99].forEach((f, i) => {
      const o = chime.createOscillator(), g = chime.createGain();
      const s = t + i * 0.11;
      o.type = "triangle"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.25, s + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.35);
      o.connect(g).connect(chime.destination);
      o.start(s); o.stop(s + 0.4);
    });
  } catch { /* no Web Audio */ }
}

// ---------- model ----------
// The object finder is a big download, so it is fetched only when the camera or a photo is
// used. Its progress shows on top of the camera picture.
function showModelStatus(message) {
  els.modelStatus.hidden = !message;
  if (els.modelStatus.textContent !== message) els.modelStatus.textContent = message;
}
function loadModel() {
  if (!state.modelLoading) {
    showModelStatus(text("loadingModel"));
    const progress = (share) => showModelStatus(text("loadingModelPct", { n: Math.round(share * 100) }));
    state.modelLoading = Detectors.create(cfg.detector, [...state.words.values()], progress)
      .then(async (m) => {
        // The first run compiles GPU shaders and is slow; do it before real pictures arrive.
        const blank = document.createElement("canvas");
        blank.width = cfg.camera.width; blank.height = cfg.camera.height;
        await m.detect(blank, 1);
        state.backend = m.backend;
        state.model = m;
        refreshGameWords();
        showModelStatus("");
        return m;
      })
      .catch((err) => {
        state.modelLoading = null;
        showModelStatus("");
        err.isModel = true;
        throw err;
      });
  }
  return state.modelLoading;
}

// Words the active detector can actually find.
function detectable(word) {
  if (word.subtypeOf && !cfg.detector.world?.subtypes?.enabled) return false;   // reported as the parent word
  return word.models?.includes(state.model?.vocabulary || cfg.detector.engine);
}
function refreshGameWords() { if (state.tab === "play" && typeof showGameMenu === "function") showGameMenu(); }

function showStats() {
  if (!cfg.detector.showStats || state.detectMs == null) return;
  const where = text(state.backend === "cpu" || state.backend === "wasm" ? "statsCpu" : "statsGpu");
  els.stats.textContent = `${where} · ${state.backend} · ${Math.round(state.detectMs)} ms`;
  els.stats.hidden = false;
}

async function timedDetect(input, max) {
  const t0 = performance.now();
  const preds = await state.model.detect(input, max);
  const ms = performance.now() - t0;
  state.detectMs = state.detectMs == null ? ms : state.detectMs * 0.8 + ms * 0.2;
  showStats();
  return preds;
}

// ---------- camera and photo ----------
async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    els.startMsg.textContent = text("noCamera");
    return;
  }
  els.startBtn.disabled = true;
  try {
    stopCamera();
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: state.facing, width: { ideal: cfg.camera.width }, height: { ideal: cfg.camera.height } },
      audio: false,
    });
    state.stream = stream;
    els.video.srcObject = stream;
    await els.video.play();
    state.source = "camera";
    state.photo = null;
    state.detections = [];
    els.stage.classList.remove("photo");
    updateZone();
    els.start.hidden = true;
    els.tools.hidden = false;
    els.startMsg.textContent = "";
    await loadModel();
    detectLoop();
    updateFinding();
  } catch (err) {
    stopCamera();
    setFinding(false);
    els.startMsg.textContent = text(err?.isModel ? "modelFailed" : err?.name === "NotAllowedError" ? "cameraDenied" : "cameraFailed");
    els.zone.hidden = els.tools.hidden = true;
    els.start.hidden = false;
  } finally {
    els.startBtn.disabled = false;
  }
}
function stopCamera() {
  state.stream?.getTracks().forEach((t) => t.stop());
  state.stream = null;
}

async function usePhoto(file) {
  if (!file) return;
  stopCamera();
  state.source = "photo";
  setFinding(false);   // hunting needs the live camera
  state.photo = await createImageBitmap(file);
  els.stage.classList.add("photo");
  updateZone();
  els.start.hidden = true;
  els.tools.hidden = false;
  state.detections = [];
  render();
  els.startMsg.textContent = "";
  try { await loadModel(); } catch {
    els.startMsg.textContent = text("modelFailed");
    els.start.hidden = false;
    return;
  }
  const preds = await timedDetect(state.photo, cfg.detector.photoMaxObjects);
  handleDetections(preds, state.photo.width, state.photo.height);
}

// ---------- scan frame ----------
const zoneCanvas = document.createElement("canvas");

// The frame's rectangle in video pixels (the video is shown with object-fit: cover).
function zoneInVideo() {
  const vw = els.video.videoWidth, vh = els.video.videoHeight;
  const W = els.stage.clientWidth, H = els.stage.clientHeight;
  if (!vw || !W) return null;
  const scale = Math.max(W / vw, H / vh);
  const ox = (W - vw * scale) / 2, oy = (H - vh * scale) / 2;
  const zw = W * cfg.zone.width, zh = H * cfg.zone.height;
  const x = Math.max(0, ((W - zw) / 2 - ox) / scale), y = Math.max(0, ((H - zh) / 2 - oy) / scale);
  return { x, y, w: Math.min(vw - x, zw / scale), h: Math.min(vh - y, zh / scale) };
}

// Detect only inside the frame: crop that part of the video, run the model on it,
// and move the boxes back into full-video coordinates.
async function detectInZone() {
  const r = zoneInVideo();
  if (!r) return [];
  const k = Math.min(1, cfg.zone.maxInputPx / Math.max(r.w, r.h));
  const cw = Math.round(r.w * k), ch = Math.round(r.h * k);
  // Resizing a canvas reallocates it, and a new input size makes the GPU recompile.
  if (zoneCanvas.width !== cw || zoneCanvas.height !== ch) { zoneCanvas.width = cw; zoneCanvas.height = ch; }
  zoneCanvas.getContext("2d").drawImage(els.video, r.x, r.y, r.w, r.h, 0, 0, zoneCanvas.width, zoneCanvas.height);
  const preds = await timedDetect(zoneCanvas, cfg.detector.maxObjects);
  return preds.map((p) => ({ ...p, bbox: [r.x + p.bbox[0] / k, r.y + p.bbox[1] / k, p.bbox[2] / k, p.bbox[3] / k] }));
}

function updateZone() {
  const show = state.zoneOn && state.source === "camera";
  els.zone.hidden = !show;
  els.zoneBtn.setAttribute("aria-pressed", String(state.zoneOn));
}

// ---------- detection ----------
let looping = false;
async function detectLoop() {
  if (looping) return;
  looping = true;
  while (state.source === "camera" && state.stream) {
    const watching = state.tab === "explore" && !els.viewRow.hidden;   // save the GPU elsewhere
    if (watching && !state.paused && els.video.readyState >= 2 && state.model) {
      const preds = state.zoneOn ? await detectInZone() : await timedDetect(els.video, cfg.detector.maxObjects);
      if (state.source !== "camera") break;
      handleDetections(preds, els.video.videoWidth, els.video.videoHeight);
    }
    await new Promise((r) => setTimeout(r, cfg.detector.intervalMs));
  }
  looping = false;
}

// A detection is only "named" (labelled, spoken, saved) when the model is confident
// and, on the camera, has seen the same object for several frames in a row.
// Anything less gets a "?" box, so a child is never taught a wrong word.
function handleDetections(preds, w, h) {
  const confident = state.model.confident;
  const need = state.source === "camera" ? cfg.speech.stableFrames : 1;
  const sureNow = new Set(preds.filter((p) => p.score >= confident).map((p) => p.class));
  for (const id of [...state.streak.keys()]) if (!sureNow.has(id)) state.streak.delete(id);
  sureNow.forEach((id) => state.streak.set(id, (state.streak.get(id) || 0) + 1));

  state.detections = preds
    .filter((p) => state.words.has(p.class))
    .map((p) => ({ id: p.class, score: p.score, box: p.bbox, w, h,
                   named: p.score >= confident && state.streak.get(p.class) >= need }));
  const anyNamed = state.detections.some((d) => d.named);
  els.zone.classList.toggle("active", anyNamed);
  els.zoneLabel.textContent = text(!anyNamed && state.detections.length ? "holdStill" : "zoneLabel");
  render();

  if (state.finding) return checkTarget();

  // Most confident object first (the biggest box is often the furniture behind it).
  const sorted = state.detections.filter((d) => d.named).sort((a, b) => b.score - a.score);
  const ids = [...new Set(sorted.map((d) => d.id))];
  ids.forEach(collect);
  if (ids[0]) { maybeSpeak(ids[0]); if (ids[0] !== state.cardId) showCard(ids[0]); }
  renderSeen(ids);
}

function collect(id) {
  if (state.collected.includes(id)) return;
  state.collected.push(id);
  saveJSON("collected", state.collected);
  renderWords(id);
  motion.sticker(state.words.get(id));
}

// ---------- pictures ----------
// Every word has a licensed photo (word.image, see scripts/fetch_images.py). Camera
// frames are never kept or shown.
function icon(name, cls = "icon") {
  const img = document.createElement("img");
  img.src = cfg.icons[name];
  img.alt = "";
  img.className = cls;
  img.draggable = false;
  return img;
}

// Score pill: a star image and the number.
function showScore(el, n) { el.replaceChildren(icon("star"), document.createTextNode(" " + text("score", { n }))); }

function setPicture(el, word) {
  if (!word.image) { el.replaceChildren(); el.classList.add("noimg"); return; }
  const img = el.querySelector("img.photo") || document.createElement("img");
  img.className = "photo";
  img.alt = word.en;
  img.loading = "lazy";
  img.decoding = "async";
  img.draggable = false;
  img.src = word.image;
  el.classList.remove("noimg");
  el.replaceChildren(img);
}

function showCard(id) {
  const word = state.words.get(id);
  if (!word) return;
  const changed = state.cardId !== id;
  state.cardId = id;
  els.fcEmpty.hidden = true;
  setPicture(els.fcPic, word);
  els.fcAm.textContent = word.am;
  els.fcTr.textContent = word.tr;
  els.fcEn.textContent = word.en;
  els.fcPlay.setAttribute("aria-label", text("playLabel", word));
  if (changed) {
    els.fcInner.classList.remove("flip");
    void els.fcInner.offsetWidth;   // restart the animation
    els.fcInner.classList.add("flip");
  }
}

// ---------- drawing ----------
function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

// Redrawn only when detections change or the stage resizes. The video itself is a
// normal <video> element, so it stays smooth while the model is busy.
function render() {
  const c = els.canvas;
  const rect = c.getBoundingClientRect();
  if (!rect.width) return;
  const dpr = window.devicePixelRatio || 1;
  if (c.width !== Math.round(rect.width * dpr) || c.height !== Math.round(rect.height * dpr)) {
    c.width = Math.round(rect.width * dpr);
    c.height = Math.round(rect.height * dpr);
  }
  ctx.clearRect(0, 0, c.width, c.height);

  const isCam = state.source === "camera";
  const sw = isCam ? els.video.videoWidth : state.photo?.width;
  const sh = isCam ? els.video.videoHeight : state.photo?.height;
  if (!sw || !sh) return;
  // Camera: same mapping as CSS object-fit: cover. Photo: contain, drawn here.
  const scale = isCam ? Math.max(c.width / sw, c.height / sh) : Math.min(c.width / sw, c.height / sh);
  const ox = (c.width - sw * scale) / 2, oy = (c.height - sh * scale) / 2;
  if (!isCam) {
    ctx.fillStyle = cssVar("--stage-bg");
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(state.photo, ox, oy, sw * scale, sh * scale);
  }
  drawBoxes(scale, ox, oy, dpr);
}
window.addEventListener("resize", render);

function drawBoxes(scale, ox, oy, dpr) {
  const inFind = state.finding;
  const placed = [];   // label rectangles already drawn this frame
  // Smallest boxes first so their labels get the best spot.
  const list = [...state.detections].sort((a, b) => a.box[2] * a.box[3] - b.box[2] * b.box[3]);
  for (const d of list) {
    // Find it: only the target is outlined once named; unsure things stay "?" boxes.
    if (inFind && d.named && d.id !== state.target?.id) continue;
    const [x, y, w, h] = d.box;
    const bx = ox + x * scale, by = oy + y * scale, bw = w * scale, bh = h * scale;
    ctx.lineWidth = (d.named ? 4 : 2.5) * dpr;
    ctx.setLineDash(d.named ? [] : [8 * dpr, 7 * dpr]);
    ctx.strokeStyle = d.named ? cssVar(inFind ? "--box-find" : "--box") : cssVar("--box-unsure");
    roundRect(bx, by, bw, bh, 12 * dpr);
    ctx.stroke();
    ctx.setLineDash([]);
    d.hit = { box: [bx, by, bw, bh], label: null };
    if (inFind && d.named) continue;   // the banner already shows the word

    const size = (d.named ? Math.max(22, Math.min(40, bw / dpr / 5)) : 20) * dpr;
    ctx.font = `800 ${size}px ${cssVar("--am")}`;
    const label = d.named ? state.words.get(d.id).am : text("unsure");
    const pad = 10 * dpr;
    const lw = ctx.measureText(label).width + pad * 2, lh = size + pad * 1.2;
    let lx = Math.max(4 * dpr, Math.min(bx, els.canvas.width - lw - 4 * dpr));
    let ly = Math.max(4 * dpr, by - lh - 4 * dpr);
    // Move down until the label no longer covers another label.
    const overlaps = () => placed.some(([px, py, pw, ph]) => lx < px + pw && lx + lw > px && ly < py + ph && ly + lh > py);
    for (let i = 0; i < 12 && overlaps(); i++) ly += lh + 4 * dpr;
    placed.push([lx, ly, lw, lh]);

    ctx.fillStyle = cssVar("--label-bg");
    roundRect(lx, ly, lw, lh, 10 * dpr);
    ctx.fill();
    ctx.fillStyle = cssVar("--label-ink");
    ctx.textBaseline = "top";
    ctx.fillText(label, lx + pad, ly + pad * 0.45);
    d.hit.label = [lx, ly, lw, lh];
  }
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

els.canvas.addEventListener("click", (e) => {
  const rect = els.canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const px = (e.clientX - rect.left) * dpr, py = (e.clientY - rect.top) * dpr;
  const inside = (r) => r && px >= r[0] && px <= r[0] + r[2] && py >= r[1] && py <= r[1] + r[3];
  // Labels first, then the smallest box under the finger.
  const named = state.detections.filter((d) => d.named);   // never speak a guess
  const hit = named.find((d) => inside(d.hit?.label))
    || named.filter((d) => inside(d.hit?.box))
      .sort((a, b) => a.hit.box[2] * a.hit.box[3] - b.hit.box[2] * b.hit.box[3])[0];
  if (hit) { play(hit.id); if (!state.finding) showCard(hit.id); }
});

// ---------- lists ----------
function card(word, isNew) {
  const li = document.createElement("li");
  li.innerHTML = `<button class="card${isNew ? " new" : ""}" type="button">
      <span class="pic"></span>
      <span class="am" lang="am"></span>
      <span class="meta"><span class="tr"></span><span class="en"></span></span>
      <span class="play" aria-hidden="true"></span>
    </button>`;
  li.querySelector(".am").textContent = word.am;
  li.querySelector(".tr").textContent = word.tr;
  li.querySelector(".en").textContent = word.en;
  li.querySelector(".play").append(icon("speaker"));
  const btn = li.querySelector("button");
  btn.setAttribute("aria-label", text("playLabel", word));
  btn.addEventListener("click", () => { play(word.id); if (state.tab === "explore") showCard(word.id); });
  setPicture(li.querySelector(".pic"), word);
  return li;
}

let lastSeenKey = "";
function renderSeen(ids) {
  const key = ids.join("|");
  if (key === lastSeenKey) return;
  lastSeenKey = key;
  els.seen.replaceChildren(...ids.map((id) => card(state.words.get(id))));
  els.exploreHint.textContent = text(ids.length ? "exploreFound" : "exploreEmpty");
}

function renderWords(newId) {
  if (typeof renderStickerBook === "function") return renderStickerBook(newId);
}

// ---------- Find it: a hunt inside Explore ----------
function setFinding(on) {
  if (state.finding !== on) {
    state.finding = on;
    state.detections = [];
    state.streak.clear();
    if (on) nextTarget(); else state.target = null;
    render();
    lastSeenKey = "~"; renderSeen([]);
  }
  updateFinding();
}
// Show the parts that belong to exploring or to hunting.
function updateFinding() {
  const on = state.finding, here = !els.viewRow.hidden;   // hidden on other tabs and while a picture is open
  els.findBanner.hidden = !on;
  els.flashcard.hidden = on;
  $("explorePanel").hidden = !here || on;
  $("findPanel").hidden = !here || !on;
  els.findStart.hidden = !(here && !on && state.model && state.source === "camera" && state.stream);
}

function hintText(w) { return state.showHint ? `(${w.tr} · ${w.en})` : `(${w.tr})`; }

function nextTarget() {
  const pool = [...state.words.values()].filter((w) => w.tags?.includes(cfg.game.tag) && detectable(w) && w.id !== state.target?.id);
  if (!pool.length) return;
  state.target = pool[Math.floor(Math.random() * pool.length)];
  state.targetStreak = 0;
  els.findWord.textContent = state.target.am;
  els.findHint.textContent = hintText(state.target);
  setTimeout(() => state.target && play(state.target.id), 300);
}

function checkTarget() {
  if (!state.target || state.paused) return;
  const found = state.detections.some((d) => d.named && d.id === state.target.id);
  state.targetStreak = found ? state.targetStreak + 1 : 0;
  if (state.targetStreak >= cfg.game.framesToWin) win();
}

function win() {
  state.paused = true;
  bumpStat("findWins");
  collect(state.target.id);
  state.stars += 1;
  saveJSON("stars", state.stars);
  els.stars.textContent = state.stars;
  successChime();
  setTimeout(() => state.target && play(state.target.id), 450);
  els.celebrate.hidden = false;
  setTimeout(() => {
    els.celebrate.hidden = true;
    state.paused = false;
    state.detections = [];
    if (state.finding) nextTarget();   // the child may have stopped meanwhile
  }, cfg.game.celebrateMs);
}

// ---------- Bubble Pop game ----------
const game = { level: null, pool: [], round: 0, score: 0, target: null, firstTry: true, bubbles: [], raf: 0, last: 0, recent: [] };

// The child's found words first, topped up with starter words so a game never
// runs on just a handful. Shared by every game.
function gamePool() {
  const found = state.collected.filter((id) => state.words.has(id));
  const starter = shuffle([...state.words.values()]
    .filter((w) => w.tags?.includes(cfg.game.tag) && !found.includes(w.id))
    .map((w) => w.id));
  const extra = starter.slice(0, Math.max(0, cfg.play.minPool - found.length));
  return { ids: [...found, ...extra], found: found.length, extra: extra.length };
}
function poolText(pool) {
  if (!pool.extra) return text("playUsesCollected", { n: pool.found });
  if (!pool.found) return text("playUsesStarter");
  return text("playUsesMixed", { n: pool.found, m: pool.extra });
}

// level: one entry of cfg.play.levels; done(score, failed) reports back to the level map.
function startGame(level, done) {
  game.level = level;
  game.done = done;
  game.pool = gamePool().ids;
  game.round = 0;
  game.score = 0;
  game.recent = [];
  game.lives = level.lives || 0;
  showLives();
  els.gameSay.hidden = false;
  els.game.scrollIntoView({ block: "start", behavior: "smooth" });
  nextRound();
  game.last = performance.now();
  cancelAnimationFrame(game.raf);
  game.raf = requestAnimationFrame(tick);
}

function stopGame() {
  cancelAnimationFrame(game.raf);
  game.raf = 0;
  game.bubbles.forEach((b) => b.el.remove());
  game.bubbles = [];
}

function pickTarget() {
  const fresh = game.pool.filter((id) => !game.recent.includes(id));
  const from = fresh.length ? fresh : game.pool;
  const id = from[Math.floor(Math.random() * from.length)];
  game.recent = [id, ...game.recent].slice(0, Math.max(0, game.pool.length - game.level.choices));
  return id;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function nextRound() {
  if (game.round >= game.level.rounds) return endGame(false);
  game.round += 1;
  game.firstTry = true;
  game.target = pickTarget();
  els.gameRound.textContent = text("round", { n: game.round, total: game.level.rounds });
  showScore(els.gameScore, game.score);
  spawnBubbles();
  sayTarget();
}

function sayTarget() {
  play(game.target);
  els.gameSay.classList.remove("pulse");
  void els.gameSay.offsetWidth;
  els.gameSay.classList.add("pulse");
}

function spawnBubbles() {
  game.bubbles.forEach((b) => b.el.remove());
  const others = shuffle(game.pool.filter((id) => id !== game.target)).slice(0, game.level.choices - 1);
  const ids = shuffle([game.target, ...others]);
  const W = els.game.clientWidth, H = els.game.clientHeight;
  const size = Math.min(140, W / ids.length - 8);
  const lane = W / ids.length;
  const secs = game.level.rise;
  game.bubbles = ids.map((id, i) => {
    const word = state.words.get(id);
    const el = document.createElement("button");
    el.type = "button";
    el.className = "bubble";
    const hue = Math.round((i * 360) / ids.length + Math.random() * 30);
    el.style.setProperty("--size", `${size}px`);
    el.style.setProperty("--hue", hue);
    // "mixed" levels show some bubbles as pictures and some as Amharic words.
    const asWord = game.level.show === "am" || (game.level.show === "mixed" && i % 2 === 1);
    if (asWord) {
      const t = document.createElement("span");
      t.className = "word";
      t.lang = "am";
      t.textContent = word.am;
      el.append(t);
      el.setAttribute("aria-label", word.am);
    } else {
      setPicture(el, word);
      el.setAttribute("aria-label", word.en);
    }
    const b = {
      id, el, hue, size,
      x: Math.max(0, lane * i + (lane - size) / 2),
      sway: Math.max(0, Math.min(10, (lane - size) / 2)),   // stay inside the lane
      y: H + size * (0.2 + Math.random() * 0.9),   // start below the bottom, staggered
      vy: (H + size * 2) / secs,
      phase: Math.random() * Math.PI * 2,
      done: false,
    };
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); popBubble(b); });
    els.bubbles.append(el);
    return b;
  });
}

function tick(now) {
  const dt = Math.min(0.05, (now - game.last) / 1000);
  game.last = now;
  let escaped = false;
  for (const b of game.bubbles) {
    if (b.done) continue;
    b.y -= b.vy * dt;
    const sway = Math.sin(now / 700 + b.phase) * b.sway;
    b.el.style.transform = `translate(${b.x + sway}px, ${b.y}px)`;
    if (b.y < -b.size && b.id === game.target) escaped = true;
  }
  if (escaped) {
    // The right bubble floated away: gently start the round again.
    game.firstTry = false;
    if (loseLife()) return;
    flashMsg(text("tryAgain"));
    spawnBubbles();
    sayTarget();
  }
  game.raf = requestAnimationFrame(tick);
}

function popBubble(b) {
  if (b.done) return;
  if (b.id !== game.target) {
    game.firstTry = false;
    if (loseLife()) return;
    b.el.classList.remove("wrong");
    void b.el.offsetWidth;
    b.el.classList.add("wrong");
    tell("mood", "sad");
    sayTarget();
    return;
  }
  b.done = true;
  if (game.firstTry) game.score += 1;
  showScore(els.gameScore, game.score);
  successChime();
  sparks(b);
  b.el.classList.add("popped");
  game.bubbles.forEach((o) => { if (o !== b) { o.done = true; o.el.classList.add("popped"); } });
  collect(b.id);
  setTimeout(nextRound, cfg.play.nextRoundMs);
}

function sparks(b) {
  const rect = b.el.getBoundingClientRect(), box = els.game.getBoundingClientRect();
  const cx = rect.left - box.left + rect.width / 2, cy = rect.top - box.top + rect.height / 2;
  for (let i = 0; i < 12; i++) {
    const s = document.createElement("span");
    s.className = "spark";
    const a = (i / 12) * Math.PI * 2, r = b.size * (0.6 + Math.random() * 0.4);
    s.style.left = `${cx}px`; s.style.top = `${cy}px`;
    s.style.setProperty("--hue", b.hue + i * 8);
    s.style.setProperty("--dx", `${Math.cos(a) * r}px`);
    s.style.setProperty("--dy", `${Math.sin(a) * r}px`);
    els.bubbles.append(s);
    setTimeout(() => s.remove(), 650);
  }
}

let msgTimer;
function flashMsg(msg) {
  els.gameMsg.textContent = msg;
  els.gameMsg.hidden = false;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => (els.gameMsg.hidden = true), 1200);
}

function showLives() {
  els.gameLives.hidden = !game.level?.lives;
  if (!game.level?.lives) return;
  els.gameLives.replaceChildren(...Array.from({ length: game.level.lives }, (_, i) => icon(i < game.lives ? "heart" : "heartEmpty")));
  els.gameLives.setAttribute("aria-label", `${text("livesLeft")}: ${game.lives}`);
}

// Returns true when that was the last life.
function loseLife() {
  if (!game.level.lives) return false;
  game.lives -= 1;
  showLives();
  if (game.lives > 0) return false;
  endGame(true);
  return true;
}

function endGame(failed) {
  stopGame();
  els.gameSay.hidden = true;
  game.target = null;
  game.done?.(game.score, game.level.rounds, failed);
}

// ---------- tabs ----------
// Each tab has its own address (#play, #words, ...), so the back button and shared links work.
// The tab list comes from the buttons in index.html; the first one is the start tab.
const tabButtons = () => [...document.querySelectorAll(".tabs button")];
const tabIds = () => tabButtons().map((b) => b.dataset.tab);
function tabFromHash() {
  const t = decodeURIComponent(location.hash.slice(1));
  return tabIds().includes(t) ? t : null;
}

// Tab changes slide the way you move: to a tab on the right slides left, and back.
function setTab(tab, opts = {}) {
  const from = state.tab, ids = tabIds();
  if (!from || from === tab) { showTab(tab, opts); return; }
  motion.slide(Math.sign(ids.indexOf(tab) - ids.indexOf(from)) || 1, () => showTab(tab, opts));
}

function showTab(tab, { push = false } = {}) {
  state.tab = tab;
  if (push && location.hash.slice(1) !== tab) history.pushState(null, "", "#" + tab);
  $("tabEyebrow").textContent = text(tab + "Eyebrow");
  $("tabTitle").textContent = text(tab === "play" ? "playTitleHead" : tab + "Title");
  $("tabSub").textContent = text(tab + "Sub");
  // An empty text in config hides that line.
  // A tab without a visible title still gets a page heading for screen readers.
  const titled = !!$("tabTitle").textContent;
  if (!titled) $("tabTitle").textContent = text("appHeading");
  $("tabTitle").classList.toggle("sr-only", !titled);
  ["tabEyebrow", "tabSub"].forEach((id) => ($(id).hidden = !$(id).textContent));
  // Only the current tab is in the Tab order; arrow keys move between tabs.
  tabButtons().forEach((b) => { const on = b.dataset.tab === tab; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
  $("wordsPanel").hidden = tab !== "words";
  $("fidelPanel").hidden = tab !== "fidel";
  $("playPanel").hidden = tab !== "play";
  els.viewRow.hidden = tab !== "explore";   // the camera belongs to Explore
  $("landing").hidden = tab !== "explore";
  if (tab === "fidel") fidel.show(); else fidel.hide();
  // Picture worlds sit under the camera on Explore; a picture that is open closes on a tab change.
  if (!scenes.view.hidden) scenes.close();
  $("sceneWrap").hidden = true;
  if (tab === "explore") scenes.renderStrip();
  if (tab !== "play") { stopGame(); practice.stop(); }
  if (tab === "play") showGameMenu();
  if (tab === "words") renderWords();
  setFinding(false);   // a hunt ends when the child leaves; Explore always opens plain
  render();
  if (tab === "explore") { lastSeenKey = "~"; renderSeen([]); }
}

// ---------- wiring ----------
function wire() {
  tabButtons().forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab, { push: true })));
  // Buttons elsewhere that open a tab (data-go-tab="play").
  document.querySelectorAll("[data-go-tab]").forEach((b) => b.addEventListener("click", () => {
    setTab(b.dataset.goTab, { push: true });
    scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }));
  document.querySelector(".tabs").addEventListener("keydown", (e) => {
    const ids = tabIds(), i = ids.indexOf(state.tab);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    let next = null;
    if (step) next = ids[(i + step + ids.length) % ids.length];
    else if (e.key === "Home") next = ids[0];
    else if (e.key === "End") next = ids[ids.length - 1];
    if (!next) return;
    e.preventDefault();
    setTab(next, { push: true });
    tabButtons()[ids.indexOf(next)].focus();
  });
  // Back and forward. Other in-page links (such as the skip link) are not tabs and are left alone.
  addEventListener("popstate", () => {
    const t = location.hash ? tabFromHash() : tabIds()[0];
    if (t && t !== state.tab) setTab(t);
  });
  els.startBtn.addEventListener("click", startCamera);
  els.photo.addEventListener("change", (e) => usePhoto(e.target.files[0]));
  els.photo2.addEventListener("change", (e) => usePhoto(e.target.files[0]));
  els.flip.addEventListener("click", () => {
    state.facing = state.facing === "environment" ? "user" : "environment";
    startCamera();
  });
  els.findWord.addEventListener("click", () => state.target && play(state.target.id));
  els.hintBtn.addEventListener("click", () => {
    state.showHint = !state.showHint;
    els.hintBtn.textContent = text(state.showHint ? "hideEnglish" : "showEnglish");
    if (state.target) els.findHint.textContent = hintText(state.target);
  });
  els.skipBtn.addEventListener("click", nextTarget);
  els.findStart.addEventListener("click", () => {
    setFinding(true);
    els.findWord.focus({ preventScroll: true });
    els.stage.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  });
  els.findStop.addEventListener("click", () => { setFinding(false); els.findStart.focus({ preventScroll: true }); });
  els.fcPlay.addEventListener("click", () => state.cardId && play(state.cardId));
  els.zoneBtn.addEventListener("click", () => {
    state.zoneOn = !state.zoneOn;
    saveJSON("zone", state.zoneOn);
    state.detections = [];
    render();
    updateZone();
  });
  els.gameSay.addEventListener("click", () => game.target && sayTarget());
  els.voiceSelect.addEventListener("change", () => {
    state.voice = cfg.voices.find((v) => v.id === els.voiceSelect.value) || cfg.voices[0];
    saveJSON("voice", state.voice.id);
    play(state.target?.id || state.collected.at(-1) || state.words.keys().next().value);
  });
  els.slow.addEventListener("change", () => {
    state.slow = els.slow.checked;
    saveJSON("slow", state.slow);
  });
  els.reset.addEventListener("click", () => {
    if (!confirm(text("confirmReset"))) return;
    state.collected = []; state.stars = 0;
    saveJSON("collected", []); saveJSON("stars", 0);
    resetProgress();
    els.stars.textContent = "0";
    renderWords();
  });
}

async function init() {
  cfg = await (await fetch("config.json")).json();
  const list = await (await fetch(cfg.words)).json();
  list.forEach((w) => state.words.set(w.id, w));
  state.facing = cfg.camera.facing;
  // Damaged saved data should never break the app: fall back to a fresh start for that piece.
  const collected = loadJSON("collected", []);
  state.collected = Array.isArray(collected) ? collected.filter((id) => typeof id === "string") : [];
  const stars = loadJSON("stars", 0);
  state.stars = Number.isFinite(stars) && stars >= 0 ? stars : 0;
  // Older versions kept camera snapshots; remove them from the device.
  (cfg.purgeStorage || []).forEach((k) => { try { localStorage.removeItem(cfg.storagePrefix + k); } catch { /* private mode */ } });
  state.zoneOn = loadJSON("zone", cfg.zone.enabled);
  els.stage.style.setProperty("--zw", `${cfg.zone.width * 100}%`);
  els.stage.style.setProperty("--zh", `${cfg.zone.height * 100}%`);
  els.zoneLabel.textContent = text("zoneLabel");
  els.zoneBtn.title = els.zoneBtn.ariaLabel = text("zoneToggle");
  updateZone();
  applyTexts();
  applyTheme(loadJSON("theme", "auto"));
  document.querySelectorAll("[data-theme-choice]").forEach((b) => b.addEventListener("click", () => {
    applyTheme(b.dataset.themeChoice);
    saveJSON("theme", b.dataset.themeChoice);
  }));
  els.stars.textContent = state.stars;
  els.hintBtn.textContent = text("showEnglish");
  els.voiceLabel.textContent = text("voice");
  els.slowLabel.textContent = text("slow");
  const savedVoice = loadJSON("voice", cfg.defaultVoice);
  state.voice = cfg.voices.find((v) => v.id === savedVoice) || cfg.voices.find((v) => v.id === cfg.defaultVoice) || cfg.voices[0];
  els.voiceSelect.replaceChildren(...cfg.voices.map((v) => new Option(v.label, v.id, false, v.id === state.voice.id)));
  state.slow = loadJSON("slow", false);
  els.slow.checked = state.slow;
  initProgress();
  motion.init();
  wire();
  renderWords();
  setTab(tabFromHash() || tabIds()[0]);
  setupOffline();
  sky.start();
  buddy.start();
  landing.start();
}

// Works without internet once saved, and can be installed like a phone app.
function setupOffline() {
  const o = cfg.offline;
  if (!o?.enabled || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data?.type !== "offline-ready" || loadJSON("offlineReady", false)) return;
    saveJSON("offlineReady", true);
    toast(text("offlineReady"));
  });
  navigator.serviceWorker.register(o.worker).catch(() => {});
  const btn = $("installBtn");
  let prompt = null;
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); prompt = e; btn.hidden = false; });
  addEventListener("appinstalled", () => { btn.hidden = true; prompt = null; });
  btn.addEventListener("click", async () => { if (!prompt) return; prompt.prompt(); await prompt.userChoice.catch(() => {}); prompt = null; btn.hidden = true; });
}
init();
