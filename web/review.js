"use strict";

// Pronunciation review: listen, mark right/wrong, record a human version or type a
// respelling. Saves straight into the project (words.json and audio/recorded/) through
// the File System Access API, so no server is needed.

const $ = (id) => document.getElementById(id);
let cfg, words = [], dir = null, filter, recorder = null;
const pendingAudio = new Set();   // words whose respelling changed: TTS must be rebuilt

const text = (key, vars = {}) => (cfg.text[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");

function applyTexts() {
  document.querySelectorAll("[data-t]").forEach((el) => { el.textContent = text(el.dataset.t); });
  document.querySelectorAll("[data-t-placeholder]").forEach((el) => { el.placeholder = text(el.dataset.tPlaceholder); });
  document.querySelectorAll("[data-t-label]").forEach((el) => { el.setAttribute("aria-label", text(el.dataset.tLabel)); });
}

// ---------- saving ----------
// Same layout as the Python scripts write: one word per line.
function wordsJson() {
  return "[\n" + words.map((w) => "  " + JSON.stringify(w)).join(",\n") + "\n]\n";
}

async function writeFile(path, data) {
  const parts = path.split("/").filter(Boolean);
  let d = dir;
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
  const fh = await d.getFileHandle(parts.at(-1), { create: true });
  const out = await fh.createWritable();
  await out.write(data);
  await out.close();
}

async function removeFile(path) {
  const parts = path.split("/").filter(Boolean);
  try {
    let d = dir;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
    await d.removeEntry(parts.at(-1));
  } catch { /* already gone */ }
}

async function saveWords() {
  if (!dir) { alert(text("reviewNeedFolder")); return false; }
  await writeFile(cfg.words, wordsJson());
  return true;
}

async function connect() {
  if (!window.showDirectoryPicker) { $("folder").textContent = text("reviewNoFs"); return; }
  $("folder").textContent = text("reviewPickHint");
  try {
    const d = await window.showDirectoryPicker({ mode: "readwrite" });
    await d.getFileHandle("config.json");   // must be the web folder
    dir = d;
    $("folder").textContent = text("reviewConnected", { name: d.name });
    $("connect").hidden = true;
  } catch (err) {
    if (err.name !== "AbortError") $("folder").textContent = text("reviewNotProject");
  }
}

// ---------- audio ----------
let player = new Audio();
function playUrl(url) { player.pause(); player = new Audio(url + "?v=" + Date.now()); player.play().catch(() => {}); }

function recordFormat() {
  const f = cfg.recorded.formats.find(([mime]) => window.MediaRecorder?.isTypeSupported?.(mime));
  return f || null;
}

async function record(word, row) {
  const btn = row.querySelector(".rec");
  if (recorder) { recorder.stop(); return; }
  if (!dir) { alert(text("reviewNeedFolder")); return; }
  const fmt = recordFormat();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { alert(text("reviewMicDenied")); return; }
  const chunks = [];
  recorder = new MediaRecorder(stream, fmt ? { mimeType: fmt[0] } : undefined);
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    clearTimeout(recorder.timer);
    recorder = null;
    btn.classList.remove("live");
    btn.textContent = text("reviewRecord");
    const blob = new Blob(chunks, { type: chunks[0]?.type || (fmt && fmt[0]) });
    showTake(word, row, blob, fmt ? fmt[1] : "webm");
  };
  recorder.start();
  recorder.timer = setTimeout(() => recorder?.stop(), cfg.recorded.maxSeconds * 1000);
  btn.classList.add("live");
  btn.textContent = text("reviewStop");
}

function showTake(word, row, blob, ext) {
  const fix = row.querySelector(".rv-fix");
  fix.querySelector(".take")?.remove();
  const take = document.createElement("span");
  take.className = "take";
  const audio = document.createElement("audio");
  audio.controls = true;
  audio.src = URL.createObjectURL(blob);
  const use = button(text("reviewUse"), "chip on", async () => {
    await writeFile(`${cfg.recorded.dir}${word.audio}.${ext}`, blob);
    word.recorded = ext;
    delete word.review;
    word.pronunciation = "recorded";
    if (await saveWords()) { take.remove(); renderRow(word, row); }
  });
  take.append(audio, use);
  fix.append(take);
  audio.play().catch(() => {});
}

// ---------- rows ----------
function button(label, cls, onClick, iconName) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cls;
  b.textContent = label;
  if (iconName) { const i = document.createElement("img"); i.src = cfg.icons[iconName]; i.alt = ""; i.className = "icon"; b.prepend(i, " "); }
  b.addEventListener("click", onClick);
  return b;
}

