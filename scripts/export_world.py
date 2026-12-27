"""Export YOLO-World with this project's vocabulary to ONNX for the browser.

Usage: .venv/bin/python scripts/export_world.py

Reads web/config.json (detector.world) and the word list. Every word whose "models"
includes "world" becomes a class; its "prompt" (or English name) is the text the
model searches for. Writes the model and a classes.json (word ids in class order)
to detector.world.dir. Re-run after adding words.
"""

import json
import shutil
from pathlib import Path

from ultralytics import YOLO

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
CACHE = ROOT / "weights"


def main() -> None:
    config = json.loads((WEB / "config.json").read_text(encoding="utf-8"))
    world = config["detector"]["world"]
    words = json.loads((WEB / config["words"]).read_text(encoding="utf-8"))
    words = [w for w in words if "world" in w.get("models", [])]
    prompts = [w.get("prompt", w["en"]) for w in words]
    print(f"{len(prompts)} classes")

    CACHE.mkdir(exist_ok=True)
    model = YOLO(str(CACHE / world["weights"]))
    model.set_classes(prompts)
    onnx_path = Path(model.export(format="onnx", imgsz=world["imgsz"], opset=world["opset"],
                                  simplify=True, dynamic=False))

    out = WEB / world["dir"]
    out.mkdir(parents=True, exist_ok=True)
    shutil.move(str(onnx_path), out / world["file"])
    (out / "classes.json").write_text(json.dumps([w["id"] for w in words], ensure_ascii=False, indent=0),
                                      encoding="utf-8")
    print(f"wrote {out / world['file']} ({(out / world['file']).stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
