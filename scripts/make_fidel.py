"""Build the fidel (Ethiopic alphabet) chart data and one audio clip per letter.

Usage:
    .venv/bin/python scripts/make_fidel.py            # data file + missing audio
    .venv/bin/python scripts/make_fidel.py --data     # only rewrite web/fidel.json
    .venv/bin/python scripts/make_fidel.py --force    # redo all audio

The chart has one row per consonant family and one column per vowel order
(the seven forms every family has). Rows, their romanised sounds and the
Unicode start of each family are listed below; everything the app shows is
read from the generated web/fidel.json and the text in web/config.json.
Audio goes to web/<voice.dir><fidel.audioDir><codepoint>.<voice.ext>.
"""

import argparse
import asyncio
import json
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"

# consonant family: Unicode start, romanised consonant ("" for the vowel-carrier rows)
FAMILIES = [
    (0x1200, "h"), (0x1208, "l"), (0x1210, "h"), (0x1218, "m"), (0x1220, "s"), (0x1228, "r"),
    (0x1230, "s"), (0x1238, "sh"), (0x1240, "q"), (0x1260, "b"), (0x1268, "v"), (0x1270, "t"),
    (0x1278, "ch"), (0x1280, "h"), (0x1290, "n"), (0x1298, "ny"), (0x12A0, ""), (0x12A8, "k"),
    (0x12B8, "h"), (0x12C8, "w"), (0x12D0, ""), (0x12D8, "z"), (0x12E0, "zh"), (0x12E8, "y"),
    (0x12F0, "d"), (0x1300, "j"), (0x1308, "g"), (0x1320, "t'"), (0x1328, "ch'"), (0x1330, "p'"),
    (0x1338, "ts'"), (0x1340, "ts'"), (0x1348, "f"), (0x1350, "p"),
]
# the seven vowel orders; the sixth is the consonant alone (or "i" on the vowel-carrier rows)
VOWELS = ["e", "u", "i", "a", "é", "", "o"]


def build_data(cfg):
    rows = []
    for start, cons in FAMILIES:
        letters = []
        for order, vowel in enumerate(VOWELS):
            code = start + order
            sound = cons + (vowel or ("" if cons else "i"))
            letters.append({"ch": chr(code), "tr": sound, "audio": f"{code:04x}"})
        rows.append({"id": f"{start:04x}", "letters": letters})
    data = {"orders": len(VOWELS), "rows": rows}
    out = WEB / cfg["fidel"]["data"]
    out.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {out.relative_to(WEB.parent)}: {len(rows)} rows x {len(VOWELS)}")
    return data


async def edge_jobs(voice, jobs):
    import edge_tts
    for text, path in jobs:
        tmp = path.with_suffix(path.suffix + ".part")
        for attempt in range(1, 6):
            try:
                await edge_tts.Communicate(text, voice["engineVoice"], rate=voice.get("engineRate", "+0%")).save(str(tmp))
                tmp.replace(path)
                print(f"{voice['id']:<8} {text} -> {path.name}", flush=True)
                break
            except Exception as err:  # slow links drop often; try again
                if attempt == 5:
                    tmp.unlink(missing_ok=True)
                    print(f"{voice['id']:<8} {text} FAILED: {err.__class__.__name__}", flush=True)
                else:
                    await asyncio.sleep(2 * attempt)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", action="store_true", help="only write the data file")
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()
    cfg = json.loads((WEB / "config.json").read_text(encoding="utf-8"))
    data = build_data(cfg)
    if args.data:
        return
    for voice in cfg["voices"]:
        if voice["engine"] != "edge":
            continue
        out = WEB / voice["dir"] / cfg["fidel"]["audioDir"]
        out.mkdir(parents=True, exist_ok=True)
        jobs = [(l["ch"], out / f"{l['audio']}.{voice['ext']}") for r in data["rows"] for l in r["letters"]]
        jobs = [(t, p) for t, p in jobs if args.force or not p.exists()]
        asyncio.run(edge_jobs(voice, jobs))


if __name__ == "__main__":
    main()
