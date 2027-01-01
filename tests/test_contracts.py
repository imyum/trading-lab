from datetime import datetime
from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from modules.contracts import DEFAULT, instrument
from modules.market import DAY, MINUTE
from modules.orders import Inputs
from modules.server import Journal


class ContractTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.j = Journal(Path(tmp.name) / "data")

    def order(self, name, start="23:55", end="00:01"):
        self.j.store.save_trade(Inputs(name, "做多", "回调挂单",
            f"2026-01-31T{start}:00+08:00", f"2026-02-01T{end}:00+08:00",
            "100", "102", "99", "102", "5"))

    def test_registry(self):
        self.assertEqual(len(DEFAULT), 10)
        self.assertEqual(self.j.snapshot()["watchlistUrl"], "")
        with patch("modules.server.fetch_watchlist") as fetch, self.assertRaisesRegex(ValueError, "先设置"):
            self.j.update("sync-watchlist", {})
        fetch.assert_not_called()
        for code in DEFAULT:
            inst = code + "-USDT-SWAP"
            for value in [code + "usdt.p", "OKX:" + code + "USDT.P", inst]:
                self.assertEqual(instrument(value, DEFAULT), inst)
        for value in ["BINANCE:BTCUSDT.P", "ETHUSDT", "../BTC-USDT-SWAP"]:
            self.assertIsNone(instrument(value, DEFAULT))
        self.order("DOGEUSDT.P")
        self.assertFalse(self.j.snapshot()["days"])
        self.j.update("contracts", dict(code="DOGEUSDT.P", group="加密"))
        self.assertEqual(len(Journal(self.j.store.root).snapshot()["days"]), 2)
        for code in ["BTC", "DOGE"]:
            with self.assertRaises(ValueError):
                self.j.update("contracts", dict(code=code, remove=True))
        with self.assertRaises(ValueError):
            self.j.update("contracts", dict(code="../BAD", group="加密"))

    @staticmethod
    def page(symbols, **options):
        item = {"id": 12345, "shared": True, "symbols": symbols, **options}
        return BytesIO(('<script>init=' + json.dumps({"list": item}) + ';</script>').encode())

    def test_sync_merges_legacy_manual_orders_and_remote_groups(self):
        path = self.j.store.root / "contracts.json"
        path.write_text(json.dumps({**DEFAULT, "DOGE": "加密"}), "utf8")
        self.order("OKX:ETHUSDT.P")
        self.order("SUI-USDT-SWAP")
        self.order("arbUSDT")
        symbols = ["###美股", "OKX:TSLAUSDT.P", "OKX:TSLAUSDT.P", "OKX:SOLUSDT.P",
                   "BINANCE:BTCUSDT.P", "###大宗", "OKX:XAUUSDT.P", "###新组", "OKX:NEWUSDT.P"]
        with patch("modules.contracts.urlopen", return_value=self.page(symbols)):
            result = self.j.update("sync-watchlist", {"url":"https://tradingview.com/watchlists/12345/"})
        self.assertEqual(result["added"], ["TSLA", "NEW"])
        self.assertEqual(result["skipped"], 1)
        self.assertEqual(result["moved"], ["SOL"])
        self.assertIn("BNB", result["removed"])
        self.assertCountEqual(result["kept"], ["BTC", "ETH", "SUI", "ARB", "DOGE"])
        actual = Journal(self.j.store.root).snapshot()["contracts"]
        self.assertEqual(actual["TSLA"], "美股")
        self.assertEqual(actual["NEW"], "新组")
        self.assertEqual(actual["DOGE"], "加密")
        with patch("modules.contracts.urlopen", return_value=self.page(symbols)):
            again = self.j.update("sync-watchlist", {})
        for key in ("added", "removed", "moved"):
            self.assertEqual(again[key], [])

    def test_unavailable_or_invalid_list_never_overwrites_local_data(self):
        self.j.update("contracts", dict(code="DOGE", group="加密"))
        path = self.j.store.root / "contracts.json"
        before = path.read_bytes()
        symbols = ["OKX:SOLUSDT.P"]
        for response in [BytesIO(b"<html>not available"), self.page(symbols, id=123),
                         self.page(symbols, shared=False), self.page([]), self.page(["NASDAQ:NVDA"]),
                         self.page([None]), TimeoutError("timeout")]:
            with patch("modules.contracts.urlopen", side_effect=[response]), self.assertRaises(ValueError):
                self.j.update("sync-watchlist", {"url":"https://tradingview.com/watchlists/12345/"})
            self.assertEqual(path.read_bytes(), before)

    def test_order_added_during_download_is_protected(self):
        def download(list_id):
            self.order("solusdt.p")
            with self.assertRaisesRegex(ValueError, "正在同步"):
                self.j.update("sync-watchlist", {})
            return {"BTC": "加密"}, 0
        with patch("modules.server.fetch_watchlist", side_effect=download):
            self.assertIn("SOL", self.j.update("sync-watchlist", {"url":"https://tradingview.com/watchlists/12345/"})["kept"])

    def test_configured_url_and_custom_sections_are_atomic(self):
        url = "https://www.tradingview.com/watchlists/98765/?share=1"
        symbols = ["###能源 & 金属", "OKX:XAUUSDT.P", "###超短线", "OKX:SOLUSDT.P"]
        settings = self.j.snapshot()["settings"]
        settings["default_symbol"] = "SUIUSDT.P"
        self.j.update("settings", settings)
        with patch("modules.contracts.urlopen", return_value=self.page(symbols, id=98765)) as fetch:
            self.j.update("sync-watchlist", {"url": url})
        self.assertEqual(fetch.call_args.args[0].full_url, "https://cn.tradingview.com/watchlists/98765/")
        with self.assertRaises(ValueError):
            self.j.update("contracts", {"code": "SUI", "remove": True})
        self.j.update("contracts", {"code": "XAG", "group": "能源 & 金属"})
        snapshot = Journal(self.j.store.root).snapshot()
        self.assertTrue(snapshot["watchlistUrl"].endswith("/98765/"))
        self.assertEqual(snapshot["contracts"], {"XAU":"能源 & 金属", "SOL":"超短线", "BTC":"加密",
                                                  "SUI":"加密", "XAG":"能源 & 金属"})
        path = self.j.store.root / "contracts.json"
        before = path.read_bytes()
        with patch("modules.contracts.urlopen") as fetch:
            for bad in ("https://cn.tradingview.com/chart/123/", "https://tradingview.com.evil/watchlists/12",
                        "https://cn.tradingview.com@localhost/watchlists/12/", "", None):
                with self.assertRaises(ValueError):
                    self.j.update("sync-watchlist", {"url":bad})
            fetch.assert_not_called()
        with patch("modules.contracts.urlopen", return_value=self.page(symbols, id=98765)):
            with self.assertRaises(ValueError):
                self.j.update("sync-watchlist", {"url":"https://tradingview.com/watchlists/567/"})
        self.assertEqual(before, path.read_bytes())
        with patch("modules.contracts.urlopen", return_value=self.page(symbols, id=98765)):
            self.j.update("sync-watchlist", {})

    def test_automatic_sync_only_fetches_requested_order_days(self):
        self.order("BTCUSDT.P")
        self.order("ETHUSDT.P")
        inst, start = self.j.snapshot()["days"][0]
        def prices(a, b, code):
            self.assertEqual(code, inst)
            self.assertTrue(start <= a < b <= start + DAY)
            return [[t, 100, 101, 99, 100] for t in range(a, b, MINUTE)]
        body = {"days": [[inst, start], [inst, start], [inst, start - DAY]]}
        with patch("modules.market.pages", side_effect=prices) as fetch:
            result = self.j.update("sync", body)
            self.assertEqual(len(result["series"][inst]), 1440)
            self.assertEqual(result["series"]["ETH-USDT-SWAP"], [])
            fetch.reset_mock()
            self.assertEqual(self.j.update("sync", body), result)
            fetch.assert_not_called()
        # Automatic refresh does not even read other contracts or adjacent days.
        with patch("modules.server.candles", return_value=[]) as read:
            delta = self.j.update("sync", dict(body, partial=True))
            read.assert_called_once()
            self.assertEqual(read.call_args.args[-2:], (inst, (start, start + DAY)))
            self.assertEqual(delta, {"series": {inst: []}, "days": [(inst, start)], "errors": []})
        with self.assertRaises(ValueError):
            self.j.update("sync", {"days": [None]})

    def test_local_day_cache_and_isolation(self):
        self.order("ETHUSDT.P")
        self.order("OKX:ETHUSDT.P")
        self.order("BTC-USDT-SWAP")
        self.assertEqual(len(self.j.snapshot()["days"]), 4)
        def prices(start, end, inst):
            p = 100 if inst.startswith("BTC-") else 200
            return [[t, p, p, p, p] for t in range(start, end, MINUTE)]
        with patch("modules.market.pages", side_effect=prices):
            output = self.j.market(True)
        self.assertEqual(output["errors"], [])
        start = int(datetime.fromisoformat("2026-01-31T00:00:00+08:00").timestamp()*1000)
        for inst, price in [("BTC-USDT-SWAP", 100), ("ETH-USDT-SWAP", 200)]:
            rows = output["series"][inst]
            self.assertEqual([r[0] for r in rows], list(range(start, start+2*DAY, MINUTE)))
            self.assertEqual({r[1] for r in rows}, {price})
        with patch("modules.market.pages") as fetch:
            self.assertEqual(self.j.market(True), output)
            fetch.assert_not_called()
        self.assertEqual(self.j.market(), output)
