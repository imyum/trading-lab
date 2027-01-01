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
from modules.orders import Inputs, PENDING_ENTRY, Rates, Trade, zone
from modules.server import STATIC, local_server, serialize
from modules.storage import Storage


class Studio(unittest.TestCase):
    def test_calendar_uses_local_close_day(self):
        data = Inputs("BTCUSDT.P", "做多", "回调挂单", "2024-01-31T15:45:00+00:00",
                      "2024-01-31T16:00:00+00:00", "100", "120", "95", "120", "10")
        trade = Trade("sample", data, Rates(), "", "")
        utc, local = (serialize(trade, zone(tz)) for tz in ("UTC", "UTC+8"))
        self.assertEqual(utc["exit_time"], "2024-01-31T16:00:00")
        self.assertEqual(local["exit_time"], "2024-02-01T00:00:00")
        self.assertEqual(utc["exit_time_ms"], local["exit_time_ms"])

    def test_order_price_gaps(self):
        cases = [
            (Inputs(direction="做多", entry_price="100", take_profit="120.00", stop_loss="95"), ["20", "5"]),
            (Inputs(direction="做空", entry_price="0.30000001", take_profit="0.3",
                    stop_loss="0.4", entry_status=PENDING_ENTRY), ["0.00000001", "0.09999999"]),
            (Inputs(entry_price="100", take_profit="110"), ["10", None]),
            (Inputs(entry_price="100", stop_loss="95"), [None, "5"]),
            (Inputs(take_profit="110", stop_loss="90"), [None, None]),
        ]
        for inputs, expected in cases:
            with self.subTest(inputs=inputs):
                trade = Trade("sample", inputs, Rates(), "", "")
                self.assertEqual(serialize(trade, zone("UTC"))["priceGap"], expected)

    def test_desktop_assets(self):
        studio = Path(__file__).resolve().parents[1] / "studio"
        assets = {p.name for p in studio.iterdir() if p.suffix in {".js", ".css", ".ico", ".svg"}}
        self.assertEqual(set(STATIC), assets)
        with tempfile.TemporaryDirectory() as directory, local_server(Path(directory) / "data") as url:
            with urlopen(url + "trading-lab.ico", timeout=5) as response:
                self.assertEqual(response.headers.get_content_type(), "image/x-icon")
                self.assertEqual(response.read(), (studio / "trading-lab.ico").read_bytes())
        with Image.open(studio / "trading-lab.ico") as icon:
            self.assertTrue({(n, n) for n in (16, 32, 48, 256)} <= icon.ico.sizes())
            for size, _ in icon.ico.sizes():
                image = icon.ico.getimage((size, size))
                self.assertEqual(image.getchannel("A").getextrema(), (255, 255))
                self.assertEqual(image.getpixel((0, 0)), (0, 0, 0, 255))
                self.assertEqual(image.getpixel((size // 2, size // 2)), (255, 255, 255, 255))
                # The first two bars share a pixel-aligned baseline even at 16 px.
                mask = image.convert("L")
                left = mask.crop((0, 0, round(size * .39), size)).getbbox()
                middle = mask.crop((round(size * .39), 0, round(size * .61), size)).getbbox()
                right = mask.crop((round(size * .61), 0, size, size)).getbbox()
                self.assertLess(middle[1], left[1], size)
                self.assertEqual(middle[3], left[3], size)
                above_middle = (middle[1] - right[1]) / (right[3] - right[1])
                self.assertTrue(.5 <= above_middle <= .6, (size, above_middle))

    def test_splash_theme_before_snapshot(self):
        with tempfile.TemporaryDirectory() as directory:
            data = Path(directory) / "data"
            with local_server(data) as url:
                for value, light in [('{"light": true}', True), ('{"light": false}', False), ('{', False)]:
                    (data / "studio-preferences.json").write_text(value, encoding="utf8")
                    with urlopen(url, timeout=5) as response:
                        html = response.read()
                        self.assertEqual(b'<html class="light"' in html, light)
                        self.assertLess(html.index(b'src="splash.js"'), html.index(b'src="app.js"'))
                with self.assertRaises(HTTPError) as error:
                    urlopen(url + "snapshot", timeout=5)
                self.assertEqual(error.exception.code, 400)

    def test_theme_and_pagination_are_per_journal(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with local_server(root / "one") as url:
                for change in (dict(light=True, size=20), dict(sidebarCollapsed=True)):
                    request = Request(url + "preferences", json.dumps(change).encode(),
                                      {"X-Trading-Lab": "studio"})
                    with urlopen(request, timeout=5) as response:
                        self.assertEqual(response.status, 200)
            # A retired sidebar option should not be saved by the new client.
            for name, prefs in (("one", dict(light=True, size=20)), ("two", {})):
                with local_server(root / name) as url, urlopen(url + "snapshot", timeout=5) as response:
                    self.assertEqual(json.load(response)["preferences"], prefs)

    def test_column_order_is_per_library_and_validated(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            order = ["serial", "net", "symbol"]
            with local_server(root / "one") as url:
                def save(**values):
                    req = Request(url + "preferences", json.dumps(values).encode(), {"X-Trading-Lab": "studio"})
                    return json.load(urlopen(req, timeout=5))
                save(size=20)
                self.assertEqual(save(columnOrder=order)["size"], 20)
                for bad in (None, ["x", "x"], ["x-y"], [1], ["x"*65], ["x"+str(i) for i in range(101)]):
                    with self.assertRaises(HTTPError):
                        save(columnOrder=bad)
            for name, expected in (("one", order), ("two", [])):
                with local_server(root / name) as url:
                    prefs = json.load(urlopen(url+"snapshot", timeout=5))["preferences"]
                    self.assertEqual(prefs.get("columnOrder", []), expected)

    def test_saved_columns_follow_library_across_sessions(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            keys = ["symbol", "r", "grade", "mistake"]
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
                source = store.screenshot_path(original.id, original.screenshots[0])
                self.assertEqual(read("image/" + original.screenshots[0]), source.read_bytes())
                thumb = "thumb/" + original.screenshots[0]
                with patch.object(Image, "open", wraps=Image.open) as decode:
                    first = read(thumb)
                    self.assertEqual(read(thumb), first)
                    self.assertEqual(decode.call_count, 1)
                Image.new("RGB", (40, 20), "blue").save(source, "PNG")
                self.assertNotEqual(read(thumb), first)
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
                review = dict(tags=["甲", "乙"], grade="A · 按计划", mistake="过早离场", note="review")
                saved = post("journal", id=original.id, revision=original.updated_at, inputs=review)
                row = json.loads(read("snapshot"))["orders"][0]
                self.assertEqual(row["inputs"], dict(snap["orders"][0]["inputs"], **review))
                self.assertEqual(row["updated_at"], saved["revision"])
                self.assertFalse((data / "review-v2.json").exists())
                with self.assertRaises(HTTPError):
                    post("journal", id=original.id, revision=original.updated_at, inputs=review)
                with self.assertRaises(HTTPError):
                    urlopen(url+"delete", b"{}")
                s = snap["settings"]
                s["rates"]["maker_fee"] = "0.012"
                post("settings", **s)
                body = dict(inputs=dict(row["inputs"], note="new", entry_time=row["entry_time"]),
                            images=[], removed=[], id=original.id, revision=row["updated_at"])
                post("save", **body)
                edited = store.list_trades()[0]
                self.assertEqual(edited.rates, original.rates)
                self.assertEqual(edited.screenshots, original.screenshots)
                self.assertEqual(edited.inputs.entry_time, raw.entry_time)
                self.assertEqual(edited.inputs.tags, ("甲", "乙"))
                self.assertEqual(edited.inputs.note, "new")
                self.assertEqual(edited.inputs.grade, review["grade"])
                with self.assertRaises(HTTPError):
                    post("save", **body)
                post("delete", id=edited.id, revision=edited.updated_at)
                self.assertEqual(store.list_trades(), [])
                with self.assertRaises(HTTPError) as rejected:
                    read(thumb)
                self.assertIn("图片未关联", json.load(rejected.exception)["error"])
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
