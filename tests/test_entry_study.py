"""End-to-end checks using only a generated journal and a generated market."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from entry_fixture import INST, START, TZ, iso, seed
from modules.entry_features import order_features
from modules.entry_study import period_for, study_periods
from modules.market import DAY, MINUTE, candles
from modules.orders import Inputs, Rates, Trade
from modules.server import Journal


class EntryStudyTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = seed(Path(temp.name) / "data")
        self.j = Journal(self.root)
        guard = patch("modules.market.pages", side_effect=AssertionError("unexpected remote request"))
        guard.start()
        self.addCleanup(guard.stop)

    def request(self, op, **params):
        return self.j.update("entry-study", dict(op=op, **params))

    def freeze(self, fit, i=0):
        return self.request("verify", inst=INST, token=fit["token"], index=i)

    def test_scan_and_linked_decisions_do_not_rewrite_wallet(self):
        before = self.j.snapshot()["wallet"]
        data = self.request("scan")
        rows = data["rows"]
        self.assertEqual(Counter(r["group"] for r in rows),
                         dict(A=8, B1=2, B2=1, B3=2, SL=11, HOLD=6, UNCERTAIN=1, EXCLUDED=1))
        self.assertEqual(sum(r["earlyLoss"] for r in rows), 6)
        self.assertEqual(sum(r["saved"] for r in rows), 4)
        self.assertFalse(data["needsSync"])
        sample = next(r for r in rows if r["group"] == "B3")
        self.assertEqual(sample["decisions"][0]["source"], "当时记录")
        self.assertEqual(sample["touch"] - sample["exit"], 96 * MINUTE)
        chart = self.request("chart", order=sample["id"])
        self.assertEqual(chart["bars"][-1][0], sample["touch"])
        self.assertEqual(chart["outcome"]["group"], "B3")
        self.assertEqual(self.request("sync")["days"], 0)
        with patch.object(self.j.research.db, "index", side_effect=ValueError("暂时无法读取")):
            partial = self.request("scan")
            self.assertIn("暂时无法读取", partial["warning"])
            self.assertTrue(partial["rows"][0]["decisionsUnavailable"])
        self.assertEqual(self.j.snapshot()["wallet"], before)

    def test_frozen_proof_restart_concurrent_deduplication_and_overlap(self):
        fit = self.request("fit", inst=INST)
        self.assertEqual((fit["n"], fit["trainDays"], fit["testDays"]), (21, 7, 3))
        self.assertEqual(fit["candidates"][0]["n"], 13)
        with ThreadPoolExecutor(max_workers=2) as pool:
            reports = list(pool.map(self.freeze, [fit, fit]))
        self.assertEqual(len({x["id"] for x in reports}), 1)
        self.assertEqual(sum(bool(x.get("reused")) for x in reports), 1)
        r = reports[0]
        self.assertEqual((r["main"]["n"], r["repeated"]), (7, 0))
        self.assertNotIn("trace", r)
        self.assertNotIn("evidence", r)
        again = self.freeze(fit, 1)
        self.assertEqual(again["repeated"], 1)
        self.j = Journal(self.root)
        self.assertEqual(self.freeze(fit)["id"], r["id"])
        self.assertEqual(len(self.request("history")), 2)
        ev = self.request("report-evidence", id=r["id"])["rows"]
        self.assertEqual(len(ev), 13)
        self.assertNotIn("grade", ev[0]["inputs"])
        self.assertTrue(all(item["touch"] < fit["cut"] for item in ev))
        old = self.request("report-chart", id=r["id"], index=0)
        self.assertEqual(old["bars"][-1][0], old["row"]["end"])
        day = old["row"]["end"] // DAY
        file = self.j.cache / f"{INST}-1m-{day}.json"
        file.write_text("[]", "utf-8")
        self.assertEqual(old, self.request("report-chart", id=r["id"], index=0))
        self.assertEqual(fit["token"], self.request("fit", inst=INST)["token"])
        self.assertEqual(self.freeze(fit)["repeated"], 2)

    def test_changed_risk_rejects_stale_fit_but_review_text_and_grades_are_inert(self):
        fit = self.request("fit", inst=INST)
        uid = fit["candidates"][0]["ids"][0]
        saved = self.freeze(fit)
        original = next(x for x in self.j.store.list_trades() if x.id == uid)
        revised = self.j.store.save_trade(replace(original.inputs, grade="C", note="仅事后意见"), original=original)
        self.assertEqual(self.request("fit", inst=INST)["token"], fit["token"])
        self.j.store.save_trade(replace(revised.inputs, risk="23"), original=revised)
        with self.assertRaisesRegex(ValueError, "重新提炼"):
            self.freeze(fit)
        frozen = self.request("report-evidence", id=saved["id"])["rows"]
        self.assertEqual(next(x for x in frozen if x["id"] == uid)["inputs"]["risk"], original.inputs.risk)
        self.assertEqual(len(self.request("history")), 1)

    def test_incomplete_cache_retry_and_read_only_failure(self):
        day = (START + DAY) // DAY
        file = self.j.cache / f"{INST}-1m-{day}.json"
        bars = json.loads(file.read_text("utf-8"))
        missing = bars.pop(60)
        file.write_text(json.dumps(bars), "utf-8")
        with patch("modules.market.pages", side_effect=OSError("offline")):
            first = self.request("sync", inst=INST)
        self.assertTrue(first["errors"])
        self.assertFalse(first["changed"])
        self.assertFalse(self.j.sync_lock.locked())
        with patch("modules.market.pages", return_value=[missing]) as get:
            retry = self.request("sync", inst=INST)
        self.assertTrue(retry["changed"])
        get.assert_called_once_with(missing[0], missing[0] + MINUTE, INST)
        self.assertEqual(self.request("fit", inst=INST)["present"], 7 * 1440)
        bars[-1][3] = -10
        corrupt = json.dumps(bars)
        file.write_text(corrupt, "utf-8")
        self.assertEqual(candles(self.j.cache, [day], inst=INST)[0], bars[0])
        self.assertIn("保留原文件", self.request("sync", inst=INST)["errors"][0])
        self.assertEqual(file.read_text("utf-8"), corrupt)

    def test_no_forged_hours_period_or_freeze_and_no_partial_report_on_failure(self):
        for request in [dict(op="scan", hours=1), dict(op="fit", inst=INST, period=-5),
                        dict(op="verify", inst=INST, index=0, token="fake"), dict(op="periods")]:
            with self.assertRaises(ValueError):
                self.j.update("entry-study", request)
        fit = self.request("fit", inst=INST)
        with patch("modules.research_store.zlib.compress", side_effect=OSError("disk")):
            with self.assertRaises(OSError):
                self.freeze(fit)
        self.assertFalse(self.request("history"))
        self.assertEqual(self.freeze(fit)["repeated"], 0)


class StudyDatesAndPlacement(TestCase):
    def test_local_midnight_periods_are_disjoint_and_skip_empty_years(self):
        def order(i):
            return Trade(str(i), Inputs(entry_time=iso(START + i * DAY)), Rates(), "", "")
        data = [order(i) for i in [-900, -180, -179, 0, 1, 2]]
        chunks = study_periods(data, TZ, START + DAY + 5 * MINUTE)
        self.assertEqual([c["count"] for c in chunks], [2, 1, 1])
        self.assertEqual(chunks[0], dict(start=START - 179 * DAY, end=START + DAY, count=2))
        self.assertEqual(period_for({}, chunks), chunks[0])
        self.assertEqual(period_for(dict(period=chunks[-1]["start"]), chunks), chunks[-1])
        self.assertTrue(all(a["start"] >= b["end"] for a, b in zip(chunks, chunks[1:])))

    def test_directional_placement_excludes_current_minute(self):
        bars = {t: [t, 100, 102, 98, 100] for t in range(START - 240 * MINUTE, START, MINUTE)}
        before = order_features(bars, START, 1, "99")
        self.assertIn("挂单 · 入场价在 60 分钟区间逆向的 1/4 内", before)
        bars[START] = [START, 100, 880, 1, 881]
        self.assertEqual(before, order_features(bars, START + 59000, 1, "99"))
        self.assertIn("挂单 · 入场价较上一分钟收盘价回调", order_features(bars, START, -1, "101"))
        self.assertIn("挂单 · 入场价在前 60 分钟区间外", order_features(bars, START, 1, "103"))
        del bars[START - MINUTE]
        self.assertIsNone(order_features(bars, START, 1, "99"))
