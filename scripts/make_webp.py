"""Convert the word and scene photos to WebP and point the data files at the new files.

Settings come from config.json "webp":
  quality, method   WebP encoder settings (method 6 = slowest, smallest)
  folders           photo folders inside web/ to convert
  data              JSON files whose "image" fields are rewritten (words.json, scenes.json)
  originalsDir      where the original JPG/PNG files are moved, relative to web/ (kept, not deleted)

Safe to run again: photos that are already WebP are skipped. After fetch_images.py or
fetch_scenes.py adds new photos, run this again.
Usage: python3 scripts/make_webp.py [--dry-run]
"""
import argparse, json, shutil
from pathlib import Path
from PIL import Image, ImageOps

WEB = Path(__file__).resolve().parent.parent / "web"


def walk_images(node, found):
    """Yield every dict holding an "image" path, at any depth."""
    if isinstance(node, dict):
        if isinstance(node.get("image"), str): found.append(node)
        for v in node.values(): walk_images(v, found)
    elif isinstance(node, list):
        for v in node: walk_images(v, found)
    return found


def convert(src: Path, dst: Path, cfg):
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)  # browsers honour JPG rotation tags; WebP must be upright
        alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
        im = im.convert("RGBA" if alpha else "RGB")
        im.save(dst, "WEBP", quality=cfg["quality"], method=cfg["method"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    cfg = json.loads((WEB / "config.json").read_text(encoding="utf-8"))["webp"]
    originals = (WEB / cfg["originalsDir"]).resolve()
    renamed, before, after = {}, 0, 0

    for folder in cfg["folders"]:
        for src in sorted((WEB / folder).iterdir()):
            if src.suffix.lower() not in (".jpg", ".jpeg", ".png"): continue
            dst = src.with_suffix(".webp")
            rel_src, rel_dst = src.relative_to(WEB).as_posix(), dst.relative_to(WEB).as_posix()
            if args.dry_run: renamed[rel_src] = rel_dst; continue
            convert(src, dst, cfg)
            before += src.stat().st_size; after += dst.stat().st_size
            keep = originals / rel_src
            keep.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(src, keep)
            renamed[rel_src] = rel_dst

    for name in cfg["data"]:
        path = WEB / name
        text = path.read_text(encoding="utf-8")
        data = json.loads(text)
        changed = 0
        for item in walk_images(data, []):
            if item["image"] in renamed: item["image"] = renamed[item["image"]]; changed += 1
        if changed and not args.dry_run:
            # Keep each file's existing layout: words.json is one word per line, others are indented.
            if text.startswith("[\n  {"):
                path.write_text("[\n" + ",\n".join("  " + json.dumps(x, ensure_ascii=False) for x in data) + "\n]\n", encoding="utf-8")
            else:
                path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"{name}: {changed} image paths updated")

    if before:
        print(f"{len(renamed)} photos converted: {before / 1e6:.1f} MB -> {after / 1e6:.1f} MB "
              f"({100 - after * 100 / before:.0f}% smaller). Originals moved to {originals}")
    elif args.dry_run:
        print(f"{len(renamed)} photos would be converted")


if __name__ == "__main__":
    main()
