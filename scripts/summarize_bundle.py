"""Summarize a local MasterGo layout bundle as Markdown."""

import argparse
from collections import Counter
from itertools import islice
import json
import math
from pathlib import Path
import re
import sys

# The CLI only reads its input, including when the validator is first imported.
sys.dont_write_bytecode = True
from validate_bundle import select_dsl


TEXT_LIMIT = 80
ARTBOARD_LIMIT = 8
ASSET_LIMIT = 8
GAP_LIMIT = 5
STYLE_FIELDS = ("fill", "color", "fontSize", "fontWeight", "borderRadius")
MARKDOWN_PUNCTUATION = re.compile(r"([\\`*_{}\[\]()<>|!])")


def compact(value, limit=TEXT_LIMIT):
    if not isinstance(value, str):
        return ""
    prefix = "".join(char if char.isprintable() else " " for char in value[:limit])
    text = " ".join(prefix.split())
    if len(value) > limit:
        text += "…"
    return MARKDOWN_PUNCTUATION.sub(r"\\\1", text)


def valid_bounds(bounds):
    if not isinstance(bounds, list) or len(bounds) != 4:
        return False
    try:
        return (
            all(type(value) in (int, float) and math.isfinite(value) for value in bounds)
            and bounds[2] >= 0
            and bounds[3] >= 0
        )
    except OverflowError:
        return False


def format_bounds(bounds):
    return "[" + ", ".join(f"{value:.9g}" for value in bounds) + "]"


def walk(root, ancestor_hidden=False):
    # An iterator per level keeps traversal memory proportional to depth.
    end = object()
    stack = [(iter((root,)), ancestor_hidden)]
    while stack:
        siblings, ancestor_hidden = stack[-1]
        node = next(siblings, end)
        if node is end:
            stack.pop()
            continue
        if not isinstance(node, dict):
            raise ValueError("Each layout node must be an object")
        children = node.get("children", [])
        if not isinstance(children, list):
            raise ValueError("A layout node's children must be an array")
        hidden = ancestor_hidden or node.get("visible") is False
        yield node, len(stack) - 1, ancestor_hidden, hidden
        if children:
            stack.append((iter(children), hidden))


def layer_id(node, root, source):
    value = node.get("sourceLayerId")
    if isinstance(value, str) and value.strip():
        return value
    return source.get("layerId") if node is root else None


def select_target(root, source, requested):
    if requested is None:
        return root, False
    target = None
    for node, _, ancestor_hidden, _ in walk(root):
        if layer_id(node, root, source) != requested:
            continue
        if target is not None:
            raise ValueError(f"Layer {compact(requested)!r} matches multiple layout nodes")
        target = node, ancestor_hidden
    if target is None:
        raise ValueError(f"Layer {compact(requested)!r} was not found in the layout tree")
    return target


def evidence_status(evidence, path):
    entry = evidence.get(path)
    return entry.get("status") if isinstance(entry, dict) else None


def style_cues(style, evidence):
    if not isinstance(style, dict):
        style = {}
    for key in STYLE_FIELDS:
        status = evidence_status(evidence, f"style.{key}")
        if status == "unavailable":
            yield f"{key} unavailable"
            continue
        value = style.get(key)
        cue = compact(value, 32)
        if type(value) in (int, float):
            try:
                if math.isfinite(value):
                    cue = f"{value:.9g}"
            except OverflowError:
                continue
        if cue:
            estimated = " (estimated)" if status == "estimated" else ""
            yield f"{key}={cue}{estimated}"


