"""Show alternative Wikimedia Commons photos for words whose picture is poor.

    .venv/bin/python scripts/image_candidates.py OUT_DIR blanket="wool blanket" bucket="plastic bucket"

Saves OUT_DIR/<id>_<n>.jpg thumbnails plus OUT_DIR/candidates.json (id -> list of
File: names). Put the chosen one into the word's "imageFile" in words.json, then run
fetch_images.py --words <id> --force.
"""
import json, sys, time, urllib.parse, urllib.request
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"

def fetch(url, ua, wait):
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": ua}), timeout=60) as r:
                return r.read()
        except Exception:
            if attempt == 4: raise
            time.sleep(wait * (attempt + 1))

def get(url, params, ua, wait):
    q = url + "?" + urllib.parse.urlencode({**params, "format": "json", "formatversion": 2})
    for attempt in range(6):
        r = json.loads(fetch(q, ua, wait))
        if "error" not in r: return r
        print("  api said:", r["error"].get("code"), "- waiting", flush=True)
        time.sleep(wait * (attempt + 1))
    return r

def main():
    cfg = json.loads((WEB / "config.json").read_text(encoding="utf-8"))["images"]
    ua, n, wait = cfg["userAgent"], 10, cfg.get("retryWaitSeconds", 20)
    out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
    found = {}
    for arg in sys.argv[2:]:
        wid, query = arg.split("=", 1)
        if query.startswith("page:"):
            # Photos used inside Wikipedia articles (no search needed): page:Title1|Title2
            r = get(cfg["api"], {"action": "query", "titles": query[5:], "generator": "images", "gimlimit": 50,
                                 "prop": "imageinfo", "iiprop": "url|mime", "iiurlwidth": 120, "redirects": 1}, ua, wait)
            pages = [p for p in r.get("query", {}).get("pages", [])
                     if p.get("imageinfo") and p["imageinfo"][0].get("mime") in ("image/jpeg", "image/png")][:n]
        else:
            r = get(cfg["commonsApi"], {"action": "query", "generator": "search", "gsrnamespace": 6, "gsrlimit": n,
                                        "gsrsearch": f"{query} filetype:bitmap", "prop": "imageinfo", "iiprop": "url", "iiurlwidth": 120}, ua, wait)
            pages = sorted(r.get("query", {}).get("pages", []), key=lambda p: p.get("index", 0))
        found[wid] = []
        for i, p in enumerate(pages):
            try:
                url = p["imageinfo"][0]["thumburl"]
                (out / f"{wid}_{len(found[wid])}.jpg").write_bytes(fetch(url, ua, wait))
                found[wid].append(p["title"])
                time.sleep(cfg.get("delaySeconds", 1))
            except Exception as e:
                print("skip", wid, i, e)
        print(wid, len(found[wid]), flush=True)
        time.sleep(1.5)
        (out / "candidates.json").write_text(json.dumps(found, indent=1, ensure_ascii=False))

if __name__ == "__main__":
    main()
