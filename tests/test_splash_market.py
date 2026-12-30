from io import BytesIO
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from urllib.request import urlopen

from modules.server import Journal, initial_html, local_server
from modules.splash_market import HOUR, LIMIT, MAX_AGE, SplashMarket, normalize_market


def candles(count=LIMIT, end=LIMIT):
    return [[str(i * HOUR), "10", "11", "8", "9", "0", "0", "0", "0" if i == end else "1"]
            for i in range(end, end - count, -1)]


def response(data):
    return BytesIO(json.dumps({"code": "0", "data": data}).encode())


class StartupMarket(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.cache = self.root / ".market-cache"
        self.market = SplashMarket(self.cache)
        self.path = self.market.root / "OKX-BTC-USDT-SWAP-1H.csv"

    def test_sources_and_symbols(self):
        for value, symbol in [("BTC", "BTC-USDT-SWAP"), ("okx:SOLUSDT.P", "SOL-USDT-SWAP"),
                              (" btc-usdt ", "BTC-USDT"), ("ETHUSDT", "ETH-USDT"),
                              ("OKX:ETH-USD-SWAP", "ETH-USD-SWAP")]:
            config = normalize_market(dict(provider="OKX", symbol=value))
            self.assertEqual(config, dict(provider="OKX", symbol=symbol))
        for value in (None, 1, [], "", "BTC:BTC", "BTC&a=1", "https://example.org", "BINANCE:BTCUSDT.P"):
            with self.assertRaises(ValueError):
                normalize_market(dict(provider="OKX", symbol=value))
        with patch("modules.splash_market.urlopen") as fetch:
            self.assertEqual(self.market.quote({"splashMarket": {"provider": "other", "symbol": "BTC"}})["bars"], [])
            fetch.assert_not_called()

    def test_first_request_with_ema_warmup_and_current_hour(self):
        with local_server(self.root / "data") as base:
            with patch("modules.splash_market.urlopen", return_value=response(candles())) as fetch:
                with urlopen(base + "splash-cache", timeout=5) as result:
                    self.assertEqual(json.load(result), dict(bars=[], source="sample", stale=True))
                fetch.assert_not_called()
                with urlopen(base + "splash-market", timeout=5) as result:
                    quote = json.load(result)
                    self.assertEqual(quote["source"], "live")
                    bars = quote["bars"]
                    self.assertEqual(result.headers["Cache-Control"], "no-store")
                for endpoint in ("splash-cache", "splash-market"):
                    with urlopen(base + endpoint, timeout=5) as result:
                        self.assertEqual(json.load(result), dict(bars=bars, source="cache", stale=False))
                fetch.assert_called_once()
            request = urlsplit(fetch.call_args.args[0].full_url)
            self.assertEqual(request.hostname, "openapi.okx.com")
            self.assertEqual(request.path, "/api/v5/market/candles")
            self.assertEqual(parse_qs(request.query), {"instId": ["BTC-USDT-SWAP"], "bar": ["1H"], "limit": ["160"]})
            self.assertLessEqual(fetch.call_args.kwargs["timeout"], 4)
            self.assertEqual(len(bars), LIMIT)
            self.assertEqual(bars[0], [HOUR, 10, 11, 8, 9])
            self.assertEqual(bars[-1][0], LIMIT * HOUR)
            self.assertEqual(len(self.path.read_text("ascii").splitlines()), LIMIT + 1)
            self.assertFalse(list(self.cache.glob("*.json")))

    def seed(self):
        with patch("modules.splash_market.urlopen", return_value=response(candles())):
            bars = self.market.quote({})["bars"]
        stamp = LIMIT * HOUR // 1000
        os.utime(self.path, (stamp, stamp))
        return bars

    def test_restart_uses_twelve_hours_then_replaces_open_hour_with_small_batch(self):
        bars = self.seed()
        restarted = SplashMarket(self.cache)
        boundary = LIMIT * HOUR // 1000 + MAX_AGE
        update = candles(14, LIMIT + 12)
        update[-2][4] = "10.75"
        with patch("modules.splash_market.urlopen", return_value=response(update)) as fetch:
            with patch("modules.splash_market.time", return_value=boundary - 1):
                self.assertEqual(restarted.quote({}), dict(bars=bars, source="cache", stale=False))
            with patch("modules.splash_market.time", return_value=boundary):
                self.assertEqual(restarted.quote({}, cached_only=True), dict(bars=bars, source="cache", stale=True))
                fetch.assert_not_called()
                newer = restarted.quote({})
            fetch.assert_called_once()
            self.assertEqual(parse_qs(urlsplit(fetch.call_args.args[0].full_url).query)["limit"], ["14"])
        self.assertEqual(newer["source"], "live")
        updated = newer["bars"]
        self.assertEqual(len(updated), LIMIT)
        self.assertEqual(updated[:-13], bars[12:-1])
        self.assertEqual(updated[-13], [LIMIT * HOUR, 10, 11, 8, 10.75])
        self.assertEqual(updated[-1][0], (LIMIT + 12) * HOUR)
        self.assertEqual(restarted.quote({}, cached_only=True)["bars"], updated)

    def test_stale_cache_survives_network_failure_or_bad_increment(self):
        before = self.seed()
        original = self.path.read_bytes()
        with patch("modules.splash_market.time", return_value=(LIMIT + 12) * HOUR // 1000):
            for payload in (TimeoutError(), response(candles(3, LIMIT + 12)), response(candles(14, LIMIT - 1)),
                            response(candles(2, LIMIT + 12) + candles(2, LIMIT))):
                with patch("modules.splash_market.urlopen", side_effect=[payload]):
                    self.assertEqual(self.market.quote({}), dict(bars=before, source="cache", stale=True))
                self.assertEqual(self.path.read_bytes(), original)

    def test_long_gap_refills_window_and_write_failure_keeps_previous_snapshot(self):
        self.seed()
        previous = self.path.read_bytes()
        with patch("modules.splash_market.urlopen", return_value=response(candles(LIMIT, LIMIT * 3))) as fetch:
            with patch("modules.splash_market.atomic_write", side_effect=OSError("disk full")):
                fresh = self.market.quote({})
        self.assertEqual(parse_qs(urlsplit(fetch.call_args.args[0].full_url).query)["limit"], ["160"])
        self.assertEqual(fresh["source"], "live")
        self.assertEqual(fresh["bars"][0][0], (LIMIT * 2 + 1) * HOUR)
        self.assertEqual(self.path.read_bytes(), previous)

    def test_corrupt_snapshot_and_switching_instruments_never_mix_prices(self):
        spot = {"splashMarket": dict(provider="OKX", symbol="BTC-USDT")}
        with patch("modules.splash_market.urlopen", return_value=response(candles())):
            self.market.quote({})
        self.assertEqual(self.market.quote(spot, cached_only=True)["bars"], [])
        with patch("modules.splash_market.urlopen", return_value=response(candles(60))):
            self.assertEqual(self.market.quote(spot)["source"], "live")
        self.path.write_bytes(self.path.read_bytes().replace(b"10.0", b"nan", 1))
        with patch("modules.splash_market.urlopen", side_effect=TimeoutError()):
            self.assertEqual(self.market.quote({})["source"], "sample")
            self.assertEqual(len(self.market.quote(spot)["bars"]), 60)

    def test_failure_or_invalid_hour_keeps_local_animation(self):
        for payload in (TimeoutError(), BytesIO(b"<html>"), BytesIO(b'{"code":"503"}'),
                        response(candles(59)), response(candles()[:-2] + candles(1)),
                        response(candles() + [None])):
            with patch("modules.splash_market.urlopen", side_effect=[payload]):
                self.assertEqual(self.market.quote({})["bars"], [])
        for i, invalid in [(0, "5"), (0, str(HOUR)), (1, "NaN"), (2, "8"), (3, "-1"), (4, "inf")]:
            rows = candles()
            rows[0][i] = invalid
            with patch("modules.splash_market.urlopen", return_value=response(rows)):
                self.assertEqual(self.market.quote({})["bars"], [])

    def test_appearance_is_local_and_applied_on_the_first_frame(self):
        with TemporaryDirectory() as directory:
            journal = Journal(Path(directory))
            settings = journal.snapshot()["settings"]
            journal.update("preferences", dict(light=True, chartMode=15))
            journal.update("preferences", dict(riseColor="#FE1234", fallColor="#00bb44", replayAt="挂单",
                           splashMarket=dict(provider="OKX", symbol="ETHUSDT.P")))
            prefs = Journal(Path(directory)).preferences()
            self.assertEqual(prefs, dict(light=True, chartMode=15, riseColor="#fe1234", fallColor="#00bb44",
                             splashMarket=dict(provider="OKX", symbol="ETH-USDT-SWAP")))
            self.assertIn(b'<html class="light" style="--rise:#fe1234;--fall:#00bb44"', initial_html(prefs))
            self.assertNotIn(b"bad-content", initial_html(dict(riseColor='#fff" bad-content="')))
            self.assertEqual(journal.snapshot()["settings"], settings)
            with patch("modules.splash_market.urlopen", return_value=response(candles(60))) as fetch:
                self.assertEqual(len(self.market.quote(prefs)["bars"]), 60)
                self.assertIn("instId=ETH-USDT-SWAP", fetch.call_args.args[0].full_url)
            for bad in [None, "red", "#ffaa", "#ff0000;", {}, "#123456\n"]:
                with self.assertRaises(ValueError):
                    journal.update("preferences", dict(riseColor=bad))
            self.assertEqual(journal.preferences(), prefs)

    def test_combined_save_validates_both_groups_and_rolls_back(self):
        with TemporaryDirectory() as directory:
            journal = Journal(Path(directory))
            before = journal.snapshot()["settings"]
            changes = dict(before, default_symbol="SOLUSDT.P", appearance={"riseColor": "#113355"})
            for bad in (dict(appearance={"splashMarket": {}}), dict(time_zone="invalid")):
                with self.assertRaises(ValueError):
                    journal.update("settings", changes | bad)
                self.assertEqual(journal.snapshot()["settings"], before)
                self.assertEqual(journal.preferences(), {})
            with patch("modules.server.atomic_write", side_effect=OSError("disk full")):
                with self.assertRaises(OSError):
                    journal.update("settings", changes)
            self.assertEqual(journal.snapshot()["settings"], before)
            journal.update("settings", changes)
            self.assertEqual(journal.snapshot()["settings"]["default_symbol"], "SOLUSDT.P")
            self.assertEqual(journal.preferences()["riseColor"], "#113355")
