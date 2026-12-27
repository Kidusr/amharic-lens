"use strict";

// Object detectors with one shared interface:
//   const d = await Detectors.create(cfg.detector, words, onProgress)   // onProgress(0..1), optional
//   d.backend                      -> "webgl" | "webgpu" | "wasm" | "cpu"
//   d.confident                    -> score from which a detection may be named
//   await d.detect(input, max)     -> [{ class: wordId, score, bbox: [x, y, w, h] }]
// `input` is a video, canvas or ImageBitmap; boxes are in its pixel coordinates.

const Detectors = (() => {
  // ---------- COCO-SSD (TensorFlow.js, 80 fixed classes) ----------
  async function coco(cfg) {
    let backend = null;
    for (const name of cfg.backends) {
      try { if (await tf.setBackend(name)) { await tf.ready(); backend = name; break; } } catch { /* try next */ }
    }
    if (!backend) throw new Error("no TensorFlow.js backend available");
    const model = await cocoSsd.load({ base: cfg.base, modelUrl: cfg.modelUrl });
    return {
      backend,
      vocabulary: "coco",
      confident: cfg.confidentScore,
      detect: (input, max) => model.detect(input, max, cfg.minScore),
    };
  }

  // Read a big file while reporting how much has arrived. Without a usable size
  // (missing, or the server compresses the file) it just reads it.
  async function readAll(res, onProgress) {
    const total = Number(res.headers.get("content-length"));
    if (!onProgress || !res.body || !total || res.headers.get("content-encoding")) return res.arrayBuffer();
    const parts = [], reader = res.body.getReader();
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      onProgress(Math.min(1, got / total));
    }
    return new Blob(parts).arrayBuffer();
  }

  // ---------- YOLO-World (ONNX Runtime Web, vocabulary from words.json) ----------
  async function world(cfg, words, onProgress) {
    const w = cfg.world;
    // Must be a full URL: the runtime loads its engine with a dynamic import.
    ort.env.wasm.wasmPaths = new URL(w.wasmDir, location.href).href;
    const [classes, modelBytes] = await Promise.all([
      fetch(w.dir + "classes.json").then((r) => r.json()),
      fetch(w.dir + w.file).then((r) => { if (!r.ok) throw new Error("model not found"); return readAll(r, onProgress); }),
    ]);

    let session = null, backend = null;
    for (const ep of w.providers) {
      try {
        if (ep === "webgpu" && !navigator.gpu) continue;
        session = await ort.InferenceSession.create(modelBytes, { executionProviders: [ep], graphOptimizationLevel: "all" });
        backend = ep;
        break;
      } catch (err) { console.warn(`ONNX provider ${ep} failed:`, err.message); }
    }
    if (!session) throw new Error("no ONNX Runtime provider available");

    const S = w.imgsz;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = S;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const input = new Float32Array(3 * S * S);
    const inName = session.inputNames[0], outName = session.outputNames[0];

    // Subtypes (e.g. man, woman, boy, girl, baby under person): class index -> group.
    const groupOf = new Map();
    {
      const index = new Map(classes.map((id, i) => [id, i]));
      for (const word of words) {
        if (!word.subtypeOf || !index.has(word.subtypeOf) || !index.has(word.id)) continue;
        const parent = index.get(word.subtypeOf);
        const g = groupOf.get(parent) || { parent, subs: [] };
        g.subs.push(index.get(word.id));
        groupOf.set(parent, g);
        groupOf.set(index.get(word.id), g);
      }
    }
    // Name the specific subtype only when it clearly beats the others; otherwise the parent.
    function refine(cls, a, n, data) {
      const g = groupOf.get(cls);
      if (!g) return cls;
      if (!w.subtypes?.enabled) return g.parent;   // switched off: always the general word
      let best = -1, s1 = 0, s2 = 0;
      for (const c of g.subs) {
        const v = data[(4 + c) * n + a];
        if (v > s1) { s2 = s1; s1 = v; best = c; } else if (v > s2) s2 = v;
      }
      return s1 >= w.subtypes.minScore && s1 - s2 >= w.subtypes.margin ? best : g.parent;
    }

    async function detect(src, max) {
      const sw = src.videoWidth || src.width, sh = src.videoHeight || src.height;
      // Letterbox: keep the aspect ratio, pad with grey like the training images.
      const r = Math.min(S / sw, S / sh);
      const nw = Math.round(sw * r), nh = Math.round(sh * r);
      const px = Math.floor((S - nw) / 2), py = Math.floor((S - nh) / 2);
      ctx.fillStyle = "rgb(114,114,114)";
      ctx.fillRect(0, 0, S, S);
      ctx.drawImage(src, 0, 0, sw, sh, px, py, nw, nh);
      const rgba = ctx.getImageData(0, 0, S, S).data;
      const plane = S * S;
      for (let i = 0, j = 0; i < plane; i++, j += 4) {
        input[i] = rgba[j] / 255;
        input[i + plane] = rgba[j + 1] / 255;
        input[i + 2 * plane] = rgba[j + 2] / 255;
      }
      const out = (await session.run({ [inName]: new ort.Tensor("float32", input, [1, 3, S, S]) }))[outName];
      const data = out.getData ? await out.getData() : out.data;
      const [, rows, n] = out.dims;            // rows = 4 box values + one score per class
      const nc = rows - 4;

      const found = [];
      for (let a = 0; a < n; a++) {
        let best = 0, cls = -1;
        for (let c = 0; c < nc; c++) {
          const s = data[(4 + c) * n + a];
          if (s > best) { best = s; cls = c; }
        }
        if (best < w.minScore) continue;
        const cx = data[a], cy = data[n + a], bw = data[2 * n + a], bh = data[3 * n + a];
        const x = (cx - bw / 2 - px) / r, y = (cy - bh / 2 - py) / r;
        found.push({ class: classes[refine(cls, a, n, data)], score: best, bbox: [Math.max(0, x), Math.max(0, y), bw / r, bh / r] });
      }
      out.dispose?.();
      return nms(found, w.iou).slice(0, max);
    }

    return { backend, vocabulary: "world", confident: w.confidentScore, detect };
  }

  function iou(a, b) {
    const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
    const x2 = Math.min(a[0] + a[2], b[0] + b[2]), y2 = Math.min(a[1] + a[3], b[1] + b[3]);
    const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    return inter / (a[2] * a[3] + b[2] * b[3] - inter || 1);
  }

  // Class-agnostic non-maximum suppression: one label per object.
  function nms(list, threshold) {
    list.sort((a, b) => b.score - a.score);
    const keep = [];
    for (const d of list) if (keep.every((k) => iou(k.bbox, d.bbox) < threshold)) keep.push(d);
    return keep;
  }

  // Each engine's runtime is large, so it is fetched only when that engine is used
  // (config.json → detector.scripts), in order, and only once.
  const loaded = new Map();
  function loadScript(src) {
    if (!loaded.has(src)) {
      loaded.set(src, new Promise((resolve, reject) => {
        const el = document.createElement("script");
        el.src = src;
        el.onload = resolve;
        el.onerror = () => { loaded.delete(src); reject(new Error(`could not load ${src}`)); };
        document.head.append(el);
      }));
    }
    return loaded.get(src);
  }

  const engines = { coco, world };
  return {
    async create(cfg, words = [], onProgress) {
      const make = engines[cfg.engine];
      if (!make) throw new Error(`unknown detector engine ${cfg.engine}`);
      for (const src of cfg.scripts?.[cfg.engine] || []) await loadScript(src);
      return make(cfg, words, onProgress);
    },
  };
})();
