# Amharic Lens

Point a camera at everyday objects and hear their names in Amharic. Runs entirely in the browser; there is no server, and camera pictures never leave the device.

- Landing: a lens moves over a real photo and names what it finds; move it yourself, tap to hear the word, or start your own camera
- The jebena in the corner has a lens for an eye. It follows the pointer, shows the letter being spoken, teaches a word when tapped, and dresses up for holidays (Genna, Timkat, Fasika, Enkutatash, Meskel, Eid and others; add `?season=genna` to the address to preview one)
- Explore: hold an object inside the tibeb scan frame; it gets an Amharic label, is spoken aloud and appears on a flashcard with a photo
- Find it: a button in Explore (camera or an open picture) that turns it round: the app says a word, the child finds the object
- Play: a hub with a rank card, a challenges board and three games, each a ladder of levels
  (1-3 stars per level, the next opens after a pass, the last one is a boss level). Levels,
  challenges and ranks are all in config.json (`play.levels`, `memory.levels`, `letters.levels`,
  `challenges`, `progress.ranks`)
  - Bubble Pop (listening): more choices, faster bubbles, Amharic-only and mixed bubbles, lives
  - Memory Match (reading): more pairs, timed levels, quick-peek levels
  - Letter Builder (spelling): longer words, more decoy letters, listen-only levels, lives
- My words: a sticker book with one album per category, locked stickers for words still to find, and a badge per finished album
- Naming is strict: a word is only shown and spoken when the model is confident (`confidentScore`) and has seen the same object for `speech.stableFrames` frames; anything else gets a "?" box
- People: man / woman / boy / girl / baby exist as subtypes of person but are off by default (`detector.world.subtypes.enabled`), because appearance-based guesses were confidently wrong in testing

## Pictures

Every word has a freely licensed photo from Wikimedia Commons (`image` in words.json,
credits in `web/img/words/credits.json`, shown on credits.html). The camera never saves
pictures. To change one: find a Commons file, put it in the word's `imageFile`, then

    .venv/bin/python scripts/fetch_images.py --words <id> --force

`scripts/image_candidates.py` searches Commons and saves thumbnails to choose from.
There are no emojis anywhere; icons are SVG files in `web/img/ui/` named in `config.json` "icons".

## Fixing pronunciation

Open http://localhost:8765/review.html in Chrome, click "Connect project folder" and choose the `web` folder. For each word: play both voices, mark it right or wrong, then either record it yourself (saved to `audio/recorded/`, used instead of the computer voices everywhere) or type a respelling in `say` and rebuild the audio with `scripts/make_audio.py --words <ids>`.
- Vocabulary: 170 words (the 80 COCO objects plus everyday and Ethiopian ones), all checked by a native speaker

- Object detection: YOLO-World v2 (small) through ONNX Runtime Web, with its words from `words.json`, downloaded the first time the camera or a photo is used; COCO-SSD with TensorFlow.js is kept as a fallback (`detector.engine` in config)
- New words for YOLO-World: add them to `words.json` with `"models": ["world"]` (and an optional English `prompt`), then rebuild the model on Kaggle:

      KAGGLE=path/to/kaggle .venv/bin/python scripts/kaggle_world.py push
      KAGGLE=path/to/kaggle .venv/bin/python scripts/kaggle_world.py status
      KAGGLE=path/to/kaggle .venv/bin/python scripts/kaggle_world.py fetch

  (`scripts/export_world.py` does the same locally, but needs about 400 MB of downloads.)
- Amharic speech: clips pre-generated per voice (Microsoft neural voices Mekdes and Ameha via edge-tts; MMS-TTS also supported)
- Detection runs on the GPU (WebGL, then WebGPU, then CPU; order set in config). The stats chip on the camera shows which one is in use.

## Run

    cd web && python3 -m http.server 8765

Open http://localhost:8765. Phones need HTTPS for the camera, so test on a phone from a deployed copy.

## Change things without touching code

