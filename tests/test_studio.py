import base64
from dataclasses import asdict
from io import BytesIO
import json
from pathlib import Path
import tempfile
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import patch

from PIL import Image

from modules.market import DAY, MINUTE, candles, pages, required_days
from modules.orders import Inputs
from modules.server import local_server
from modules.storage import Storage


class Studio(unittest.TestCase):
    def test_saved_columns_follow_library_across_sessions(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            keys = ["symbol", "r", "notes"]
            with local_server(root / "one") as url:
                req = Request(url + "columns", json.dumps({"columns": keys}).encode(),
                              {"X-Trading-Lab": "studio"})
                with urlopen(req, timeout=5) as response:
                    self.assertEqual(response.status, 200)
            for folder, expected in (("two", []), ("one", keys)):
                with local_server(root / folder) as url:
                    self.assertEqual(json.load(urlopen(url+"snapshot", timeout=5))["columns"], expected)
            (root / "one" / "order-columns.json").write_text("invalid")
            with local_server(root / "one") as url:
                self.assertEqual(json.load(urlopen(url+"snapshot", timeout=5))["columns"], [])

    def test_desktop_round_trip(self):
        with tempfile.TemporaryDirectory() as directory:
            data = Path(directory) / "data"
            store = Storage(data)
            raw = Inputs("BTCUSDT.P", "做多", "回调挂单", "2021-01-01T00:15:00+08:00",
                         "2021-01-01T01:21:00+08:00", "111", "112.123456789", "110", "114",
                         "10", "备注", "", ("a", "b"))
            shot = BytesIO()
            Image.new("RGB", (32, 20)).save(shot, "PNG")
            original = store.save_trade(raw, images=(shot.getvalue(),))
            initial = store.csv_path.read_bytes()
            with local_server(data) as url:
                def read(path):
                    return urlopen(url + path, timeout=5).read()

                def post(path, **kw):
                    req = Request(url + path, json.dumps(kw).encode(), {"X-Trading-Lab": "studio"})
                    return json.load(urlopen(req, timeout=5))

                self.assertIn(b"studio.css", read(""))
                snap = json.loads(read("snapshot"))
                row = snap["orders"][0]
                self.assertEqual(row["entry_time"], "2021-01-01T00:15:00")
                self.assertEqual(row["inputs"]["exit_price"], raw.exit_price)
                self.assertEqual(read("image/" + original.screenshots[0]),
                                 store.screenshot_path(original.id, original.screenshots[0]).read_bytes())
                self.assertTrue(read("thumb/" + original.screenshots[0]))
                self.assertEqual(json.loads(read("market"))["series"], {"BTC-USDT-SWAP": []})
                with self.assertRaises(HTTPError) as rejected:
                    read("sync")
                self.assertEqual(rejected.exception.code, 405)
                self.assertIn("POST", json.load(rejected.exception)["error"])
                def fixture(start, end, inst):
                    self.assertEqual(inst, "BTC-USDT-SWAP")
                    return [[start, 111, 115, 109, 112]]
                with patch("modules.market.pages", fixture):
                    bars = post("sync")
                self.assertEqual(len(bars["series"]["BTC-USDT-SWAP"]), 2)  # UTC+8 spans two UTC files
                self.assertEqual(json.loads(read("market")), bars)
                self.assertEqual(json.loads(read("progress")), "")
                with patch("modules.market.pages", side_effect=OSError("offline")):
                    failure = post("sync")
                self.assertIn("offline", failure["errors"][0])
                self.assertEqual(failure["series"], bars["series"])
                self.assertEqual(json.loads(read("market")), bars)
                self.assertEqual(json.loads(read("progress")), "")
                post("journal", key=original.id, grade="A", note="review")
                self.assertEqual(store.csv_path.read_bytes(), initial)
                with self.assertRaises(HTTPError):
                    post("journal", key=original.id, note="stale")
                with self.assertRaises(HTTPError):
                    urlopen(url+"delete", b"{}")
                s = snap["settings"]
                s["rates"]["maker_fee"] = "0.012"
                post("settings", **s)
                body = dict(inputs=dict(row["inputs"], notes="new", entry_time=row["entry_time"]),
                            images=[], removed=[], id=original.id, revision=original.updated_at)
                post("save", **body)
                edited = store.list_trades()[0]
                self.assertEqual(edited.rates, original.rates)
                self.assertEqual(edited.screenshots, original.screenshots)
                self.assertEqual(edited.inputs.entry_time, raw.entry_time)
                self.assertEqual(edited.inputs.tags, raw.tags)
                with self.assertRaises(HTTPError):
                    post("save", **body)
                post("delete", id=edited.id, revision=edited.updated_at)
                self.assertEqual(store.list_trades(), [])
                post("save", inputs=asdict(raw), removed=[],
                     images=[base64.b64encode(shot.getvalue()).decode()])
                self.assertEqual(str(store.list_trades()[0].rates.maker_fee), "0.012")
                self.assertTrue(required_days(store.list_trades()))
            with self.assertRaises(OSError):
                urlopen(url, timeout=2)

    @patch("modules.market.sleep")
    def test_reject_unusable_market_responses(self, _sleep):
        for payload in (b"<!DOCTYPE html>", b"null", b'{"code":"0","data":null}'):
            with patch("modules.market.urlopen", side_effect=lambda *a, **kw: BytesIO(payload)):
                with self.assertRaisesRegex(ValueError, "OKX"):
                    list(pages(DAY, DAY+MINUTE))
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            (path / "BTC-USDT-SWAP-1m-1.json").write_text("[[86400000,1,Infinity,1,1]]")
            self.assertEqual(candles(path, [1]), [])

    def test_candle_cache_works_offline(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            fixture = [[DAY+i*MINUTE, 100, 103, 99, 101] for i in range(1440)]
            with patch("modules.market.pages", return_value=fixture) as pages:
                self.assertEqual(candles(path, [1], True), fixture)
                self.assertEqual(candles(path, [1], True), fixture)
                self.assertEqual(pages.call_count, 1)