function status(w) {
  if (w.recorded) return ["rec", text("reviewStatusRec")];
  if (w.pronunciation === "wrong") return ["wrong", text("reviewStatusWrong")];
  if (w.pronunciation === "ok") return ["ok", text("reviewStatusOk")];
  return ["", text("reviewStatusNew")];
}

function renderRow(w, row = document.createElement("li")) {
  const [cls, label] = status(w);
  row.className = "rv-row " + (cls === "rec" ? "ok" : cls);
  row.replaceChildren();

  const pic = document.createElement("span");
  pic.className = "rv-pic";
  if (w.image) { const img = document.createElement("img"); img.src = w.image; img.alt = ""; img.loading = "lazy"; pic.append(img); }
  const info = document.createElement("div");
  info.className = "rv-word";
  info.innerHTML = `<div class="am" lang="am"></div><div class="meta"><span class="tr"></span> · <span class="en"></span><span class="rv-status"></span></div>`;
  info.querySelector(".am").textContent = w.am;
  info.querySelector(".tr").textContent = w.tr;
  info.querySelector(".en").textContent = w.en;
  info.querySelector(".rv-status").textContent = label;

  const actions = document.createElement("div");
  actions.className = "rv-actions";
  actions.append(
    button(text("reviewOk"), "chip" + (w.pronunciation === "ok" ? " on" : ""), async () => {
      w.pronunciation = "ok"; delete w.review;
      if (await saveWords()) renderRow(w, row);
    }),
    button(text("reviewWrong"), "chip bad" + (w.pronunciation === "wrong" ? " on" : ""), async () => {
      w.pronunciation = "wrong";
      if (await saveWords()) renderRow(w, row);
    }),
  );

  const voices = document.createElement("div");
  voices.className = "rv-voices";
  cfg.voices.forEach((v) => voices.append(button(v.label, "chip", () => playUrl(`${v.dir}${w.audio}.${v.ext}`), "speaker")));
  if (w.recorded) voices.append(button(text("reviewMine"), "chip mine", () => playUrl(`${cfg.recorded.dir}${w.audio}.${w.recorded}`), "speaker"));

  row.append(pic, info, actions, voices);

  // Fixing tools, shown for words marked wrong.
  if (w.pronunciation === "wrong" || w.recorded) {
    const fix = document.createElement("div");
    fix.className = "rv-fix";
    const rec = button(text("reviewRecord"), "chip rec", () => record(w, row));
    const lab = document.createElement("label");
    lab.textContent = text("reviewSay");
    const input = document.createElement("input");
    input.lang = "am";
    input.value = w.say || "";
    input.placeholder = w.am;
    input.addEventListener("change", async () => {
      const v = input.value.trim();
      if (v && v !== w.am) w.say = v; else delete w.say;
      // Remove the old computer audio so make_audio.py rebuilds it from the respelling.
      if (dir) for (const voice of cfg.voices) await removeFile(`${voice.dir}${w.audio}.${voice.ext}`);
      pendingAudio.add(w.id);
      showPending();
      await saveWords();
    });
    lab.htmlFor = input.id = "say-" + w.audio;
    fix.append(rec, lab, input);
    row.append(fix);
  }
  return row;
}

function showPending() {
  const el = $("pending");
  el.hidden = pendingAudio.size === 0;
  el.textContent = `${text("reviewSayHint", { n: pendingAudio.size })}  .venv/bin/python scripts/make_audio.py --words ${[...pendingAudio].join(",")}`;
}

function matches(w) {
  const q = $("search").value.trim().toLowerCase();
  if (q && ![w.am, w.tr, w.en, w.id].some((s) => String(s).toLowerCase().includes(q))) return false;
  if (filter === "needs") return !w.recorded && w.pronunciation !== "ok";
  if (filter === "wrong") return w.pronunciation === "wrong";
  if (filter === "recorded") return !!w.recorded;
  return true;
}

function render() {
  const list = words.filter(matches);
  $("list").replaceChildren(...list.map((w) => renderRow(w)));
  $("count").textContent = text("reviewCount", { n: list.length });
}

async function init() {
  cfg = await (await fetch("config.json")).json();
  words = await (await fetch(cfg.words, { cache: "no-store" })).json();
  applyTexts();
  filter = cfg.review.defaultFilter;
  $("filter").replaceChildren(...cfg.review.filters.map((f) => new Option(text("reviewFilter_" + f), f, false, f === filter)));
  $("filter").addEventListener("change", (e) => { filter = e.target.value; render(); });
  $("search").addEventListener("input", render);
  $("connect").addEventListener("click", connect);
  render();
}
init();