def node_line(node, depth, identifier, hidden, bounds, evidence, root_basis=""):
    name = compact(node.get("name")) or "Unnamed layer"
    details = [compact(node.get("type"), 32) or "unknown type"]
    identifier = compact(identifier)
    if identifier:
        details.append(f"layer {identifier}")
    bound_status = evidence_status(evidence, "bounds")
    geometry = bounds or "bounds unavailable"
    if bounds and bound_status in ("estimated", "unavailable"):
        geometry += f" ({bound_status})"
    details.append(geometry)
    coordinate_space = compact(node.get("coordinateSpace"), 80) or root_basis
    if coordinate_space:
        details.append(f"coordinates {coordinate_space}")
    if hidden:
        details.append("hidden")
    text = compact(node.get("text"))
    if text:
        details.append(f'text “{text}”')
    styles = list(style_cues(node.get("style"), evidence))
    if styles:
        details.append("style " + ", ".join(styles))
    return f"{'  ' * depth}- **{name}** · " + " · ".join(details)


def summarize_tree(root, source, target, ancestor_hidden, max_depth, max_nodes, root_basis):
    visibility = Counter()
    statuses = Counter()
    omitted_by_depth = 0
    omitted_by_count = 0
    missing_bounds = 0
    lines = []
    for node, depth, _, hidden in walk(target, ancestor_hidden):
        if hidden:
            visibility["hidden"] += 1
        else:
            visibility["visible" if node.get("visible") is True else "unspecified"] += 1
        bounds = node.get("bounds")
        has_bounds = valid_bounds(bounds)
        missing_bounds += not has_bounds
        evidence = node.get("evidence")
        if not isinstance(evidence, dict):
            evidence = {}
        for item in evidence.values():
            if isinstance(item, dict):
                status = item.get("status")
                if status in ("verified", "estimated", "unavailable"):
                    statuses[status] += 1
        if depth > max_depth:
            omitted_by_depth += 1
        elif len(lines) == max_nodes:
            omitted_by_count += 1
        else:
            geometry = format_bounds(bounds) if has_bounds else ""
            lines.append(
                node_line(node, depth, layer_id(node, root, source), hidden, geometry, evidence,
                          root_basis if node is root else "")
            )

    total = sum(visibility.values())
    yield (
        f"- Nodes: {total} total, {len(lines)} shown, "
        f"{visibility['visible']} visible, {visibility['hidden']} hidden, "
        f"{visibility['unspecified']} with unspecified visibility"
    )
    yield (
        f"- Property evidence: {statuses['verified']} verified, "
        f"{statuses['estimated']} estimated, {statuses['unavailable']} unavailable"
    )
    if missing_bounds:
        yield f"- Nodes with unavailable bounds: {missing_bounds}"
    if omitted_by_depth or omitted_by_count:
        yield f"- Truncated: {omitted_by_depth} beyond depth limit, {omitted_by_count} beyond node limit"
    yield ""
    yield "## Layout"
    yield ""
    yield from lines


