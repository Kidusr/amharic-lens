"""Generate one audio clip per word for every voice listed in web/config.json.

Usage:
    .venv/bin/python scripts/make_audio.py                 # all voices, only missing files
    .venv/bin/python scripts/make_audio.py --voice ameha   # one voice
    .venv/bin/python scripts/make_audio.py --force         # redo everything
    .venv/bin/python scripts/make_audio.py --words cup,key --force   # redo some words

A word's optional "say" field is what the voice reads instead of "am": a respelling
that steers the pronunciation (for example to mark a doubled consonant). Words with
a human recording ("recorded" field) still get computer audio as a fallback, but the
app plays the recording.

Each voice entry names an engine:
    edge  Microsoft neural voices through edge-tts (engineVoice, engineRate)
    mms   Meta MMS-TTS, facebook/mms-tts-amh (engineRate is a number, below 1 is slower)
Files go to web/<voice.dir>/<word.audio>.<voice.ext>.
"""

import argparse
import asyncio
import json
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
RETRIES = 5


async def edge_voice(voice, jobs):
    import edge_tts

    for text, path in jobs:
        tmp = path.with_suffix(path.suffix + ".part")
        for attempt in range(1, RETRIES + 1):
            try:
                tts = edge_tts.Communicate(text, voice["engineVoice"], rate=voice.get("engineRate", "+0%"))
                await tts.save(str(tmp))
                tmp.replace(path)   # only complete files get the real name
                break
            except Exception as err:  # network errors are common on slow links
                if attempt == RETRIES:
                    tmp.unlink(missing_ok=True)
                    print(f"{voice['id']:<8} {text:<16} FAILED: {err.__class__.__name__}")
                else:
                    await asyncio.sleep(2 * attempt)
        else:
            continue
        print(f"{voice['id']:<8} {text:<16} -> {path.name}")


def mms_voice(voice, jobs):
    import numpy as np
    import soundfile as sf
    import torch
    from transformers import VitsModel, VitsTokenizer

    name = voice.get("engineVoice", "facebook/mms-tts-amh")
    tokenizer = VitsTokenizer.from_pretrained(name)
    model = VitsModel.from_pretrained(name).eval()
    model.speaking_rate = float(voice.get("engineRate", 1.0))
    torch.manual_seed(0)
    for text, path in jobs:
        with torch.no_grad():
            wave = model(**tokenizer(text, return_tensors="pt")).waveform[0].numpy()
        # Short silence on both ends so phones do not clip the first sound.
        pad = np.zeros(int(0.12 * model.config.sampling_rate), dtype=wave.dtype)
        wave = np.concatenate([pad, wave, pad])
        wave = wave / max(1e-6, float(np.abs(wave).max())) * 0.9
        sf.write(path, wave, model.config.sampling_rate, subtype="PCM_16")
        print(f"{voice['id']:<8} {text:<16} -> {path.name}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--voice", help="only this voice id")
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--words", help="comma-separated word ids to (re)generate")
    args = parser.parse_args()
    only = set(args.words.split(",")) if args.words else None

    config = json.loads((WEB / "config.json").read_text(encoding="utf-8"))
    words = json.loads((WEB / config["words"]).read_text(encoding="utf-8"))
    # Recorded words still get computer audio: it is the fallback and lets the review page compare.
    words = [w for w in words if only is None or w["id"] in only]

    for voice in config["voices"]:
        if args.voice and voice["id"] != args.voice:
            continue
        out = WEB / voice["dir"]
        out.mkdir(parents=True, exist_ok=True)
        jobs = [(w.get("say", w["am"]), out / f"{w['audio']}.{voice['ext']}") for w in words]
        jobs = [(t, p) for t, p in jobs if args.force or not p.exists()]
        if not jobs:
            continue
        engine = voice["engine"]
        if engine == "edge":
            asyncio.run(edge_voice(voice, jobs))
        elif engine == "mms":
            mms_voice(voice, jobs)
        else:
            raise SystemExit(f"unknown engine {engine!r} for voice {voice['id']}")


if __name__ == "__main__":
    main()
