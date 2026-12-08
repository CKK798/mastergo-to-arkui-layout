"""Validate a MasterGo layout bundle without writing to it or contacting a server."""

import argparse
import hashlib
import json
import math
import re
import sys
from pathlib import Path, PurePosixPath


MANIFEST = "\u5207\u56fe\u6e05\u5355.md"
MEDIA_SUFFIXES = {".svg", ".png", ".webp", ".jpg", ".jpeg"}
RESOURCE_NAME = re.compile(r"[a-z][a-z0-9_]*")
MANIFEST_ROW = re.compile(r"^\s*\|\s*\x60([^\x60]+)\x60\s*\|", re.MULTILINE)
EVIDENCE_STATUSES = {"verified", "estimated", "unavailable"}


def select_dsl(path):
    path = path.resolve()
    if not path.is_dir():
        return path
    standard = path / "design.dsl.json"
    if standard.is_file():
        return standard
    legacy = sorted(path.glob("*.design.dsl.json"))
    if len(legacy) != 1:
        raise ValueError("Expected design.dsl.json or exactly one legacy *.design.dsl.json")
    return legacy[0]


def is_text(value):
    return isinstance(value, str) and bool(value.strip())


def check_source(data, expected_layer, errors, gaps):
    source, root = data.get("source"), data.get("root")
    if not isinstance(source, dict) or not isinstance(root, dict):
        errors.append("source and root must both be objects")
        return
    source_id, root_id = source.get("layerId"), root.get("sourceLayerId")
    if source_id and root_id and source_id != root_id:
        errors.append("source.layerId and root.sourceLayerId refer to different layers")
    layer_id = source_id or root_id
    if expected_layer is not None and layer_id != expected_layer:
        errors.append(f"Expected selection {expected_layer!r}, found {layer_id!r}")
    if not is_text(layer_id):
        gaps.append("The source selection has no verified layer ID")
    if not is_text(source.get("method")):
        gaps.append("The capture method is missing")
    artboards = source.get("artboards")
    if artboards is None or artboards == []:
        gaps.append("No explicit artboard or variant summary is recorded")
        return
    if not isinstance(artboards, list):
        errors.append("source.artboards must be an array")
        return
    layer_ids = set()
    for item in artboards:
        if not isinstance(item, dict) or not is_text(item.get("name")):
            errors.append("Each source.artboards entry must have a name")
            continue
        layer = item.get("layerId")
        if not is_text(layer):
            gaps.append(f"Artboard {item['name']!r} has no verified layer ID")
        elif layer in layer_ids:
            errors.append(f"Artboard layer ID is listed twice: {layer}")
        else:
            layer_ids.add(layer)
        variant = item.get("variant")
        if is_text(variant):
            variant = f" ({variant})"
        else:
            variant = ""
        print(f"ARTBOARD: {item['name']}{variant} [{layer or 'unknown layer'}]")


def check_layout(data, errors, gaps):
    coordinates = data.get("coordinates")
    if not isinstance(coordinates, dict) or not is_text(coordinates.get("unit")):
        gaps.append("The coordinates unit is missing")
    else:
        basis = coordinates.get("childBoundsRelativeTo")
        if not is_text(basis) or basis.strip().lower() == "unknown":
            gaps.append("The coordinate basis for child bounds is not verified")

    pending = [(data.get("root"), "root")]
    has_evidence = False
    uncertain_count = 0
    while pending:
        node, location = pending.pop()
        if not isinstance(node, dict) or not is_text(node.get("name")):
            errors.append(f"{location} must be an object with a name")
            continue
        if "bounds" in node:
            bounds = node["bounds"]
            valid = (
                isinstance(bounds, list) and len(bounds) == 4
                and all(type(value) in (float, int) and math.isfinite(value) for value in bounds)
                and bounds[2] >= 0 and bounds[3] >= 0
            )
            if not valid:
                errors.append(f"{location}.bounds must be [x, y, width, height] with finite values and non-negative size")
        evidence = node.get("evidence", {})
        if not isinstance(evidence, dict):
            errors.append(f"{location}.evidence must be an object")
        for key, entry in (evidence.items() if isinstance(evidence, dict) else ()):
            has_evidence = True
            if (
                not isinstance(entry, dict) or not is_text(entry.get("status"))
                or entry["status"] not in EVIDENCE_STATUSES or not is_text(entry.get("source"))
            ):
                errors.append(f"{location}.evidence[{key!r}] needs a valid status and source")
            elif entry["status"] != "verified":
                uncertain_count += 1
        children = node.get("children", [])
        if not isinstance(children, list):
            errors.append(f"{location}.children must be an array")
        else:
            pending.extend((child, f"{location}.children[{i}]") for i, child in enumerate(children))

    if not has_evidence:
        gaps.append("No property-level evidence is recorded")
    if uncertain_count:
        gaps.append(f"{uncertain_count} properties are marked estimated or unavailable")
    declared_gaps = data.get("gaps", [])
    if not isinstance(declared_gaps, list) or any(not is_text(item) for item in declared_gaps):
        errors.append("gaps must be an array of non-empty strings")
    else:
        gaps.extend(declared_gaps)


