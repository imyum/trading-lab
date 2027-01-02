"""Expected balances and stages for disposable simulated wallets."""
from dataclasses import replace
from datetime import timezone
from decimal import Decimal as D
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from modules.orders import Inputs, PENDING_ENTRY, Rates, Trade
from modules.wallet import DEFAULT, Wallet, previous_closes


FREE = Rates(D(0), D(0), D(0), D(0))


def order(uid, day, r, risk="5", rates=FREE):
    stamp = f"2026-03-{day:02}T08:00:00+08:00"
    inputs = Inputs("BTCUSDT.P", "做多", "回调挂单", stamp, stamp,
                    "100", str(100 + D(str(r))), "99", "104", str(risk))
    return Trade(uid, inputs, rates, stamp, stamp)


class LadderTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)

    def change(self, kind, trades=(), **fields):
        wallet = Wallet(self.root, trades)
        wallet.change(dict(kind=kind, revision=wallet.snapshot()["revision"], **fields), True)

    def snapshot(self, *orders):
        return Wallet(self.root, orders).snapshot()

    def test_no_settlements_and_top_tier(self):
        h = self.snapshot()["history"]
        self.assertEqual(h["summary"], dict(currentCount=0, currentR=0, currentNet=0,
                                            promotions=0, demotions=0, remaining=200))
        self.assertEqual(h["stages"][0]["reason"], "current")
        self.assertIsNone(h["stages"][0]["durationMs"])
        self.assertIsNone(h["stages"][0]["maxDrawdown"])
        self.assertIsNone(h["stages"][0]["winRate"])
        self.change("rules", initial=19000, rows=DEFAULT)
        pending = order("pending", 2, 1)
        untimed = order("untimed", 3, 1)
        w = self.snapshot(replace(pending, inputs=replace(pending.inputs, entry_status=PENDING_ENTRY)),
                          replace(untimed, inputs=replace(untimed.inputs, exit_time="")))
        h = w["history"]
        self.assertEqual([s["tier"] for s in h["stages"]], [22])
        self.assertEqual((h["trades"], h["events"], h["risks"]), ([], [], []))
        self.assertIsNone(h["summary"]["remaining"])
        self.assertEqual(len(w["entries"]), 1)

    def test_thresholds_reentry_trigger_drawdown_and_break_even(self):
        self.change("rules", initial=495, rows=DEFAULT)
        h = self.snapshot(order("d", 4, "1.5"), order("a", 1, ".5"), order("c", 3, 0),
                          order("b", 2, -1), order("e", 5, -2, "7.5"),
                          order("f", 6, 3), order("g", 7, 2, "7.5"))["history"]
        stages = h["stages"]
        self.assertEqual([(s["tier"], s["count"], s["reason"], s["trigger"]) for s in stages],
                         [(1, 4, "promotion", "d"), (2, 1, "demotion", "e"),
                          (1, 1, "promotion", "f"), (2, 1, "current", None)])
        self.assertEqual([s["balanceAfter"] for s in stages], [500, 485, 500, 515])
        self.assertEqual([s["tradeStart"] for s in stages], [0, 4, 5, 6])
        self.assertEqual([s["durationMs"] for s in stages], [None, 86400000, 86400000, 86400000])
        self.assertEqual(stages[0]["timeIssue"], "unknownStart")
        self.assertEqual((stages[0]["net"], stages[0]["r"], stages[0]["winRate"],
                          stages[0]["maxDrawdown"]), (5, 1, D(".5"), 1))
        self.assertEqual([t["entries"] for t in h["tiers"]], [2, 2])
        self.assertEqual(h["tiers"][0]["averagePromotionTrades"], D("2.5"))
        self.assertIsNone(h["tiers"][1]["averagePromotionTrades"])
        self.assertEqual(h["summary"], dict(promotions=2, demotions=1, currentCount=1,
                                            currentNet=15, currentR=2, remaining=185))
        self.assertEqual(len({s["key"] for s in stages}), 4)
        self.assertEqual([t["stage"] for t in h["trades"]], [1, 1, 1, 1, 2, 3, 4])
        self.assertEqual([t["id"] for t in h["trades"]], list("abcdefg"))

    def test_same_tier_cash_and_jumps_preserve_calendar_and_sequence(self):
        self.change("deposit", amount=20, note="初始")
        a = order("a", 3, 2)
        self.change("withdraw", [a], amount=10)
        self.change("deposit", [a], amount=800)
        self.change("withdraw", [a], amount=800)
        w = self.snapshot(a, order("b", 5, 1))
        h = w["history"]
        self.assertEqual([s["tier"] for s in h["stages"]], [1, 5, 1])
        self.assertEqual([(s["balanceBefore"], s["balanceAfter"], s["cash"], s["net"])
                          for s in h["stages"]], [(300, 320, 10, 10), (1120, 1120, 0, 0), (320, 325, 0, 5)])
        self.assertEqual([t["tier"] for t in h["tiers"]], [1, 5])
        self.assertEqual([e["toStage"] for e in h["events"]], [1, 1, 2, 3])
        self.assertEqual([e["sequence"] for e in h["events"]], [1, 3, 4, 5])
        self.assertEqual([t["batch"] for t in h["trades"]], [2, 5])
        self.assertEqual([t["sequence"] for t in h["trades"]], [2, 6])
        self.assertEqual([w["details"][uid]["sequence"] for uid in "ab"], [2, 6])
        self.assertEqual((h["summary"]["promotions"], h["summary"]["demotions"]), (0, 0))
        self.assertEqual(h["stages"][1]["timeIssue"], "noTrades")
        self.assertIsNone(h["events"][0]["time"])
        self.assertEqual(w["entries"][1]["time"], w["entries"][2]["time"])
        closes = previous_closes(w["entries"], timezone.utc)
        self.assertEqual([closes["2026-03-03"], closes["2026-03-05"]], [320, 320])

    def test_tied_closes_follow_creation_then_id_and_zero_elapsed_is_known(self):
        self.change("rules", initial=495, rows=DEFAULT)
        first = replace(order("z", 4, 1), created_at="2026-03-01T00:00:00Z")
        second, third = order("a", 4, -2, "7.5"), order("b", 4, 3)
        h = self.snapshot(third, second, first)["history"]
        self.assertEqual([t["id"] for t in h["trades"]], ["z", "a", "b"])
        self.assertEqual([t["balanceAfter"] for t in h["trades"]], [500, 485, 500])
        self.assertEqual([s["durationMs"] for s in h["stages"]], [None, 0, 0, None])
        self.assertIsNone(h["stages"][1]["timeIssue"])

    def test_previously_issued_order_settles_after_multi_tier_transfer(self):
        a = order("open", 3, 2)
        wallet = Wallet(self.root, [])
        wallet.remember(a.id, wallet.snapshot())
        pending = replace(a, inputs=replace(a.inputs, entry_status=PENDING_ENTRY))
        self.change("deposit", [pending], amount=700)
        h = self.snapshot(a)["history"]
        t = h["trades"][0]
        self.assertEqual((t["issuedTier"], t["risk"], t["beforeTier"], t["afterTier"]), (1, 5, 4, 4))
        self.assertEqual([g["risk"] for g in h["risks"]], [5])
        self.assertEqual([s["risk"] for s in h["stages"]], [5, D("12.5")])
        self.assertEqual([s["count"] for s in h["stages"]], [0, 1])
        self.assertEqual(h["stages"][1]["timeIssue"], "unknownStart")
        self.assertEqual((h["summary"]["promotions"], h["summary"]["currentNet"]), (0, 10))

    def test_saved_risk_and_missing_legacy_issuance_across_rule_versions(self):
        self.change("rules", initial=490, rows=DEFAULT)
        a, b, c = order("a", 1, 1), order("b", 2, 1), order("c", 3, 1, "7.5")
        wallet = Wallet(self.root, [])
        wallet.remember(b.id, wallet.snapshot())
        self.change("rules", [a, b], initial=490, rows=[(300, 6, None), *DEFAULT[1:]])
        w = self.snapshot(a, b, c)
        self.assertFalse(w["details"]["a"]["issuedKnown"])
        self.assertTrue(w["details"]["b"]["issuedKnown"])
        h = w["history"]
        self.assertIsNone(h["trades"][0]["issuedTier"])
        self.assertIsNone(h["trades"][0]["issuedVersion"])
        self.assertEqual(h["risks"][0]["unknown"], 1)
        self.assertEqual(h["risks"][0]["issuedVersions"], [1])
        self.assertEqual(h["trades"][1]["issuedTier"], 1)
        self.assertEqual([s["reason"] for s in h["stages"]], ["promotion", "rules", "current"])
        self.assertEqual([t["entries"] for t in h["tiers"]], [1, 1])
        self.assertEqual([t["stages"] for t in h["tiers"]], [1, 2])

    def test_same_tier_version_switch_continues_visit_and_keeps_original_risk(self):
        self.change("rules", initial=490, rows=DEFAULT)
        a, b = order("a", 1, 1), order("b", 2, 1)
        wallet = Wallet(self.root, [])
        wallet.remember(b.id, wallet.snapshot())
        pending = replace(b, inputs=replace(b.inputs, entry_status=PENDING_ENTRY))
        self.change("rules", [a, pending], initial=490, rows=[(300, 6, None), *DEFAULT[1:]])
        w = self.snapshot(b, a)
        h = w["history"]
        self.assertEqual([s["reason"] for s in h["stages"]], ["rules", "promotion", "current"])
        self.assertEqual([s["version"] for s in h["stages"]], [1, 2, 2])
        self.assertEqual([s["risk"] for s in h["stages"]], [5, 6, D("7.5")])
        self.assertEqual((h["tiers"][0]["entries"], h["tiers"][0]["averagePromotionTrades"]), (1, 2))
        self.assertEqual(h["risks"][0]["versions"], [1, 2])
        self.assertEqual(h["risks"][0]["net"], 10)
        t = h["trades"][1]
        self.assertEqual((t["risk"], t["issuedVersion"], t["version"], t["batch"]), (5, 1, 2, 2))
        self.assertEqual((t["beforeTier"], t["afterTier"], t["balanceBefore"], t["balanceAfter"]),
                         (1, 2, 495, 500))
        self.assertEqual([e["sequence"] for e in w["entries"]], [0, 1, 2])
        self.assertIsNone(h["events"][0]["sequence"])

    def test_rule_jump_is_separate_even_without_settlements(self):
        self.change("rules", initial=920, rows=DEFAULT)
        shifted = [(entry + 1000, risk, down + 1000 if down else None) for entry, risk, down in DEFAULT]
        self.change("rules", initial=920, rows=shifted)
        h = self.snapshot()["history"]
        self.assertEqual([s["tier"] for s in h["stages"]], [4, 1])
        self.assertEqual([e["kind"] for e in h["events"]], ["rules"])
        self.assertEqual(h["summary"]["demotions"], 0)
        self.assertIsNone(h["stages"][1]["startTime"])

    def test_large_trade_crosses_several_lines_but_moves_one_step(self):
        h = self.snapshot(order("a", 1, 240), order("b", 2, -1))["history"]
        self.assertEqual([t["crossedLines"] for t in h["trades"]], [6, 0])
        self.assertEqual([t["afterTier"] for t in h["trades"]], [2, 3])
        self.assertEqual(h["summary"]["remaining"], 0)
        w = Wallet(self.root, [order("c", 3, -70, 20)])
        w.state["initial"] = "1700"
        h = w.snapshot()["history"]
        self.assertEqual([s["tier"] for s in h["stages"]], [7, 6])
        self.assertEqual(h["trades"][0]["crossedLines"], 6)

    def test_backfill_hides_elapsed_time_and_edit_or_deletion_reconstructs_history(self):
        self.change("rules", initial=495, rows=DEFAULT)
        a, b, c = order("a", 5, 1), order("b", 1, -1), order("c", 7, 1)
        self.change("deposit", [a], amount=1)
        w = self.snapshot(b, c, a)
        self.assertEqual([t["id"] for t in w["history"]["trades"]], ["a", "b", "c"])
        self.assertEqual([w["details"][uid]["cumR"] for uid in "abc"], [0, -1, 1])
        stage = w["history"]["stages"][1]
        self.assertEqual(stage["timeIssue"], "reordered")
        self.assertIsNone(stage["durationMs"])
        revised = self.snapshot(order("a", 5, -2), b, c)
        self.assertEqual(revised["history"]["summary"]["promotions"], 0)
        self.assertEqual((len(revised["history"]["stages"]), revised["balance"]), (1, 486))
        deleted = self.snapshot(b, c)
        self.assertEqual([e["balance"] for e in deleted["entries"]], [495, 496, 491, 496])
        self.assertEqual(deleted["history"]["stages"][0]["timeIssue"], "unknownStart")

    def test_saved_fees_and_decimal_boundary(self):
        self.change("rules", initial="495.453499999999999999999999999", rows=DEFAULT)
        w = self.snapshot(order("a", 1, 1, rates=Rates()))
        t = w["history"]["trades"][0]
        self.assertEqual((t["net"], t["r"]), (D("4.5465"), D(".9093")))
        self.assertEqual(t["afterTier"], 1)
        self.assertEqual(w["history"]["summary"]["remaining"], D("1e-27"))
