import json
import os
import sys

from PIL import Image

manifest_path = sys.argv[1] if len(sys.argv) > 1 else "assets/images/download-manifest.json"
out_dir = sys.argv[2] if len(sys.argv) > 2 else "assets/images"
quality = int(sys.argv[3]) if len(sys.argv) > 3 else 92

with open(manifest_path, "r", encoding="utf-8") as f:
    data = json.load(f)

os.makedirs(out_dir, exist_ok=True)
items = data.get("images", [])
total_in = 0
total_out = 0
failed = []
low_res = []

for item in items:
    src = item["src"]
    dst = os.path.join(out_dir, item["webp"])
    try:
        with Image.open(src) as im:
            im.load()
            src_w, src_h = im.size
            total_in += os.path.getsize(src)
            has_alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
            work = im.convert("RGBA") if has_alpha else im.convert("RGB")
            work.save(dst, format="WEBP", quality=quality, method=6)
            out_size = os.path.getsize(dst)
            total_out += out_size
            item["srcW"] = src_w
            item["srcH"] = src_h
            item["webpBytes"] = out_size
            item["hasAlpha"] = bool(has_alpha)
            if item.get("displayW") and item.get("displayH"):
                ratio = min(src_w / item["displayW"], src_h / item["displayH"])
                item["ratio"] = round(ratio, 2)
                if ratio < 1.0:
                    low_res.append({"ref": item["ref"], "ratio": item["ratio"], "src": [src_w, src_h], "display": [item["displayW"], item["displayH"]]})
    except Exception as exc:
        failed.append({"src": src, "error": str(exc)})
        item["error"] = str(exc)

data["images"] = items
data["convert"] = {
    "quality": quality,
    "totalSrcBytes": total_in,
    "totalWebpBytes": total_out,
    "failed": failed,
    "lowRes": low_res,
}
with open(manifest_path, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)

print(json.dumps({
    "count": len(items),
    "failed": len(failed),
    "lowRes": len(low_res),
    "srcMB": round(total_in / 1048576, 1),
    "webpMB": round(total_out / 1048576, 1),
}, ensure_ascii=False))