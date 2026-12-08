"""Export one MasterGo artboard using an existing, authorized local browser."""

import argparse
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import parse_qs, urlsplit


def selection(url):
    parsed = urlsplit(url)
    file_match = re.fullmatch(r"/file/(\d+)", parsed.path)
    if parsed.netloc != "mastergo.com" or parsed.scheme != "https" or not file_match:
        raise ValueError("Expected an HTTPS MasterGo file link")
    query = parse_qs(parsed.query)
    ids = []
    for key in ("page_id", "layer_id"):
        values = query.get(key, [])
        if len(values) != 1 or not re.fullmatch(r"\d+:\d+", values[0]):
            raise ValueError(f"Link must contain exactly one {key} with a valid ID")
        ids.append(values[0])
    return (file_match[1], *ids)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url", help="MasterGo link containing both page_id and layer_id")
    parser.add_argument("--vibe-out", type=Path, required=True, help="New directory for Vibe source data")
    parser.add_argument("--out", type=Path, required=True, help="New directory for the ArkUI layout bundle")
    args = parser.parse_args()
    try:
        file_id, page, layer = selection(args.url)
        vibe = args.vibe_out.resolve()
        output = args.out.resolve()
        if vibe.exists() or output.exists() or vibe.is_relative_to(output) or output.is_relative_to(vibe):
            raise ValueError("Use two new, separate output directories")
        scripts = Path(__file__).resolve().parent
        exporter = scripts.parent / "tools" / "mastergo-vibe"
        common = f"--out={vibe}"
        commands = [
            ["node", str(exporter / "mg-export-raw.mjs"), f"--file={file_id}", f"--page={page}", f"--layer={layer}", common],
            ["node", str(exporter / "mg-images-webp.mjs"), f"--python={sys.executable}", "--allow-missing", common],
            ["node", str(exporter / "mg-build-vibe.mjs"), "--all-boards", common],
            [sys.executable, str(scripts / "import_vibe_bundle.py"), str(vibe),
             "--page", page, "--layer", layer, "--out", str(output)],
        ]
        for command in commands:
            subprocess.run(command, check=True)
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        parser.exit(2, f"ERROR: {exc}\n")


if __name__ == "__main__":
    sys.exit(main())
