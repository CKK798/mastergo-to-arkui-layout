import json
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

    def test_wrong_page_does_not_create_an_output(self):
        with self.assertRaisesRegex(ValueError, "found 0"):
            import_bundle(self.input, self.output, "1:2", "1:9")
        self.assertFalse(self.output.exists())

    def test_mastergo_link_requires_a_page_and_artboard(self):
        link = "https://mastergo.com/file/12?page_id=1%3A1&layer_id=1%3A2"
        self.assertEqual(selection(link), ("12", "1:1", "1:2"))
        with self.assertRaisesRegex(ValueError, "layer_id"):
            selection("https://mastergo.com/file/12?page_id=1%3A1")
