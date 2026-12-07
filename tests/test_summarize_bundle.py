import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "summarize_bundle.py"


class SummarizeBundleTest(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name)
        self.bundle = {
            "format": "design-dsl",
            "version": 1,
            "source": {
                "file": "Design system",
                "layerId": "101:20",
                "method": "browser",
                "artboards": [{"name": "个人资料", "layerId": "101:20", "variant": "default"}],
            },
            "coordinates": {"unit": "px", "childBoundsRelativeTo": "parent"},
            "root": {
                "name": "Profile",
                "type": "frame",
                "bounds": [0, 0, 390, 844],
                "visible": True,
                "children": [
                    {
                        "name": "Title",
                        "sourceLayerId": "101:21",
                        "type": "text",
                        "bounds": [16, 24, 110, 28],
                        "text": "修改资料",
                        "evidence": {"bounds": {"status": "estimated", "source": "screenshot"}},
                    },
                    {
                        "name": "Hidden group",
                        "visible": False,
                        "children": [{"name": "Hidden child", "sourceLayerId": "101:25", "visible": True}],
                    },
                ],
            },
            "assets": [{"path": "media/missing.png", "resourceName": "missing"}],
            "svg": {"path": "missing-original.svg"},
        }

    def run_summary(self, *args, filename="design.dsl.json", directory=True):
        dsl = self.folder / filename
        dsl.write_text(json.dumps(self.bundle, ensure_ascii=False), encoding="utf-8-sig")
        return subprocess.run(
            [sys.executable, str(SCRIPT), str(self.folder if directory else dsl), *args],
            capture_output=True,
            encoding="utf-8",
            check=False,
        )

    def test_summarizes_ui_without_required_media_files(self):
        result = self.run_summary("--layer", "101:20")
        self.assertEqual(result.returncode, 0, result.stderr)
        for expected in (
            "个人资料 · 101:20 · default",
            "4 total, 4 shown, 1 visible, 2 hidden, 1 with unspecified visibility",
            "Title** · text · layer 101:21 · [16, 24, 110, 28] (estimated) · text “修改资料”",
            "Declared assets: 1",
            "Property evidence: 0 verified, 1 estimated, 0 unavailable",
        ):
            self.assertIn(expected, result.stdout)
        self.assertNotIn("missing-original.svg", result.stdout)
        self.assertNotIn("media/missing.png", result.stdout)

    def test_reports_root_and_child_coordinate_bases_separately(self):
        self.bundle["coordinates"]["rootBoundsRelativeTo"] = "parent design group"
        self.bundle["coordinates"]["childBoundsRelativeTo"] = "artboard"
        self.bundle["root"]["bounds"] = [780, 407, 390, 844]
        result = self.run_summary("--layer", "101:20")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Root bounds: px · parent design group", result.stdout)
        self.assertIn("Child bounds: px · artboard", result.stdout)
        self.assertIn("[780, 407, 390, 844] · coordinates parent design group", result.stdout)

        self.bundle["root"]["coordinateSpace"] = "page canvas"
        self.bundle["root"]["children"][0]["coordinateSpace"] = "parent"
        result = self.run_summary("--layer", "101:21")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Root bounds: px · page canvas", result.stdout)
        self.assertIn("[16, 24, 110, 28] (estimated) · coordinates parent", result.stdout)
        self.assertNotIn("[780, 407, 390, 844]", result.stdout)

    def test_selects_a_subtree_and_preserves_inherited_visibility(self):
        result = self.run_summary("--layer", "101:25")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("1 total, 1 shown, 0 visible, 1 hidden", result.stdout)
        self.assertIn("Hidden child", result.stdout)
        self.assertNotIn("Hidden group", result.stdout)
        self.assertNotIn("修改资料", result.stdout)

    def test_previews_scalar_styles_and_a_bounded_bundle_resource_list(self):
        title = self.bundle["root"]["children"][0]
        title["style"] = {
            "fill": "#DD6858",
            "color": "#000000",
            "fontSize": 16,
            "fontWeight": {"value": "complex-style"},
            "borderRadius": 0,
        }
        title["evidence"].update({
            "style.fill": {"status": "estimated", "source": "screenshot"},
            "style.color": {"status": "unavailable", "source": "screenshot"},
        })
        self.bundle["assets"].extend({"resourceName": f"asset{i}"} for i in range(1, 10))
        result = self.run_summary("--layer", "101:21")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("style fill=#DD6858 (estimated), color unavailable, fontSize=16, borderRadius=0", result.stdout)
        self.assertIn("Bundle resource names: missing, asset1", result.stdout)
        self.assertIn("asset7 (first 8 asset entries)", result.stdout)
        for omitted in ("#000000", "complex-style", "asset8", "asset9"):
            self.assertNotIn(omitted, result.stdout)

    def test_rejects_missing_and_ambiguous_layer_ids(self):
        result = self.run_summary("--layer", "1:999")
        self.assertEqual(result.returncode, 2)
        self.assertIn("was not found", result.stderr)
        self.bundle["root"]["children"].append({"name": "Duplicate", "sourceLayerId": "101:21"})
        result = self.run_summary("--layer", "101:21")
        self.assertEqual(result.returncode, 2)
        self.assertIn("matches multiple", result.stderr)

    def test_bounds_node_count_depth_and_large_field_output(self):
        long_text = ("a" * 100_000) + "long-field-tail"
        root = self.bundle["root"]
        root["children"] = [
            {"name": "First", "text": long_text, "children": [{"name": "Excluded by depth"}]},
            *({"name": "Excluded by count"} for _ in range(2000)),
        ]
        self.bundle["gaps"] = [long_text] * 15
        self.bundle["source"]["artboards"] = [{"name": long_text}] * 15
        self.bundle["svg"] = {"markup": "<svg>inline source svg</svg>"}
        result = self.run_summary("--max-depth", "1", "--max-nodes", "2")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("2003 total, 2 shown", result.stdout)
        self.assertIn("1 beyond depth limit, 2000 beyond node limit", result.stdout)
        for omitted in ("Excluded by", "long-field-tail", "inline source svg"):
            self.assertNotIn(omitted, result.stdout)
        self.assertLess(len(result.stdout), 3000)

    def test_legacy_and_explicit_dsl_paths(self):
        del self.bundle["assets"]
        for use_directory in (True, False):
            with self.subTest(use_directory=use_directory):
                result = self.run_summary(filename="legacy.design.dsl.json", directory=use_directory)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("Declared assets: unspecified in DSL", result.stdout)

    def test_rejects_non_object_child(self):
        self.bundle["root"]["children"].insert(0, None)
        result = self.run_summary()
        self.assertEqual(result.returncode, 2)
        self.assertIn("Each layout node must be an object", result.stderr)
        self.assertFalse(result.stdout)


if __name__ == "__main__":
    unittest.main()
