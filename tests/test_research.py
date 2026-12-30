"""The exercise may only use information available at the time of each decision."""
from dataclasses import replace
from decimal import Decimal
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from research_fixture import INST, START, TZ, iso, synthetic
from modules import learning as learning
from modules import strategies as model
from modules.market import DAY, MINUTE
from modules.orders import Rates, zone
from modules.contracts import DEFAULT
from modules.research import day
from modules.server import Journal, encode


class PointInTime(TestCase):
    def setUp(self):
        self.bars = {t: [t, 100, 101, 99, 100.5] for t in range(-300 * MINUTE, 20 * MINUTE, MINUTE)}

    def test_future_and_gaps(self):
        previous = learning.features(self.bars, 0)
        self.assertEqual(previous, (.25, .5) * 4)
        chart = learning.blind_chart(self.bars, 0)
        self.bars[0] = [0, 12345, 99999, 1, 2]
        self.assertEqual(learning.features(self.bars, 0), previous)
        self.assertEqual(learning.blind_chart(self.bars, 0), chart)
        self.assertEqual(chart["60"][-1][4], 0)
        self.assertEqual(chart["1"][-1][0], 0)
        del self.bars[-12 * MINUTE]
        self.assertFalse(learning.features(self.bars, 0))
        self.assertIsNone(model.signal(self.bars, 0, model.DEFAULTS))

    def test_same_minute_is_stop_and_exact_fees(self):
        p = dict(model.DEFAULTS, stop="1", target="1")
        result = model.simulate(self.bars, 0, MINUTE, p, Rates())
        self.assertEqual(result["ambiguous"], 1)
        self.assertEqual(result["rows"][0]["reason"], "止损")
        self.assertEqual(result["total"], Decimal("-1.1393"))
        self.assertEqual(result["double"], Decimal("-1.2786"))
        self.assertEqual(result["drawdown"], Decimal("1.1393"))

    def test_entry_bar_and_gap_policy(self):
        p = dict(model.DEFAULTS, stop="1", target="1", method="回调挂单", pullback="0.5")
        self.bars[0] = [0, 100.5, 102, 99.8, 100]
        self.bars[MINUTE] = [MINUTE, 98, 101, 97, 99]
        row, after = model.path(self.bars, 0, 2 * MINUTE, 1, p)
        self.assertTrue(row["ambiguous"])
        self.assertEqual(row["reason"], "跳空止损")
        self.assertEqual(row["exit"], 98)
        self.assertEqual(after, 2 * MINUTE)
        del self.bars[MINUTE]
        self.assertEqual(model.path(self.bars, 0, 2 * MINUTE, 1, p)[0], "broken")
        self.assertEqual(model.path(self.bars, 0, MINUTE, 1, p)[0], "unfinished")
        self.assertEqual(model.path(self.bars, 0, 2 * MINUTE, 1, dict(p, pullback="9", wait=1))[0], "unfilled")

    def test_validated_parameters(self):
        for change in (dict(level="NaN"), dict(confirm=-1), dict(startHour=21, endHour=4),
                       dict(every=True), dict(reverse=1), dict(stop="25", target="4"), dict(hold=0)):
            with self.assertRaises(ValueError):
                model.params(dict(model.DEFAULTS, **change))
        self.assertEqual(day("2024-02-01", zone("UTC+05:30")) - START, 150 * MINUTE)

    def test_average_and_wicks_only_from_completed_bars(self):
        values = learning.context(self.bars,0,5,shapes=True)
        self.assertEqual(values,(.25,.5,0,.25))
        self.assertEqual(model.signal(self.bars,0,dict(model.DEFAULTS,family="影线差")),1)
        self.assertEqual(model.signal(self.bars,0,dict(model.DEFAULTS,family="均线偏离")),0)
        self.bars[-MINUTE][-1] = 99.5
        self.assertEqual(model.signal(self.bars,0,dict(model.DEFAULTS,family="均线偏离")),-1)

    def test_stops_use_only_completed_trades(self):
        p = dict(model.DEFAULTS, stop="1", target="1", every=1, dayStop="2")
        result = model.simulate(self.bars, 0, 11 * MINUTE, p, Rates())
        self.assertEqual(result["n"], 2)
        self.assertEqual(result["stopped"], 9)
        self.assertEqual(result["total"], Decimal("-2.2786"))
        cap = model.simulate(self.bars, 0, 11 * MINUTE, dict(p,dailyLimit=1), Rates())
        delta = model.compare_entries(cap, result)
        self.assertEqual((delta["both"], delta["missed"]["n"],delta["extra"]["n"]), (1, 1, 0))
        self.assertEqual(delta["missed"]["total"], Decimal("-1.1393"))

    def test_exact_baseline_and_gap_count(self):
        self.assertEqual(model.coverage(self.bars,0,21*MINUTE),
                         dict(expected=21,present=20,missing=[dict(time=0,count=1)],warmup=0))
        slots = learning.clock_baseline(self.bars,0,6)
        self.assertEqual(slots,[dict(time=0,action="挂多")])