- `web/words.json`: one entry per object (`id` is the COCO class name, `am`, `tr` transliteration, `en`, `audio` file stem, `image`, `tags`). Words tagged `home` are the ones Find it asks for.
- `web/config.json` also holds the landing photos and word band (`landing`), the drifting letters (`sky`), the jebena (`buddy`) and the holidays (`seasons`). Their code is in `landing.js`, `sky.js`, `buddy.js` and `calendar.js`, and their colours in `lively.css`.
- `web/config.json`: model paths, GPU backend order, detection thresholds, camera, voices, speech timing, game settings and all on-screen messages. Add a voice by adding an entry to `voices`. `zone` sets the scan frame size, `cards` the flashcard photos, `play` the game.

After adding or editing words, regenerate audio:

    python3 -m venv --system-site-packages .venv && .venv/bin/pip install edge-tts uroman soundfile
    .venv/bin/python scripts/make_audio.py          # only new words
    .venv/bin/python scripts/make_audio.py --voice ameha  # one voice
    .venv/bin/python scripts/make_audio.py --force  # redo all

## Daily practice

The Play tab opens with **Today's practice**. Words the child has already found come back on a
spaced schedule (`practice.intervalsDays` in `config.json`): a right answer moves the word up a box
and it returns later; a miss sends it back to the first box, so it returns tomorrow, and it is asked
once more at the end of the session. Finishing a practice once a day gives `practice.reward` stars,
builds a streak, and counts towards the `practiceDays` challenges. The code is in `web/practice.js`.

## Offline and install

`web/sw.js` saves the app, every word photo and every voice recording on the first visit, so the
app opens and plays with no internet. The camera models are big, so they are saved the first time
the camera is used. On phones (and desktop Chrome) an **Install the app** button appears at the
bottom of the page. What to save is listed in `config.json` → `offline`.

Code and settings files are always fetched fresh when there is internet. Photos and audio are
served from the saved copy, so **after replacing a photo or a recording, raise
`offline.version` by one** to make every device download the new files.

## ፊደል tab (the alphabet)

All 34 letter families × 7 vowel sounds (238 letters). Tap a letter to hear it and see the words in
the app that start with it; tap the speaker at the start of a row to hear the whole family in order.
The chart and the romanised sounds are in `web/fidel.json`, which `scripts/make_fidel.py` writes; the
same script makes one recording per letter for each voice (`audio/<voice>/fidel/`):

    .venv/bin/python scripts/make_fidel.py

The letter sounds are computer voices like the word sounds, so listen to them once. Hearing a whole
family counts towards the `fidelRows` challenges.

## For parents

`web/parents.html` (linked at the bottom of the app) shows what the child has done on this device:
words found, stars, rank, days played, practice streak, a four-week calendar, which words are strong
or need practice, game levels and topics. It only reads the progress saved in the browser; nothing is
sent anywhere.

## Confetti

Passing a level, finishing practice, claiming a challenge, a new rank or a whole letter family sets
off confetti in the Ethiopian colours. Amounts and physics are in `config.json` → `confetti`; it is
skipped when the device asks for reduced motion.

## Picture worlds (no camera needed)
Real photos of places (coffee ceremony, kitchen, living room, street, farm, market, bedroom, classroom)
on the Explore tab. Children tap glowing spots to hear each thing's name (Explore) or
hear a word and find it in the picture (Find it). A glass magnifier follows the finger.

- Pictures and their objects are in `web/scenes.json`; settings and text in `config.json` → `scenes` / `text`.
- Add a picture: add `{ "id", "am", "en", "file": "File:....jpg" }` to scenes.json, then run
  `.venv/bin/python scripts/fetch_scenes.py` and `node scripts/detect_scenes.mjs http://localhost:8765/`.
- Check every box by eye before shipping. Wrong guesses go in the scene's `"skip"` list, near misses
  in `"rename"` (for example `{"bus": "train"}`), and objects you place by hand get `"keep": true`.
- Pictures with fewer than `scenes.minObjects` objects are not shown. Raise `offline.version` after changes.

Letters ሢ and ኆ: the voice service returns no audio for them, so their files are copies of ሺ (123a) and
ሆ (1206), which sound the same.

## Licence and credits

The code is released under the [GNU AGPL v3](LICENSE), which the YOLO-World model exported with Ultralytics
(`web/model/world/`) requires. Photos come from Wikimedia Commons and keep their own licences, listed in
`web/credits.html`. Other libraries in `web/vendor/` keep theirs.