def relative_file(folder, value, errors, media=False):
    if not is_text(value) or "\\" in value or ":" in value:
        errors.append(f"Expected a relative path using /: {value!r}")
        return None
    relative = PurePosixPath(value)
    if relative.is_absolute() or ".." in relative.parts or not relative.parts:
        errors.append(f"Path escapes the bundle: {value!r}")
        return None
    if media and (len(relative.parts) < 2 or relative.parts[0] != "media" or relative.suffix not in MEDIA_SUFFIXES):
        errors.append(f"Expected a supported image under media/: {value!r}")
        return None
    resolved = folder.joinpath(*relative.parts).resolve()
    boundary = folder / "media" if media else folder
    if not resolved.is_relative_to(boundary):
        errors.append(f"Resolved path escapes the expected directory: {value!r}")
        return None
    if not resolved.is_file() or resolved.stat().st_size == 0:
        errors.append(f"Missing or empty file: {value}")
    return relative.as_posix()


def check_assets(folder, data, errors, gaps):
    checked = set()
    resource_names = set()

    def record(path, name=None):
        relative = relative_file(folder, path, errors, media=True)
        if relative is None:
            return
        stem = PurePosixPath(relative).stem
        resource = stem if name is None else name
        if not isinstance(resource, str) or not RESOURCE_NAME.fullmatch(resource) or resource != stem:
            errors.append(f"Resource name must match the lowercase filename stem: {path}")
        elif resource in resource_names:
            errors.append(f"Duplicate ArkUI resource name: {resource}")
        else:
            resource_names.add(resource)
        checked.add(relative)

    manifest = folder / MANIFEST
    listed = set()
    if not manifest.is_file():
        gaps.append("The cutout manifest is missing")
    elif not manifest.resolve().is_relative_to(folder):
        errors.append("The cutout manifest resolves outside the bundle")
    else:
        for match in MANIFEST_ROW.finditer(manifest.read_text(encoding="utf-8-sig")):
            entry = match[1]
            if PurePosixPath(entry).suffix.lower() in MEDIA_SUFFIXES:
                listed.add(entry if "/" in entry or "\\" in entry else f"media/{entry}")

    if "assets" not in data:
        gaps.append("Legacy DSL: assets are checked from the cutout manifest")
        for path in sorted(listed):
            record(path)
    elif not isinstance(data["assets"], list):
        errors.append("assets must be an array")
    else:
        for asset in data["assets"]:
            if not isinstance(asset, dict):
                errors.append("Each assets entry must be an object")
            else:
                name = asset.get("resourceName")
                if not is_text(name):
                    errors.append("Each assets entry must have a resourceName")
                record(asset.get("path"), name)
        if manifest.is_file():
            for path in sorted(checked - listed):
                errors.append(f"Asset missing from the cutout manifest: {path}")
            for path in sorted(listed - checked):
                errors.append(f"Manifest asset missing from the DSL: {path}")
    return checked


def check_svg(folder, data, errors):
    if "svg" not in data:
        return
    svg = data["svg"]
    if not isinstance(svg, dict) or is_text(svg.get("path")) == is_text(svg.get("markup")):
        errors.append("svg must contain exactly one of path or markup")
        return
    path = svg.get("path")
    markup = svg.get("markup")
    raw = markup.encode("utf-8") if is_text(markup) else None
    if is_text(path):
        previous_errors = len(errors)
        relative = relative_file(folder, path, errors)
        if relative is not None and len(errors) == previous_errors and "sha256" in svg:
            raw = (folder / relative).read_bytes()
    if raw is not None and "sha256" in svg and hashlib.sha256(raw).hexdigest() != svg["sha256"]:
        errors.append("The original SVG does not match its recorded SHA-256")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path, help="Region directory or an explicit DSL JSON file")
    parser.add_argument("--expected-layer", help="The confirmed MasterGo selection's layer ID")
    args = parser.parse_args()
    errors, gaps, limitations = [], [], []
    assets = set()
    try:
        dsl = select_dsl(args.bundle)
        if dsl.parent != dsl.resolve().parent:
            raise ValueError("The DSL resolves outside the selected folder")
        data = json.loads(dsl.read_text(encoding="utf-8-sig"))
        if not isinstance(data, dict) or data.get("format") != "design-dsl":
            raise ValueError("Expected a design-dsl JSON object")
        if type(data.get("version")) is not int or data["version"] != 1:
            raise ValueError("Expected design-dsl version 1")
        check_source(data, args.expected_layer, errors, gaps)
        check_layout(data, errors, gaps)
        assets = check_assets(dsl.parent, data, errors, gaps)
        check_svg(dsl.parent, data, errors)
        declared_limitations = data.get("limitations", [])
        if not isinstance(declared_limitations, list) or any(not is_text(item) for item in declared_limitations):
            errors.append("limitations must be an array of non-empty strings")
        else:
            limitations.extend(declared_limitations)
    except (OSError, ValueError, RuntimeError, OverflowError) as exc:
        errors.append(str(exc))
    for error in dict.fromkeys(errors):
        print(f"ERROR: {error}")
    for gap in dict.fromkeys(gaps):
        print(f"GAP: {gap}")
    for limitation in dict.fromkeys(limitations):
        print(f"NOTE: {limitation}")
    status = "invalid" if errors else "partial" if gaps else "valid"
    print(f"STATUS: {status} ({len(assets)} distinct asset paths checked)")
    return {"valid": 0, "partial": 1, "invalid": 2}[status]


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="backslashreplace")
    sys.exit(main())