def summarize_context(data, source, focused_layer, root_basis):
    yield "# UI layout summary"
    yield ""
    fields = (
        ("File", "file", "fileId"),
        ("Page", "page", "pageId"),
        ("Selection", "selection", "layerId"),
    )
    for label, name, id_key in fields:
        parts = [compact(source.get(key)) for key in (name, id_key)]
        if any(parts):
            yield f"- {label}: " + " · ".join(part for part in parts if part)
    if focused_layer is not None:
        yield f"- Focused layer: {compact(focused_layer)}"
    yield f"- Capture method: {compact(source.get('method')) or 'unspecified'}"
    coordinates = data.get("coordinates")
    if not isinstance(coordinates, dict):
        coordinates = {}
    unit = compact(coordinates.get("unit"), 32) or "unspecified unit"
    basis = compact(coordinates.get("childBoundsRelativeTo"), 32) or "unspecified child basis"
    yield f"- Root bounds: {unit} · {root_basis}"
    yield f"- Child bounds: {unit} · {basis}"
    assets = data.get("assets")
    asset_count = len(assets) if isinstance(assets, list) else "unspecified in DSL"
    yield f"- Declared assets: {asset_count}"
    if isinstance(assets, list) and assets:
        names = [
            compact(asset.get("resourceName"), 48)
            for asset in islice(assets, ASSET_LIMIT)
            if isinstance(asset, dict)
        ]
        names = ", ".join(name for name in names if name) or "unspecified"
        if len(assets) > ASSET_LIMIT:
            names += f" (first {ASSET_LIMIT} asset entries)"
        yield f"- Bundle resource names: {names}"
    gaps = data.get("gaps", [])
    if isinstance(gaps, list):
        yield f"- Declared gaps: {len(gaps)}"
        for gap in islice(gaps, GAP_LIMIT):
            text = compact(gap)
            if text:
                yield f"  - {text}"
        if len(gaps) > GAP_LIMIT:
            yield f"  - … {len(gaps) - GAP_LIMIT} more"
    else:
        yield "- Declared gaps: unspecified"

    limitations = data.get("limitations", [])
    if isinstance(limitations, list) and limitations:
        yield "- Capture notes:"
        for limitation in islice(limitations, GAP_LIMIT):
            text = compact(limitation)
            if text:
                yield f"  - {text}"
    artboards = source.get("artboards")
    if isinstance(artboards, list) and artboards:
        yield f"- Recorded artboards: {len(artboards)}"
        for board in islice(artboards, ARTBOARD_LIMIT):
            if isinstance(board, dict):
                parts = [compact(board.get("name")) or "Unnamed artboard"]
                parts.extend(compact(board.get(key)) for key in ("layerId", "variant"))
                bounds = board.get("bounds")
                if valid_bounds(bounds):
                    parts.append(format_bounds(bounds))
                yield "  - " + " · ".join(part for part in parts if part)
        if len(artboards) > ARTBOARD_LIMIT:
            yield f"  - … {len(artboards) - ARTBOARD_LIMIT} more"
    else:
        yield "- Recorded artboards: unspecified"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path, help="Region directory or explicit DSL JSON file")
    parser.add_argument("--layer", help="Source layer ID to summarize instead of the whole selection")
    parser.add_argument("--max-depth", type=int, default=4, help="Maximum depth, with the selected root at 0 (default: 4)")
    parser.add_argument("--max-nodes", type=int, default=60, help="Maximum displayed nodes (default: 60)")
    args = parser.parse_args()
    if args.max_depth < 0:
        parser.error("--max-depth must be at least 0")
    if args.max_nodes < 1:
        parser.error("--max-nodes must be at least 1")
    try:
        dsl = select_dsl(args.bundle)
        if dsl.parent != dsl.resolve().parent:
            raise ValueError("The DSL resolves outside the selected folder")
        data = json.loads(dsl.read_text(encoding="utf-8-sig"))
        if not isinstance(data, dict) or data.get("format") != "design-dsl":
            raise ValueError("Expected a design-dsl JSON object")
        if type(data.get("version")) is not int or data["version"] != 1:
            raise ValueError("Expected design-dsl version 1")
        source, root = data.get("source"), data.get("root")
        if not isinstance(source, dict) or not isinstance(root, dict):
            raise ValueError("source and root must both be objects")
        target, ancestor_hidden = select_target(root, source, args.layer)
        coordinates = data.get("coordinates")
        root_basis = compact(root.get("coordinateSpace"), 80)
        if not root_basis and isinstance(coordinates, dict):
            root_basis = compact(coordinates.get("rootBoundsRelativeTo"), 80)
        root_basis = root_basis or "unspecified root basis"
        tree = list(summarize_tree(root, source, target, ancestor_hidden,
                                   args.max_depth, args.max_nodes, root_basis))
    except (OSError, ValueError, RuntimeError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    for line in summarize_context(data, source, args.layer, root_basis):
        print(line)
    for line in tree:
        print(line)
    return 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="backslashreplace")
        sys.stderr.reconfigure(encoding="utf-8", errors="backslashreplace")
    sys.exit(main())
