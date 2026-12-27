// Offline support. On install it saves the app, every word's photo and every voice recording,
// so the app opens and plays with no internet. The camera models are big, so they are saved
// the first time they are used. What to save comes from config.json → offline.
const CONFIG = "config.json";

async function readConfig() {
  const res = await fetch(CONFIG, { cache: "no-store" });
  return res.json();
}

function cacheName(cfg) { return "amharic-lens-v" + cfg.offline.version; }

async function fileList(cfg) {
  const o = cfg.offline;
  const words = await (await fetch(cfg.words || "words.json", { cache: "no-store" })).json();
  const files = new Set([...o.shell, ...o.uiFiles.map((f) => o.uiDir + f)]);
  for (const w of words) {
    if (w.image) files.add(w.image);
    if (!w.audio) continue;
    for (const v of cfg.voices) files.add(`${v.dir}${w.audio}.${v.ext}`);
    if (w.recorded) files.add(`${cfg.recorded.dir}${w.audio}.${w.recorded}`);
  }
  // Letter sounds for the ፊደል tab.
  if (cfg.scenes) {
    try {
      const sc = await (await fetch(cfg.scenes.data, { cache: "no-store" })).json();
      for (const s of sc.scenes) if (s.image) files.add(s.image);
    } catch {}
  }
  if (cfg.fidel) {
    const chart = await (await fetch(cfg.fidel.data, { cache: "no-store" })).json();
    for (const row of chart.rows) for (const l of row.letters) for (const v of cfg.voices) files.add(`${v.dir}${cfg.fidel.audioDir}${l.audio}.${v.ext}`);
  }
  return [...files];
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cfg = await readConfig();
    if (!cfg.offline?.enabled) return;
    const cache = await caches.open(cacheName(cfg));
    const files = await fileList(cfg);
    // One missing file should not stop the rest from being saved.
    const results = await Promise.allSettled(files.map(async (f) => {
      const res = await fetch(f, { cache: "no-cache" });
      if (res.ok) await cache.put(f, res);
    }));
    const saved = results.filter((r) => r.status === "fulfilled").length;
    const clients = await self.clients.matchAll({ includeUncontrolled: true });
    clients.forEach((c) => c.postMessage({ type: "offline-ready", saved, total: files.length }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cfg = await readConfig().catch(() => null);
    if (cfg) {
      const keep = cacheName(cfg);
      for (const k of await caches.keys()) if (k.startsWith("amharic-lens-") && k !== keep) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

let rules = null;
async function getRules() {
  if (rules) return rules;
  const cache = (await caches.keys()).find((k) => k.startsWith("amharic-lens-"));
  let cfg = null;
  if (cache) { const hit = await (await caches.open(cache)).match(CONFIG); if (hit) cfg = await hit.json(); }
  if (!cfg) cfg = await readConfig();
  rules = {
    name: cacheName(cfg),
    networkFirst: cfg.offline.networkFirst.map((r) => new RegExp(r)),
    crossOrigin: cfg.offline.crossOrigin,
  };
  return rules;
}

// Code and settings: try the network first so updates show up, and fall back to the saved copy.
// Photos, audio, models and libraries: use the saved copy, and save anything new on first use.
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  event.respondWith((async () => {
    const r = await getRules();
    const same = url.origin === self.location.origin;
    if (!same && !r.crossOrigin.includes(url.origin)) return fetch(req);
    const cache = await caches.open(r.name);
    const key = same ? url.pathname.replace(new RegExp("^" + new URL(self.registration.scope).pathname), "") || "./" : req;
    const fresh = same && r.networkFirst.some((re) => re.test(url.pathname));
    if (fresh || !same) {
      try {
        // "no-cache" asks the server whether the file changed, so an update is never mixed with old files.
        const res = await (same ? fetch(req, { cache: "no-cache" }) : fetch(req));
        if (res.ok || res.type === "opaque") cache.put(key, res.clone());
        return res;
      } catch {
        const hit = await cache.match(key, { ignoreSearch: true });
        if (hit) return hit;
        throw new Error("offline");
      }
    }
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && !req.headers.has("range")) cache.put(key, res.clone());
    return res;
  })());
});
