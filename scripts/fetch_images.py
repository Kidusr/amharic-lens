"""Download a freely licensed photo for every word, from the lead image of its
Wikipedia article (word["wiki"]), and record who made it and under which licence.

    .venv/bin/python scripts/fetch_images.py               # only words without a picture
    .venv/bin/python scripts/fetch_images.py --words cat,dog --force

Settings come from config.json "images". Writes web/<dir>/<id>.<ext>, sets
word["image"] in the word list, and keeps credits in images.credits.
A word can name an exact Commons file instead with "imageFile": "File:....jpg".
"""
import argparse, json, re, sys, time, urllib.parse, urllib.request
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"

WAIT = 20   # seconds to back off after "too many requests"; set from config

def get_json(url, params, ua):
    q = url + "?" + urllib.parse.urlencode({**params, "format": "json", "formatversion": 2})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(q, headers={"User-Agent": ua}), timeout=30) as r:
                return json.load(r)
        except Exception as e:
            if attempt == 4: raise
            time.sleep(WAIT * (attempt + 1))

def download(url, path, ua):
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": ua}), timeout=60) as r:
                data = r.read()
            path.write_bytes(data)
            return
        except Exception:
            if attempt == 4: raise
            time.sleep(WAIT * (attempt + 1))

def strip_html(s):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s or "")).strip()

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--words"); ap.add_argument("--force", action="store_true")
    args = ap.parse_args()
    cfg = json.loads((WEB / "config.json").read_text(encoding="utf-8"))
    im = cfg["images"]; ua = im["userAgent"]
    global WAIT
    WAIT = im.get("retryWaitSeconds", WAIT)
    words_path = WEB / cfg["words"]
    words = json.loads(words_path.read_text(encoding="utf-8"))
    out_dir = WEB / im["dir"]; out_dir.mkdir(parents=True, exist_ok=True)
    credits_path = WEB / im["credits"]
    credits = json.loads(credits_path.read_text(encoding="utf-8")) if credits_path.exists() else {}
    only = set(args.words.split(",")) if args.words else None
    missing = []
    for w in words:
        if only and w["id"] not in only: continue
        if w.get("image") and not args.force and (WEB / w["image"]).exists(): continue
        try:
            file = w.get("imageFile")
            if not file:
                r = get_json(im["api"], {"action": "query", "titles": w["wiki"], "prop": "pageimages", "piprop": "name", "redirects": 1}, ua)
                page = r["query"]["pages"][0]
                if "pageimage" not in page: missing.append(w["id"]); print("no image:", w["id"], w["wiki"]); continue
                file = "File:" + page["pageimage"]
            r = get_json(im["commonsApi"], {"action": "query", "titles": file, "prop": "imageinfo", "iiprop": "url|extmetadata", "iiurlwidth": im["thumbPx"]}, ua)
            info = r["query"]["pages"][0]["imageinfo"][0]
            url = info.get("thumburl") or info["url"]
            ext = Path(urllib.parse.urlparse(url).path).suffix.lower().replace(".jpeg", ".jpg") or ".jpg"
            name = re.sub(r"[^a-z0-9_-]", "_", w["audio"]) + ext
            for old in out_dir.glob(re.sub(r"[^a-z0-9_-]", "_", w["audio"]) + ".*"): old.unlink()
            download(url, out_dir / name, ua)
            meta = info.get("extmetadata", {})
            w["image"] = im["dir"] + name
            credits[w["id"]] = {"file": file, "page": info.get("descriptionurl"),
                                "artist": strip_html(meta.get("Artist", {}).get("value")),
                                "license": strip_html(meta.get("LicenseShortName", {}).get("value"))}
            print(f"{w['id']:<16} {file[:60]}  [{credits[w['id']]['license']}]")
        except Exception as e:
            missing.append(w["id"]); print("FAILED", w["id"], e, file=sys.stderr)
        time.sleep(im.get("delaySeconds", 1))
    words_path.write_text("[\n" + ",\n".join("  " + json.dumps(x, ensure_ascii=False) for x in words) + "\n]\n", encoding="utf-8")
    credits_path.write_text(json.dumps(credits, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"done; missing: {missing}")

if __name__ == "__main__":
    main()
