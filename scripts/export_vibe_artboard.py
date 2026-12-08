"""Export one MasterGo artboard using an existing, authorized local browser."""

import argparse
from pathlib import Path
import re
import subprocess
import sys
from time import perf_counter
from urllib.parse import parse_qs, urlsplit

from resolve_bundle_output import add_output_arguments, resolve_bundle_output


def selection(url, require_artboard=True):
    parsed = urlsplit(url)
    if parsed.netloc != "mastergo.com" or parsed.scheme != "https":
        raise ValueError("Expected an HTTPS link on mastergo.com")
    file_match = re.fullmatch(r"/file/(\d+)/?", parsed.path)
    if not file_match:
        raise ValueError("Open the share link and use its MasterGo /file/<ID> URL")
    query = parse_qs(parsed.query, keep_blank_values=True)
    ids = []
    for key in ("page_id", "layer_id"):
        values = query.get(key, [])
        if not values and not require_artboard:
            ids.append("")
            continue
        if len(values) != 1 or not re.fullmatch(r"\d+:\d+", values[0]):
            raise ValueError(f"Link must contain exactly one {key} with a valid ID")
        ids.append(values[0])
    if ids[1] and not ids[0]:
        raise ValueError("Link must contain page_id when layer_id is provided")
    return (file_match[1], *ids)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url", help="MasterGo file, page or artboard link")
    parser.add_argument("--check", action="store_true", help="Inspect an open CDP target without navigating or writing files")
    parser.add_argument("--open", action="store_true", help="Allow opening the file as a new tab in the authorized CDP browser")
    connection = parser.add_mutually_exclusive_group()
    connection.add_argument("--cdp-port", type=int, help="Authorized localhost CDP port (default: 9222)")
    connection.add_argument("--cdp-user-data-dir", type=Path,
                            help="User data root of an already authorized browser, containing DevToolsActivePort")
    parser.add_argument("--vibe-out", type=Path, help="New directory for Vibe source data")
    add_output_arguments(parser)
    args = parser.parse_args()
    if args.cdp_port is not None and not 1 <= args.cdp_port <= 65535:
        parser.error("--cdp-port must be between 1 and 65535")
    try:
        file_id, page, layer = selection(args.url, require_artboard=not args.check)
        scripts = Path(__file__).resolve().parent
        exporter = scripts.parent / "tools" / "mastergo-vibe"
        capture = [
            "node", str(exporter / "mg-export-raw.mjs"),
            f"--file={file_id}", f"--page={page}", f"--layer={layer}",
        ]
        if args.cdp_port is not None:
            capture.append(f"--cdp-port={args.cdp_port}")
        if args.cdp_user_data_dir is not None:
            capture.append(f"--cdp-user-data-dir={args.cdp_user_data_dir.resolve()}")
        if args.check:
            if args.open or args.vibe_out or any(value is not None for value in (args.out, args.project_root, args.region)):
                parser.error("--check does not accept --open or output arguments")
            return subprocess.run([*capture, "--check"]).returncode
        if not args.vibe_out:
            parser.error("export requires --vibe-out")
        vibe = args.vibe_out.resolve()
        output = resolve_bundle_output(args).resolve()
        if vibe.exists() or output.exists() or vibe.is_relative_to(output) or output.is_relative_to(vibe):
            raise ValueError(f"Use two new, separate output directories: Vibe {vibe}; ArkUI bundle {output}")
        if args.open:
            capture.append("--open")
        common = f"--out={vibe}"
        commands = [
            ("capture", [*capture, common]),
            ("assets", ["node", str(exporter / "mg-images-webp.mjs"), f"--python={sys.executable}", "--allow-missing", common]),
            ("vibe", ["node", str(exporter / "mg-build-vibe.mjs"), "--all-boards", common]),
            ("import", [sys.executable, str(scripts / "import_vibe_bundle.py"), str(vibe),
                        "--page", page, "--layer", layer, "--out", str(output)]),
        ]
        for stage, command in commands:
            start = perf_counter()
            subprocess.run(command, check=True)
            print(f"TIMING {stage}={(perf_counter() - start) * 1000:.0f}ms", file=sys.stderr, flush=True)
    except (OSError, RuntimeError, ValueError, subprocess.CalledProcessError) as exc:
        parser.exit(2, f"ERROR: {exc}\n")


if __name__ == "__main__":
    sys.exit(main())
