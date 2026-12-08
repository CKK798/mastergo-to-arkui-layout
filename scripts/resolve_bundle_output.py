"""Resolve an ArkUI bundle destination without creating directories."""

import argparse
from pathlib import Path
import re


def add_output_arguments(parser):
    parser.add_argument("--out", type=Path, help="Explicit new directory for the ArkUI layout bundle")
    parser.add_argument("--project-root", type=Path, help="Root of the target HarmonyOS project")
    parser.add_argument("--region", help="Directory name for the selected region")


def resolve_bundle_output(args):
    if args.out is not None:
        return args.out.resolve()
    if args.project_root is None or args.region is None:
        raise ValueError("Provide --out, or both --project-root and --region")

    project = args.project_root.resolve()
    if not project.is_dir() or not project.name:
        raise ValueError(f"Expected an existing project directory: {project}")

    region = args.region
    if not region or region != region.strip() or region.endswith(".") or re.search(r'[<>:"/\\|?*\x00-\x1f]', region):
        raise ValueError("Region must be a single directory name")

    return project.parent / f"{project.name}_DSL_Icon" / region


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    add_output_arguments(parser)
    args = parser.parse_args()
    try:
        print(resolve_bundle_output(args))
    except (OSError, RuntimeError, ValueError) as exc:
        parser.exit(2, f"ERROR: {exc}\n")


if __name__ == "__main__":
    main()
