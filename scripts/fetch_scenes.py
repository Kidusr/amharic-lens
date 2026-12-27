"""Download the photo for each Picture world listed in web/scenes.json, and record its credit.

    .venv/bin/python scripts/fetch_scenes.py            # only scenes without a photo
    .venv/bin/python scripts/fetch_scenes.py --force

Each scene names an exact Commons file ("file": "File:....jpg"). The photo is saved at
config.json → scenes.imagePx wide into scenes.dir, and the scene gets "image" and "credit".
Run scripts/detect_scenes.mjs afterwards to find the objects in the new photos.
"""
import argparse, json, re, sys, time, urllib.parse
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_images as fi

WEB = fi.WEB

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--force", action="store_true"); args = ap.parse_args()
    cfg = json.loads((WEB / "config.json").read_text(encoding="utf-8"))
    im, sc = cfg["images"], cfg["scenes"]
    fi.WAIT = im.get("retryWaitSeconds", fi.WAIT)
    path = WEB / sc["data"]
    data = json.loads(path.read_text(encoding="utf-8"))
    out = WEB / sc["dir"]; out.mkdir(parents=True, exist_ok=True)
    for s in data["scenes"]:
        if s.get("image") and not args.force and (WEB / s["image"]).exists(): continue
        r = fi.get_json(im["commonsApi"], {"action": "query", "titles": s["file"], "prop": "imageinfo", "iiprop": "url|extmetadata", "iiurlwidth": sc["imagePx"]}, im["userAgent"])
        info = r["query"]["pages"][0]["imageinfo"][0]
        url = info.get("thumburl") or info["url"]
        ext = Path(urllib.parse.urlparse(url).path).suffix.lower().replace(".jpeg", ".jpg") or ".jpg"
        name = re.sub(r"[^a-z0-9_-]", "_", s["id"]) + ext
        fi.download(url, out / name, im["userAgent"])
        meta = info.get("extmetadata", {})
        s["image"] = sc["dir"] + name
        s["credit"] = {"file": s["file"], "page": info.get("descriptionurl"),
                       "artist": fi.strip_html(meta.get("Artist", {}).get("value")),
                       "license": fi.strip_html(meta.get("LicenseShortName", {}).get("value"))}
        print(f"{s['id']:<12} {s['file'][:60]} [{s['credit']['license']}]", flush=True)
        time.sleep(im.get("delaySeconds", 1))
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

if __name__ == "__main__":
    main()
