"""Run the YOLO-World export on Kaggle (fast internet) and fetch the result.

Usage:
    .venv/bin/python scripts/kaggle_world.py push      # build and start the Kaggle job
    .venv/bin/python scripts/kaggle_world.py status
    .venv/bin/python scripts/kaggle_world.py fetch     # download model + classes into the web app

Needs the Kaggle CLI (KAGGLE env var or `kaggle` on PATH) and a Kaggle login.
The job's code is generated from web/config.json and the word list each time, so
adding words and pushing again is all it takes.
"""

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
JOB = ROOT / "kaggle" / "world-export"
KAGGLE = os.environ.get("KAGGLE", "kaggle")

KERNEL = '''
import json, shutil, subprocess, sys
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "ultralytics", "onnx", "onnxslim"], check=True)
from ultralytics import YOLO

SETTINGS = json.loads(r"""{settings}""")
model = YOLO(SETTINGS["weights"])
model.set_classes(SETTINGS["prompts"])
path = model.export(format="onnx", imgsz=SETTINGS["imgsz"], opset=SETTINGS["opset"], simplify=True, dynamic=False)
shutil.copy(path, "/kaggle/working/" + SETTINGS["file"])
json.dump(SETTINGS["ids"], open("/kaggle/working/classes.json", "w"))
print("done", path)
'''


def load():
    config = json.loads((WEB / "config.json").read_text(encoding="utf-8"))
    words = json.loads((WEB / config["words"]).read_text(encoding="utf-8"))
    words = [w for w in words if "world" in w.get("models", [])]
    return config["detector"]["world"], words


def user():
    out = subprocess.run([KAGGLE, "config", "view"], capture_output=True, text=True).stdout
    for line in out.splitlines():
        if line.strip().startswith("- username:"):
            return line.split(":", 1)[1].strip()
    raise SystemExit("could not read the Kaggle username (kaggle config view)")


def push():
    world, words = load()
    settings = {
        "weights": world["weights"], "imgsz": world["imgsz"], "opset": world["opset"], "file": world["file"],
        "prompts": [w.get("prompt", w["en"]) for w in words], "ids": [w["id"] for w in words],
    }
    JOB.mkdir(parents=True, exist_ok=True)
    (JOB / "export.py").write_text(KERNEL.replace("{settings}", json.dumps(settings, ensure_ascii=False)), encoding="utf-8")
    meta = {
        "id": f"{user()}/{world['kaggleKernel']}", "title": world["kaggleKernel"], "code_file": "export.py",
        "language": "python", "kernel_type": "script", "is_private": True,
        "enable_gpu": False, "enable_internet": True,
        "dataset_sources": [], "competition_sources": [], "kernel_sources": [],
    }
    (JOB / "kernel-metadata.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"{len(words)} classes")
    subprocess.run([KAGGLE, "kernels", "push", "-p", str(JOB)], check=True)


def status():
    world, _ = load()
    subprocess.run([KAGGLE, "kernels", "status", f"{user()}/{world['kaggleKernel']}"], check=True)


def fetch():
    world, words = load()
    tmp = JOB / "output"
    shutil.rmtree(tmp, ignore_errors=True)
    # Only the two files the app needs; the job folder also holds large weights.
    pattern = "^(" + "|".join(re.escape(n) for n in (world["file"], "classes.json")) + ")$"
    subprocess.run([KAGGLE, "kernels", "output", f"{user()}/{world['kaggleKernel']}", "-p", str(tmp),
                    "--file-pattern", pattern], check=True)
    out = WEB / world["dir"]
    out.mkdir(parents=True, exist_ok=True)
    shutil.copy(tmp / world["file"], out / world["file"])
    shutil.copy(tmp / "classes.json", out / "classes.json")
    ids = json.loads((out / "classes.json").read_text())
    if ids != [w["id"] for w in words]:
        print("warning: the word list changed since this model was built; push again")
    print(f"installed {out / world['file']} ({(out / world['file']).stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    {"push": push, "status": status, "fetch": fetch}[sys.argv[1] if len(sys.argv) > 1 else "push"]()
