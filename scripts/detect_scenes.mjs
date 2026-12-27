// Finds the objects in every Picture world photo with the app's own detector, ahead of time,
// so children can explore the pictures with no camera and no big model download.
//
//   node scripts/detect_scenes.mjs http://localhost:8765/        (the app must be running there)
//
// Opens the app in headless Chrome, runs the same detector the camera uses on each photo in
// web/scenes.json, keeps confident hits that are words in words.json, and writes their boxes
// (0-1 of the photo's width/height) back into scenes.json. Objects marked "keep": true by hand
// are never replaced, words listed in a scene's "skip" are left out (wrong guesses checked by eye),
// and "rename" turns a near miss into the right word (for example {"bus": "train"}).
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..", "web");
const base = process.argv[2] || "http://localhost:8765/";
const port = 9400 + Math.floor(Math.random() * 400);
const cfg = JSON.parse(readFileSync(join(WEB, "config.json"), "utf8"));
const path = join(WEB, cfg.scenes.data);
const data = JSON.parse(readFileSync(path, "utf8"));
const chrome = spawn(process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "scenes-"))}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
for (let i = 0; i < 60 && !ws; i++) { try { const l = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const p = l.find((t) => t.type === "page"); if (p) ws = new WebSocket(p.webSocketDebuggerUrl); } catch {} await sleep(250); }
if (ws.readyState !== 1) await new Promise((r) => (ws.onopen = r));
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => { const r = await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; };
await send("Page.navigate", { url: base });
for (let i = 0; i < 80 && !(await ev("typeof state!=='undefined' && !!state.tab").catch(() => false)); i++) await sleep(250);
console.log("loading the detector…");
await ev("loadModel()");
const sc = cfg.scenes;
for (const s of data.scenes) {
  if (!s.image) { console.log(s.id, "has no photo yet"); continue; }
  // The detector sees a shrunk copy of the photo, so small things are missed. Look at the whole
  // photo and at overlapping zoomed-in tiles of it (config scenes.tiles x scenes.tiles), then
  // map every box back onto the whole photo.
  const found = await ev(`(async () => {
    const img = await createImageBitmap(await (await fetch(${JSON.stringify(s.image)})).blob());
    const W = img.width, H = img.height, n = ${sc.tiles}, ov = ${sc.tileOverlap};
    const crops = [[0, 0, W, H]];
    const tw = W / (n - (n - 1) * ov), th = H / (n - (n - 1) * ov);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) crops.push([i * tw * (1 - ov), j * th * (1 - ov), tw, th]);
    const out = [];
    for (const [cx, cy, cw, ch] of crops) {
      const c = document.createElement("canvas"); c.width = Math.round(cw); c.height = Math.round(ch);
      c.getContext("2d").drawImage(img, cx, cy, cw, ch, 0, 0, c.width, c.height);
      const preds = await state.model.detect(c, ${sc.detectMax});
      for (const p of preds) {
        if (p.score < ${sc.minScore} || !state.words.has(p.class)) continue;
        const [x, y, w, h] = p.bbox;
        out.push({ word: p.class, score: +p.score.toFixed(3), box: [(cx + x) / W, (cy + y) / H, w / W, h / H].map((v) => +v.toFixed(4)) });
      }
    }
    return out;
  })()`);
  // One hotspot per word per picture (the most confident), and nothing tiny.
  const skip = new Set(s.skip || []);
  const kept = (s.objects || []).filter((o) => o.keep);
  const have = new Set(kept.map((o) => o.word));
  const best = new Map();
  const rename = s.rename || {};
  for (const f of found) {
    if (skip.has(f.word)) continue;
    if (rename[f.word]) f.word = rename[f.word];
    if (have.has(f.word) || f.box[2] * f.box[3] < sc.minArea) continue;
    if (!best.has(f.word) || best.get(f.word).score < f.score) best.set(f.word, f);
  }
  s.objects = [...kept, ...best.values()];
  console.log(`${s.id.padEnd(12)} ${s.objects.length} objects: ${s.objects.map((o) => `${o.word} ${o.score ?? "kept"}`).join(", ")}`);
}
writeFileSync(path, JSON.stringify(data, null, 1) + "\n");
ws.close(); chrome.kill();
