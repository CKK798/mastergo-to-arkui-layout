"""Import one confirmed MasterGo Vibe artboard into an ArkUI layout bundle."""

import argparse
import hashlib
import json
import math
from pathlib import Path, PurePosixPath
import shutil
import sys
from urllib.parse import urlencode
from uuid import uuid4


FORMATS = {".svg", ".webp", ".png", ".jpg", ".jpeg"}
CAPTURE = "mastergo_vibe_export"


def read_json(path):
    with path.open(encoding="utf-8-sig") as stream:
        return json.load(stream)


def within(folder, relative):
    member = PurePosixPath(relative)
    if member.is_absolute() or ".." in member.parts or ":" in relative or "\\" in relative:
        raise ValueError(f"Invalid bundle-relative path: {relative}")
    result = folder.joinpath(*member.parts).resolve()
    if not result.is_relative_to(folder):
        raise ValueError(f"Path escapes the Vibe bundle: {relative}")
    return result


def dimensions(values):
    return all(type(v) in (int, float) and math.isfinite(v) and v > 0 for v in values)


def evidence(status="verified", source=CAPTURE):
    return {"status": status, "source": source}


def select_board(folder, layer, page_id):
    index = read_json(within(folder, "manifest.json"))
    matches = [
        board for board in index.get("pages", [])
        if board["id"] == layer and (page_id is None or board.get("pageId") == page_id)
    ]
    if len(matches) != 1:
        raise ValueError(f"Expected one exported artboard for {layer}, found {len(matches)}")
    entry = matches[0]
    data = read_json(within(folder, entry["json"]))
    board = data["artboard"]
    if data.get("schemaVersion") != "1.0":
        raise ValueError("Expected Vibe artboard schema version 1.0")
    if board["id"] != layer or board.get("pageId") != entry.get("pageId") or data["root"]["id"] != layer:
        raise ValueError("Artboard metadata and node tree do not match the selected layer")
    if not dimensions([board["width"], board["height"]]):
        raise ValueError("Artboard dimensions must be positive")
    return index, entry, data


def convert_tree(source, folder, assets, gaps):
    node = {
        "name": source.get("name") or source["id"],
        "type": source.get("type", "unknown"),
        "sourceLayerId": source["id"],
        "visible": True,
        "evidence": {},
    }
    ev = node["evidence"]
    if "bound" in source:
        node["bounds"] = [source["bound"][key] for key in ("x", "y", "width", "height")]
        ev["bounds"] = evidence()
    else:
        ev["bounds"] = evidence("unavailable")
    if "layout" in source:
        node["layout"] = source["layout"]
    style = dict(source.get("style") or {})
    if "background" in style:
        style["fill"] = style["background"]
    text = source.get("text")
    if isinstance(text, dict):
        node["text"] = text.get("content", "")
        ev["text"] = evidence()
        style.update({key: value for key, value in text.items() if key not in ("content", "inferredFontSize")})
        if text.get("inferredFontSize") is True:
            ev["style.fontSize"] = evidence("estimated", "layout_inference")
        elif not dimensions([text.get("fontSize")]):
            ev["style.fontSize"] = evidence("unavailable")
    if style:
        node["style"] = style
        for key in style:
            ev.setdefault(f"style.{key}", evidence())
    asset = source.get("asset")
    if asset:
        relative = asset.get("file")
        candidate = within(folder, relative) if relative else None
        if candidate and candidate.is_file() and candidate.suffix.lower() in FORMATS and asset.get("exists") is not False:
            if candidate not in assets:
                name = "mg_" + hashlib.sha256(relative.encode()).hexdigest()[:20]
                assets[candidate] = {
                    "path": f"media/{name}{candidate.suffix.lower()}",
                    "resourceName": name,
                    "sourceLayerId": source["id"],
                    "purpose": node["name"],
                    "format": candidate.suffix.lower()[1:],
                }
                size = [asset.get("width"), asset.get("height")]
                if dimensions(size):
                    assets[candidate]["displaySize"] = size
            node["asset"] = assets[candidate]["path"]
            ev["asset"] = evidence()
        else:
            ev["asset"] = evidence("unavailable")
            gaps.append(f"图层 {source['id']} 的切图文件不可用。")
    node["children"] = [convert_tree(child, folder, assets, gaps) for child in source.get("children", [])]
    return node


def import_bundle(folder, output, layer, page_id):
    folder = folder.resolve(strict=True)
    output = output.resolve()
    index, entry, data = select_board(folder, layer, page_id)
    board = data["artboard"]
    bounds = [0, 0, board["width"], board["height"]]
    gaps = ["原始 Vibe 导出已过滤隐藏及画板外图层，缺少的源图层或矢量需返回 MasterGo 核对。"]
    assets = {}
    root = convert_tree(data["root"], folder, assets, gaps)
    root["bounds"] = bounds
    root["evidence"]["bounds"] = evidence()
    file_id = index.get("source", {}).get("fileId")
    source = {
        "app": "MasterGo", "fileId": file_id, "page": board.get("pageName"),
        "pageId": board.get("pageId"), "layerId": layer, "selection": board["name"],
        "method": CAPTURE, "generatedAt": index.get("generatedAt"),
        "artboards": [{"name": board["name"], "layerId": layer, "bounds": bounds}],
    }
    if isinstance(file_id, str) and file_id.isdigit() and isinstance(board.get("pageId"), str):
        query = urlencode({"page_id": board["pageId"], "layer_id": layer})
        source["link"] = f"https://mastergo.com/file/{file_id}?{query}"
    result = {
        "format": "design-dsl", "version": 1, "source": source,
        "coordinates": {"unit": "px", "rootBoundsRelativeTo": "artboard origin",
                        "childBoundsRelativeTo": "parent"},
        "root": root, "assets": list(assets.values()), "gaps": gaps,
    }
    if output.exists():
        raise FileExistsError(f"Output directory already exists: {output}")
    output.parent.mkdir(parents=True, exist_ok=True)
    stage = output.parent / f".{output.name}.{uuid4().hex}"
    stage.mkdir()
    try:
        for path, metadata in assets.items():
            destination = stage / metadata["path"]
            destination.parent.mkdir(exist_ok=True)
            shutil.copyfile(path, destination)
            metadata["sourceArtboardLayerId"] = layer
        if entry.get("svg"):
            preview = within(folder, entry["svg"])
            if preview.is_file():
                reference = stage / "references" / "vibe-preview.svg"
                reference.parent.mkdir()
                shutil.copyfile(preview, reference)
                result["preview"] = "references/vibe-preview.svg"
        (stage / "design.dsl.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        lines = ["# 切图清单", "", "| 路径 | 来源画板 | 格式 |", "| --- | --- | --- |"]
        for metadata in assets.values():
            lines.append(f"| `{metadata['path']}` | `{layer}` | {metadata['format']} |")
        lines.extend(["", "切图来自确认画板使用的 Vibe 素材。整页 SVG 为导出器重建预览。"])
        (stage / "切图清单.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
        if output.exists():
            raise FileExistsError(f"Output directory already exists: {output}")
        stage.rename(output)
    finally:
        if stage.exists():
            shutil.rmtree(stage)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("--layer", required=True, help="Exact MasterGo artboard layer ID")
    parser.add_argument("--page", help="Expected MasterGo page ID")
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    try:
        import_bundle(args.bundle, args.out, args.layer, args.page)
    except (OSError, ValueError, TypeError, KeyError, OverflowError) as exc:
        parser.exit(2, f"ERROR: {exc}\n")
    print(args.out)


if __name__ == "__main__":
    sys.exit(main())
