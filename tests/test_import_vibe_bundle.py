import json
import shutil
import subprocess
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from export_vibe_artboard import selection
from import_vibe_bundle import import_bundle


class VibeImportTest(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        self.input = root / "input"
        self.output = root / "output"
        self.input.mkdir()
        (self.input / "icons").mkdir()
        (self.input / "icons" / "selected.svg").write_text("<svg/>", encoding="utf-8")
        (self.input / "icons" / "unselected.svg").write_text("<svg/>", encoding="utf-8")
        self.write("manifest.json", {
            "source": {"fileId": "12"},
            "pages": [
                {"id": "1:2", "pageId": "1:1", "json": "one.json"},
                {"id": "1:3", "pageId": "1:1", "json": "two.json"},
            ],
        })
        for identifier, path, icon in [("1:2", "one", "selected"), ("1:3", "two", "unselected")]:
            self.write(f"{path}.json", {
                "schemaVersion": "1.0",
                "artboard": {"id": identifier, "pageId": "1:1", "name": "Same name", "width": 390, "height": 844},
                "root": {"id": identifier, "children": [
                    {"id": f"{identifier}/text", "text": {"content": "label", "fontSize": 16, "inferredFontSize": True},
                     "bound": {"x": 2, "y": 3, "width": 20, "height": 16},
                     "asset": {"file": f"icons/{icon}.svg"}},
                ]},
            })

    def write(self, name, contents):
        (self.input / name).write_text(json.dumps(contents), encoding="utf-8")

    def test_exact_artboard_and_its_assets_with_estimated_font_size(self):
        import_bundle(self.input, self.output, "1:2", "1:1")
        dsl = json.loads((self.output / "design.dsl.json").read_text(encoding="utf-8"))
        self.assertEqual(dsl["root"]["sourceLayerId"], "1:2")
        self.assertEqual(dsl["root"]["bounds"], [0, 0, 390, 844])
        child = dsl["root"]["children"][0]
        self.assertEqual(child["evidence"]["style.fontSize"]["status"], "estimated")
        self.assertEqual(len(dsl["assets"]), 1)
        self.assertEqual(child["asset"], dsl["assets"][0]["path"])
        self.assertTrue((self.output / child["asset"]).is_file())
        self.assertEqual(len(list((self.output / "media").iterdir())), 1)

    def test_import_cli_uses_project_sibling_from_an_unrelated_working_directory(self):
        project = self.input.parent / "Example Project"
        project.mkdir()
        script = Path(__file__).resolve().parents[1] / "scripts/import_vibe_bundle.py"
        result = subprocess.run(
            [sys.executable, "-B", str(script), str(self.input), "--layer", "1:2", "--page", "1:1",
             "--project-root", str(project), "--region", "product-detail"],
            cwd=self.input, capture_output=True, text=True, encoding="utf-8",
        )
        expected = project.resolve().with_name("Example Project_DSL_Icon") / "product-detail"
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(Path(result.stdout.strip()), expected)
        self.assertTrue((expected / "design.dsl.json").is_file())
        self.assertTrue((expected / "切图清单.md").is_file())
        self.assertTrue((expected / "media").is_dir())

    def test_output_resolver_previews_path_and_honors_explicit_override(self):
        project = self.input.parent / "Example Project"
        project.mkdir()
        script = Path(__file__).resolve().parents[1] / "scripts/resolve_bundle_output.py"
        command = [sys.executable, "-B", str(script), "--project-root", str(project), "--region"]
        expected = project.resolve().with_name("Example Project_DSL_Icon") / "product-detail"
        for options, destination in [
            (["product-detail"], expected),
            (["product-detail", "--out", str(self.output)], self.output.resolve()),
        ]:
            with self.subTest(options=options):
                result = subprocess.run([*command, *options], cwd=self.input, capture_output=True,
                                        text=True, encoding="utf-8")
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(Path(result.stdout.strip()), destination)
                self.assertFalse(destination.exists())
        traversal = subprocess.run([*command, "../outside"], cwd=self.input, capture_output=True)
        self.assertEqual(traversal.returncode, 2)

    def test_validation_distinguishes_capture_notes_gaps_and_errors(self):
        def validate():
            return subprocess.run(
                [sys.executable, "-B", str(Path(__file__).resolve().parents[1] / "scripts/validate_bundle.py"),
                 str(self.output), "--expected-layer", "1:2"],
                capture_output=True, text=True, encoding="utf-8",
            )

        import_bundle(self.input, self.output, "1:2", "1:1")
        partial = validate()
        self.assertEqual(partial.returncode, 1, partial.stdout)
        self.assertIn("NOTE:", partial.stdout)
        self.assertIn("GAP:", partial.stdout)

        dsl_file = self.output / "design.dsl.json"
        dsl = json.loads(dsl_file.read_text(encoding="utf-8"))
        text_evidence = dsl["root"]["children"][0]["evidence"]["style.fontSize"]
        text_evidence["status"] = "verified"
        dsl_file.write_text(json.dumps(dsl), encoding="utf-8")
        valid = validate()
        self.assertEqual(valid.returncode, 0, valid.stdout)
        self.assertIn("NOTE:", valid.stdout)
        self.assertNotIn("GAP:", valid.stdout)

        (self.output / dsl["assets"][0]["path"]).unlink()
        invalid = validate()
        self.assertEqual(invalid.returncode, 2, invalid.stdout)
        self.assertIn("STATUS: invalid", invalid.stdout)

    def test_old_component_with_no_node_file_has_actionable_recovery(self):
        self.write("manifest.json", {
            "pages": [{"id": "1:2", "pageId": "1:1", "json": "one.json"}],
            "otherBoards": [{"id": "1:3", "pageId": "1:1"}],
        })
        with self.assertRaisesRegex(ValueError, "Re-export the selected artboard"):
            import_bundle(self.input, self.output, "1:3", "1:1")
        (self.input / "raw/pages").mkdir(parents=True)
        self.write("raw/pages/fixture.json", {})
        with self.assertRaisesRegex(ValueError, "mg-build-vibe.mjs --all-boards"):
            import_bundle(self.input, self.output, "1:3", "1:1")
        self.assertFalse(self.output.exists())

    @unittest.skipUnless(shutil.which("node"), "Node.js is required for the Vibe builder")
    def test_mixed_build_preserves_page_order_and_imports_component(self):
        def board(identifier, width, height, layer=None):
            layers = [{"id": identifier, "name": "Same", "t": 9, "w": width, "h": height,
                       "kids": [layer["id"]] if layer else []}]
            return {"id": identifier, "name": "Same", "w": width, "h": height, "layers": layers + ([layer] if layer else [])}

        vector = {"id": "1:4", "name": "Icon", "t": 33, "x": 4, "y": 5, "w": 12, "h": 12,
                  "pf": "M0 0h12v12z", "fills": [{"color": {"r": 0, "g": 0, "b": 0}}]}
        label = {"id": "1:5", "name": "Text", "t": 25, "x": 4, "y": 5, "w": 50, "h": 20, "txt": "Example"}
        (self.input / "raw/pages").mkdir(parents=True)
        self.write("raw/pages/fixture.json", {
            "fileId": "12", "page": {"id": "1:1", "name": "Mixed"},
            "artboards": [board("1:3", 100, 100, vector), board("1:2", 390, 844, label)],
        })
        builder = Path(__file__).resolve().parents[1] / "tools/mastergo-vibe/mg-build-vibe.mjs"
        subprocess.run(["node", str(builder), f"--out={self.input}"], check=True, capture_output=True)
        manifest = json.loads((self.input / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual([entry["id"] for entry in manifest["pages"]], ["1:2"])
        original_page_file = manifest["pages"][0]["json"]

        subprocess.run(["node", str(builder), "--all-boards", f"--out={self.input}"], check=True, capture_output=True)
        manifest = json.loads((self.input / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual([entry["id"] for entry in manifest["pages"]], ["1:2", "1:3"])
        self.assertEqual(manifest["pages"][0]["json"], original_page_file)
        import_bundle(self.input, self.output, "1:3", "1:1")
        imported = json.loads((self.output / "design.dsl.json").read_text(encoding="utf-8"))
        self.assertTrue((self.output / imported["preview"]).is_file())
        self.assertEqual(imported["root"]["children"][0]["sourceLayerId"], "1:4")
        self.assertEqual(len(imported["assets"]), 1)

        use_page = self.output.with_name("page")
        import_bundle(self.input, use_page, "1:2", "1:1")
        imported = json.loads((use_page / "design.dsl.json").read_text(encoding="utf-8"))
        evidence = imported["root"]["children"][0]["evidence"]
        for prop in ("fontSize", "fontWeight", "color", "alignHorizontal", "alignVertical", "lineHeight"):
            self.assertEqual(evidence[f"style.{prop}"]["status"], "estimated")
        self.assertEqual(evidence["style.fontFamily"]["status"], "unavailable")

    def test_wrong_page_does_not_create_an_output(self):
        with self.assertRaisesRegex(ValueError, "found 0"):
            import_bundle(self.input, self.output, "1:2", "1:9")
        self.assertFalse(self.output.exists())

    def test_mastergo_link_requires_a_page_and_artboard(self):
        link = "https://mastergo.com/file/12?page_id=1%3A1&layer_id=1%3A2"
        self.assertEqual(selection(link), ("12", "1:1", "1:2"))
        with self.assertRaisesRegex(ValueError, "layer_id"):
            selection("https://mastergo.com/file/12?page_id=1%3A1")
        self.assertEqual(selection("https://mastergo.com/file/12", require_artboard=False), ("12", "", ""))
        with self.assertRaisesRegex(ValueError, "page_id"):
            selection("https://mastergo.com/file/12?layer_id=1%3A2", require_artboard=False)
