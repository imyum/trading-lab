import base64
from io import BytesIO
import json
from pathlib import Path
import tempfile
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4

from PIL import Image

from modules.server import local_server


class DiaryTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.data = Path(folder.name)
        self.url = self.enterContext(local_server(self.data))
        self.doc = dict(id=str(uuid4()), title="周末", body=[{"insert": "日记\n"}],
                        created_at="2026-12-10T05:02:01.050Z", updated_at="2026-12-10T05:02:01.234Z")

    def call(self, path, body=None):
        req = Request(self.url + path, json.dumps(body).encode() if body else None,
                      {"X-Trading-Lab": "studio"})
        with urlopen(req, timeout=5) as result:
            return json.load(result) if result.headers.get_content_type() == "application/json" else result.read()

    def test_timestamps_and_isolation(self):
        review = self.data / "review-v2.json"
        review.write_text('{"day":{"note":"test"}}')
        self.assertEqual(self.call("diary")["items"], [])
        self.assertFalse((self.data / "diary").exists())
        first = self.call("diary-save", self.doc)
        self.assertIn("05:02:01.050", first["created_at"])
        self.assertIn("05:02:01.234", first["updated_at"])
        doc = self.doc | {"revision": first["revision"], "updated_at": "2026-12-11T00:00:23Z"}
        self.assertEqual(self.call("diary-save", doc), first)
        doc.update(title="另一标题", created_at=doc["updated_at"])
        changed = self.call("diary-save", doc)
        self.assertEqual(first["created_at"], changed["created_at"])
        self.assertGreater(changed["updated_at"], first["updated_at"])
        self.assertEqual(self.call("diary")["items"], [changed])
        for route in ("diary-save", "diary-trash"):
            with self.assertRaises(HTTPError):
                self.call(route, doc)
        self.call("diary-trash", changed)
        self.assertFalse(self.call("diary")["items"])
        self.assertEqual(len(list((self.data / "diary/trash").glob("*.json"))), 1)
        self.assertEqual(review.read_text(), '{"day":{"note":"test"}}')

    def test_images_and_formatting(self):
        buf = BytesIO()
        Image.new("RGB", (80, 24), "green").save(buf, "JPEG")
        image = {"image": base64.b64encode(buf.getvalue()).decode()}
        src = self.call("diary-photo", image)["src"]
        self.assertEqual(src, self.call("diary-photo", image)["src"])
        self.assertTrue(self.call(src).startswith(b"\x89PNG"))
        self.doc["body"] = [{"insert": "总结", "attributes": {"bold": True}},
                            {"insert": "\n", "attributes": {"header": 2}},
                            {"insert": {"image": src}}, {"insert": "\n"}]
        first = self.call("diary-save", self.doc)
        self.assertIn("总结", first["text"])
        self.assertEqual(self.call("diary/"+first["id"])["body"], self.doc["body"])
        (self.data / "diary/bad.json").write_text("invalid")
        self.assertEqual(self.call("diary"), {"items": [first], "errors": ["bad.json"]})

    def test_invalid_documents(self):
        for op in [{"insert": {"image": "https://example.com/test.png"}}, {"retain": 2},
                   {"insert": {"image": "diary-image/../orders.csv"}}, {"insert": {"video": "x"}},
                   {"insert": "bad", "attributes": {"onclick": "bad"}}]:
            with self.assertRaises(HTTPError):
                self.call("diary-save", self.doc | {"body": [op]})
        with self.assertRaises(HTTPError):
            self.call("diary-photo", {"image": "Zm9v"})
        for path in ("diary/../settings", "diary-image/../orders.csv"):
            with self.assertRaises(HTTPError):
                self.call(path)
        self.assertFalse(self.call("diary")["items"])