class Lab(TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = TemporaryDirectory()
        cls.data = synthetic(Path(cls.tmp.name))
        cls.original = (cls.data / "trades.csv").read_bytes()

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def setUp(self):
        self.journal = Journal(self.data)

    def call(self, operation, **kw):
        result = self.journal.update("study", dict({"op": operation, "inst": INST}, **kw))
        return json.loads(encode(result))

    def test_index_does_not_convert_orders(self):
        rec = self.call("record", time=START, action="风险受限", reason="等待")
        new = self.call("record", time=START, action="没注意", id=rec["id"], rev=rec["rev"])
        with self.assertRaises(ValueError):
            self.call("remove", id=rec["id"], rev=rec["rev"])
        self.assertTrue(self.call("remove", id=new["id"], rev=new["rev"])["removed"])
        self.assertEqual(self.original, (self.data / "trades.csv").read_bytes())

    def test_marks_revision(self):
        line = dict(type="line", a=[START, 100], b=[START + MINUTE, 103])
        item = self.call("marks", order="00000000-abcd-4567-a000-000000000003", lines=[line], rev=0)
        self.assertEqual(self.call("get-marks", order="00000000-abcd-4567-a000-000000000003"), item)
        with self.assertRaises(ValueError):
            self.call("marks", order="00000000-abcd-4567-a000-000000000003", lines=[], rev=0)

    def test_profile_and_prior(self):
        info = self.call("profile", count=31)
        self.assertEqual((info["covered"], info["cut"], len(info["tests"])), (42, 31, 11))
        self.assertEqual(info["tests"][0]["k"], 17)
        self.assertTrue(info["phrases"])
        near = self.call("neighbors", order="00000000-abcd-4567-a000-000000000006")
        self.assertEqual(len(near["near"]), 6)
        self.assertTrue(all(s["time"] < near["target"]["time"] for s in near["near"]))
        self.assertEqual(self.call("profile", inst="ETH-USDT-SWAP")["covered"], 0)
        pairs = self.call("pair",first=near["target"]["order"],second=near["opposite"][0]["order"])
        self.assertNotEqual(pairs[0]["original"]["action"],pairs[1]["original"]["action"])
        self.assertEqual(pairs[0]["chart"]["60"][-1][0],0)

    def test_shadow_invariant_to_future_exit_notes_candles_and_unknown_feedback(self):
        start = START+4*DAY
        trades = self.journal.store.list_trades()
        original = learning.ordered(trades,DEFAULT,INST,start)
        bars = self.journal.research.get_bars(INST,START-DAY,start+DAY)
        data = learning.enrich(original,bars)
        # Overwrite future exits, including malformed exits. Historical plan intent still stands.
        altered = [replace(t,inputs=replace(t.inputs,exit_price="invalid",exit_time="not-an-exit",
                                          grade="changed",mistake="other",note="later note")) for t in trades]
        other = learning.enrich(learning.ordered(altered,DEFAULT,INST,start),bars)
        self.assertEqual(model.draft(data),model.draft(other))
        all_long = [s for s in data if s.side>0]
        proposals = learning.forecast(all_long,bars,start)
        self.assertEqual(len(proposals),6)
        self.assertIsNotNone(proposals[0]["plan"])
        at = proposals[2]["time"]
        changed = {t:row if t<at else [t,1,3,1,2] for t,row in bars.items()}
        labels = [dict(action=action,time=start-k*MINUTE,x=proposals[0]["x"])
                  for k,action in enumerate(learning.UNKNOWN,1)]
        outcome = learning.forecast([s for s in other if s.side>0],changed,start,labels)
        self.assertEqual(proposals[:3],outcome[:3])
        rejected = [dict(s,action="放弃") for s in labels]
        self.assertEqual(learning.forecast(all_long,bars,start,rejected),[])
        future = [dict(s,time=start+DAY) for s in rejected]
        self.assertEqual(learning.forecast(all_long,bars,start,future),proposals)

    def test_repeated_day_uses_fixed_budget_and_rejects_retroactive_cutoff(self):
        x = self.call("shadow",day="2024-02-05",budget=3)
        self.assertFalse({"baseline","slots","bank"} & set(x))
        self.assertEqual(x["budget"],3)
        x = self.call("finish",id=x["id"],rev=x["rev"])
        self.assertLessEqual(len([s for s in x["slots"] if not s.get("control")]),3)
        self.assertEqual(len(x["baseline"]),3)
        self.assertEqual([s["time"] for s in x["baseline"]],[START+4*DAY+i*DAY//3 for i in range(3)])
        duplicate = self.call("shadow",day="2024-02-05",budget=3)
        self.assertGreater(duplicate["repeats"],0)
        with self.assertRaises(ValueError):
            self.call("save-rule",until="2024-02-04",params=model.DEFAULTS,title="不可倒推",source=x["id"])
        with self.assertRaises(ValueError):
            self.call("shadow",day="2024-02-05",budget=7)

    def test_no_spoilers_restart_and_stale_answer(self):
        exercise = self.call("practice")
        self.assertEqual(exercise["size"], 8)
        self.assertNotIn("00000000-abcd-", str(exercise))
        self.assertNotIn("cards", exercise)
        self.assertNotIn(str(START)[:7], json.dumps(exercise["chart"]))
        self.assertNotIn("cards", next(row for row in self.call("index") if row["id"] == exercise["id"]))
        first = dict(id=exercise["id"], rev=exercise["rev"], action="挂多")
        exercise = self.call("answer", **first)
        with self.assertRaises(ValueError):
            self.call("answer", **first)
        self.journal = Journal(self.data)
        self.assertEqual(exercise, self.call("read", id=exercise["id"]))
        for i in range(7):
            self.assertNotIn("cards", exercise)
            exercise = self.call("answer", id=exercise["id"], rev=exercise["rev"], action="放弃")
        self.assertTrue(exercise["closed"])
        self.assertEqual(sum(c["original"] is None for c in exercise["cards"]), 2)
        for pair in (1, 2, 3):
            self.assertEqual({c["original"]["action"] for c in exercise["cards"] if c["pair"] == pair}, {"挂多", "挂空"})
        one = self.call("practice", order="00000000-abcd-4567-a000-000000000000")
        self.assertEqual(one["size"], 1)

    def test_shadow_seal_then_match(self):
        x = self.call("shadow", day="2024-02-04")
        self.assertNotIn("slots", x)
        self.assertEqual(x["bars"][-1][0], x["time"] - MINUTE)
        x = self.call("observe", id=x["id"], rev=x["rev"], action="等待", cursor=x["time"] + MINUTE)
        with self.assertRaises(ValueError):
            self.call("observe", id=x["id"], rev=x["rev"], cursor=x["time"])
        self.assertNotIn("slots", x)
        x = self.call("finish", id=x["id"], rev=x["rev"])
        self.assertTrue(x["closed"])
        self.assertLessEqual(len(x["slots"]), 9)
        proposals = [s for s in x["slots"] if not s.get("control") and s["actual"]]
        self.assertEqual(len(proposals) + len(x["other"]), 8)
        x = self.call("feedback", id=x["id"], rev=x["rev"], index=0, action="没注意")
        refreshed = self.call("reconcile", id=x["id"], rev=x["rev"])
        self.assertEqual(refreshed["slots"][0]["answer"]["action"], "没注意")
        self.assertEqual(self.original, (self.data / "trades.csv").read_bytes())

    def test_optional_draft_frozen_and_forward(self):
        draft = self.call("draft", until="2024-02-03")
        self.assertEqual(draft["n"], 34)
        self.assertEqual(draft["choices"], 32)
        self.assertEqual(draft["fit"], draft["alternatives"][0]["score"])
        rule = self.call("save-rule", until="2024-02-03", title="测试", params=draft["params"])
        with self.assertRaises(ValueError):
            self.call("verify", rule=rule["id"], **{"from": "2024-02-03", "to": "2024-02-05"})
        opts = {"rule": rule["id"], "from": "2024-02-05", "to": "2024-02-05"}
        x = self.call("verify", **opts)
        self.assertEqual(x["present"], 1440)
        self.assertGreater(x["main"]["n"], 0)
        self.assertNotIn("trace",x)
        chart = self.call("report-chart",id=x["id"],index=0)
        self.assertEqual(chart["bars"][-1][0],x["main"]["rows"][0]["end"])
        self.assertEqual(chart["row"],x["main"]["rows"][0])
        self.assertTrue(all(row["time"] >= rule["cutoff"] for row in x["main"]["rows"]))
        self.assertEqual(self.call("verify", **opts)["repeated"], 1)
        changed = self.call("verdict", id=x["id"], rev=x["rev"], verdict="证据不足")
        self.assertEqual(changed["verdict"], "证据不足")
        self.assertNotIn("trace",changed)
        self.assertEqual(self.call("report-chart",id=x["id"],index=0),chart)
        self.assertEqual(self.call("read", id=rule["id"]), rule)
        for expected in (2,3):
            child=self.call("save-rule",until=rule["until"],title=rule["title"],parent=rule["id"],params=rule["params"])
            self.assertEqual(child["version"],expected)
        self.assertEqual(self.original, (self.data / "trades.csv").read_bytes())

    def test_invalid_database_does_not_break_journal(self):
        with TemporaryDirectory() as tmp:
            archive = Journal(Path(tmp) / "data")
            path = archive.research.db.path
            path.write_bytes(b"not-a-database")
            with self.assertRaisesRegex(ValueError, "research.sqlite3"):
                archive.update("study", {"op": "index"})
            self.assertEqual(archive.snapshot()["orders"], [])
            self.assertEqual(path.read_bytes(), b"not-a-database")

    def test_delete_removes_frozen_data_and_leaves_unrelated_studies(self):
        x = self.call("practice")
        db = self.journal.research.db
        with db.connect() as conn:
            self.assertEqual(conn.execute("SELECT count(*) FROM frozen WHERE id=?",(x["id"],)).fetchone()[0],1)
        self.call("remove",id=x["id"],rev=x["rev"])
        with db.connect() as conn:
            self.assertEqual(conn.execute("SELECT count(*) FROM frozen WHERE id=?",(x["id"],)).fetchone()[0],0)
            self.assertEqual(conn.execute("PRAGMA quick_check").fetchone()[0],"ok")
