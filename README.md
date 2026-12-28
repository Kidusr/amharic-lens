<img src="web/img/ui/app-icon.svg" alt="" width="80">

# Amharic Lens

A web app that teaches Amharic vocabulary through the camera. It detects everyday objects, shows their Amharic names and says them aloud. Detection runs in the browser, so camera images stay on the device.

![Amharic Lens landing page](docs/home.webp)

## Features

- Real-time object detection with spoken Amharic labels for 170 words
- Eleven annotated photos to explore without a camera
- Listening, reading and spelling games with 29 levels
- The Amharic alphabet: 238 letters with audio
- Daily practice with spaced repetition, and a progress page for parents
- Installable, and works offline after the first visit

![Games and alphabet](docs/play-and-letters.webp)

## Getting started

Requires Git and Python 3.

```bash
git clone https://github.com/Kidusr/amharic-lens.git
cd amharic-lens/web
python3 -m http.server 8765
```

Open http://localhost:8765. The detection model (about 50 MB) is downloaded the first time the camera or a photo is used. On phones, camera access requires HTTPS.

## Built with

- YOLO-World v2 (small), exported to ONNX and run with ONNX Runtime Web on WebGPU, with a WebAssembly fallback
- HTML, CSS and JavaScript, without a framework or build step
- Speech generated with [edge-tts](https://github.com/rany2/edge-tts), an unofficial client for Microsoft's voices, plus 23 recordings by a native speaker

Vocabulary, interface text and settings are stored in JSON files. See [docs/developing.md](docs/developing.md) for how to change them.

## Licence

[GNU AGPL v3](LICENSE).

Photos are from Wikimedia Commons under their own licences, listed in the app under Photo credits. The photo in the first screenshot is by Hans van der Splinter (CC BY-SA 2.5). ONNX Runtime Web is licensed under MIT; TensorFlow.js and COCO-SSD under Apache 2.0.
