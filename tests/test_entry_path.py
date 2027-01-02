"""Synthetic one-minute paths, with no market or journal access."""
from datetime import datetime, timedelta, timezone
from decimal import Decimal as D
from unittest import TestCase

from modules.entry_path import classify
from modules.market import MINUTE
from modules.orders import Inputs, PENDING_ENTRY, Rates, Trade


FREE = Rates(*(D(0) for _ in range(4)))
FEES = Rates(D(".001"), D(".002"), D(".0005"), D(".0005"))
EPOCH = datetime(1970, 1, 1, 8, tzinfo=timezone(timedelta(hours=8)))


def stamp(minutes, seconds=0):
    return (EPOCH + timedelta(minutes=minutes, seconds=seconds)).isoformat()


def order(out=100, *, short=False, end=2, rates=FREE, **changes):
    fields = dict(symbol="BTCUSDT.P", direction="做空" if short else "做多", entry_method="回调挂单",
                  entry_time=stamp(0), exit_time=stamp(end), entry_price="100", exit_price=str(out),
                  stop_loss="110" if short else "90", take_profit="80" if short else "120", risk="30")
    return Trade("test", Inputs(**(fields | changes)), rates, "", "")


def market(*rows, start=0, end=3):
    bars = {t: [t, 100, 101, 99, 100] for t in range(start * MINUTE, end * MINUTE + 1, MINUTE)}
    for i, o, h, low, c in rows:
        bars[i * MINUTE] = [i * MINUTE, o, h, low, c]
    return bars


class EntryPath(TestCase):
    def test_original_exit_is_a_in_both_directions(self):
        for short, target in ((False, 120), (True, 80)):
            bars = market((2, 100, max(target, 100), min(target, 100), target), end=2)
            row = classify(order(target, short=short), bars)
            self.assertEqual((row["group"], row["first"], row["touch"]), ("A", "TP", 2 * MINUTE))
            self.assertEqual((row["actualNet"], row["plannedNet"], row["deltaR"]), (60, 60, 0))
            self.assertFalse(row["early"])
            self.assertIsNone(row["holdResult"])

    def test_early_exit_uses_exact_net_r_inclusive_band(self):
        bars = market((3, 100, 121, 99, 119))
        for price, group in (("100.500000000000000000001", "B1"), ("100.50", "B2"),
                             ("99.5", "B2"), ("99.499999999999999999999", "B3")):
            with self.subTest(price=price):
                row = classify(order(price), bars)
                self.assertEqual((row["group"], row["first"], row["early"]), (group, "TP", True))
                self.assertEqual(row["deltaR"], (D(price) - 120) / 10)
                self.assertFalse(row["saved"])
        # A gross winner above 0.05 R falls inside the band after original costs.
        self.assertEqual(classify(order("100.6", rates=FEES), bars)["group"], "B2")

    def test_gap_beyond_target_uses_limit_and_maker_with_original_risk(self):
        row = classify(order(97, rates=FEES), market((2, 100, 101, 97, 97), (3, 125, 130, 80, 118)))
        self.assertEqual((row["group"], row["actualNet"], row["actualR"]), ("B3", D("-10.1775"), D("-.33925")))
        self.assertEqual((row["plannedNet"], row["plannedR"]), (D("59.01"), D("1.967")))
        self.assertEqual(row["plannedExit"], 120)
        self.assertEqual((row["deltaNet"], row["deltaR"]), (D("-69.1875"), D("-2.30625")))
        self.assertIsInstance(row["actualNet"], D)

    def test_gap_through_stop_uses_open_and_taker_for_both_directions(self):
        for short, out, opening, actual, planned, diff in (
                (False, 97, 85, "-10.1775", "-46.0875", "1.197"),
                (True, 103, 115, "-10.2225", "-46.3125", "1.203")):
            bars = market((2, 100, 103, 97, out), (3, opening, 125, 75, 100))
            row = classify(order(out, short=short, rates=FEES), bars)
            self.assertEqual((row["group"], row["first"], row["saved"]), ("SL", "SL", True))
            self.assertEqual(row["plannedExit"], opening)
            self.assertEqual((row["actualNet"], row["plannedNet"]), (D(actual), D(planned)))
            self.assertEqual((row["deltaR"], row["deltaNet"]), (D(diff), D(diff) * 30))

    def test_gap_precision_and_manual_exit_remain_independent(self):
        opening = 89.8765432101234
        bars = market((2, opening, 95, 88, 92))
        row = classify(order("92.201", rates=FEES), bars)
        self.assertEqual((row["group"], row["plannedExit"]), ("SL", D("89.8765432101234")))
        self.assertEqual(row["actualNet"], (D("-7.799") - D(".15") - D("92.201") * D(".0025")) * 3)
        self.assertEqual(row["plannedNet"], (D("89.8765432101234") * D(".9975") - D("100.15")) * 3)
        self.assertFalse(row["saved"])
        # The journal limits manual inputs to 32 significant digits. A market
        # opening quote must not round or fail an otherwise valid order.
        opening = D("89.123456789012345678901234567890123")
        row = classify(order(entry_method="趋势追单"), market((3, opening, 95, 88, 92)))
        self.assertEqual(row["plannedExit"], opening)
        self.assertEqual(row["plannedR"], D("-1.0876543210987654321098765432109877"))

    def test_saved_is_only_an_early_loss_below_the_band_with_an_improvement(self):
        bars = market((3, 100, 101, 89, 91))
        for out, expected in ((99, True), ("99.5", False), (100, False), (101, False)):
            self.assertEqual(classify(order(out), bars)["saved"], expected)
        # 100% adverse exit costs make the two net outcomes identical.
        row = classify(order(99, rates=Rates(D(0), D(1), D(0), D(0))), bars)
        self.assertEqual((row["early"], row["deltaNet"], row["saved"]), (True, 0, False))
        row = classify(order(99), market((1, 100, 101, 89, 99)))
        self.assertEqual((row["group"], row["early"], row["saved"]), ("SL", False, False))

    def test_holding_past_first_target_is_scored_relative_to_net_plan(self):
        bars = market((1, 101, 121, 98, 120), (2, 120, 131, 89, 110))
        for out, expected in ((125, "多赚"), (120, "持平"), (110, "回吐")):
            row = classify(order(out), bars)
            self.assertEqual((row["group"], row["first"], row["holdResult"]), ("HOLD", "TP", expected))
            self.assertEqual(row["touch"], MINUTE)
        self.assertEqual(classify(order("120.01", rates=FEES), bars)["holdResult"], "回吐")

    def test_match_and_excursion_ignore_pre_fill_and_partial_bar_extremes(self):
        bars = market((0, 130, 135, 125, 131), (1, 100, 109, 91, 101), (2, 101, 106, 97, 105),
                      (3, 105, 106, 98, 102), (4, 102, 109, 92, 104), (5, 100, 121, 99, 120))
        for short, metrics in ((False, (".6", ".3", ".2")), (True, (".3", ".6", ".7"))):
            row = classify(order(104, end=4, short=short, entry_time=stamp(0, 27)), bars)
            self.assertEqual((row["start"], row["fill"], row["exit"], row["minutes"]),
                             (27000, MINUTE, 4 * MINUTE, 3))
            self.assertEqual((row["mfe"], row["mae"], row["giveback"]), tuple(map(D, metrics)))
            self.assertEqual(row["touch"], 5 * MINUTE)

    def test_exit_prefers_recorded_then_previous_only_for_exact_minute(self):
        bars = market((1, 100, 106, 98, 105), (2, 105, 106, 99, 100), (3, 100, 120, 99, 120))
        self.assertEqual(classify(order(105), bars)["exit"], 2 * MINUTE)
        bars[2 * MINUTE] = [2 * MINUTE, 100, 101, 99, 100]
        self.assertEqual(classify(order(105), bars)["exit"], MINUTE)
        row = classify(order(105, exit_time=stamp(2, 1)), bars)
        self.assertEqual(row["reasonKey"], "exit")
        self.assertIsNone(row["mfe"])
        del bars[2 * MINUTE]
        self.assertEqual(classify(order(105), bars)["reasonKey"], "missing")

    def test_ambiguous_fill_exit_and_same_bar_double_touch_are_not_guessed(self):
        for candle, reason in (((0, 104, 121, 99, 100), "fillBoundary"),
                               ((0, 85, 101, 81, 100), "fillBoundary"),
                               ((1, 102, 121, 89, 100), "double"),
                               ((0, 122, 123, 89, 100), "double")):
            row = classify(order(), market(candle, (3, 100, 125, 99, 120)))
            self.assertEqual((row["group"], row["reasonKey"]), ("UNCERTAIN", reason))
            self.assertEqual(row["ambiguousAt"], candle[0] * MINUTE)
            self.assertIsNone(row["first"])
            self.assertIsNone(row["plannedNet"])
        bars = market((0, 100, 120, 99, 103))
        self.assertEqual(classify(order(entry_time=stamp(0, 20)), bars)["reasonKey"], "fillBoundary")

    def test_first_is_known_but_exit_order_is_ambiguous(self):
        for candle, first, level in (((2, 102, 121, 99, 100), "TP", 120), ((2, 102, 105, 88, 100), "SL", 90)):
            row = classify(order(), market(candle))
            self.assertEqual((row["group"], row["reasonKey"]), ("UNCERTAIN", "exitBoundary"))
            self.assertEqual((row["first"], row["plannedExit"]), (first, level))
            self.assertEqual((row["touch"], row["ambiguousAt"]), (2 * MINUTE, 2 * MINUTE))
            self.assertFalse(row["early"] or row["saved"])
            self.assertIsNone(row["holdResult"])

    def test_same_minute_better_execution_does_not_prove_holding(self):
        for short, opening, out in ((False, 110, 121), (False, 121, 121), (True, 90, 79), (True, 79, 79)):
            bars = market((2, opening, max(101, out), min(99, out), 100))
            row = classify(order(out, short=short), bars)
            self.assertEqual((row["group"], row["first"], row["deltaR"]), ("H0", "TP", D(".1")))
            self.assertEqual(row["ambiguousAt"], 2 * MINUTE)
            self.assertIsNone(row["holdResult"])

    def test_price_order_can_resolve_boundary_minutes(self):
        # The adverse move must cross entry first. A later close through the
        # target or the execution itself can also prove a post-fill touch.
        self.assertEqual(classify(order(), market((0, 105, 109, 89, 103)))["group"], "SL")
        self.assertEqual(classify(order(), market((0, 105, 121, 99, 120)))["group"], "HOLD")
        row = classify(order(120, end=0), market((0, 104, 121, 99, 110)))
        self.assertEqual((row["group"], row["minutes"], row["mfe"], row["mae"]), ("A", 0, 2, 0))
        self.assertEqual(classify(order(), market((2, 121, 123, 99, 103)))["group"], "HOLD")
        row = classify(order(88), market((2, 101, 104, 87, 100)))
        self.assertEqual((row["group"], row["plannedR"], row["early"]), ("SL", -1, False))

    def test_gaps_never_hide_an_earlier_event_or_erase_a_known_one(self):
        for i in (0, 1, 2, 3):
            bars = market((4, 100, 120, 99, 120))
            del bars[i * MINUTE]
            row = classify(order(), bars)
            self.assertEqual((row["reasonKey"], row["missingAt"], row["first"]), ("missing", i * MINUTE, None))
        bars = market((1, 100, 120, 98, 120), (4, 100, 101, 98, 100))
        del bars[2 * MINUTE]
        row = classify(order(end=4), bars)
        self.assertEqual((row["group"], row["touch"], row["missingAt"]), ("HOLD", MINUTE, 2 * MINUTE))
        self.assertIsNone(row["mfe"])

    def test_window_is_counted_from_matched_exit_and_stops_at_first_touch(self):
        bars = market((243, 100, 121, 99, 120), end=242)
        row = classify(order(), bars, hours=4)
        self.assertEqual((row["reasonKey"], row["missingAt"]), ("timeout", None))
        self.assertEqual(classify(order(), bars)["touch"], 243 * MINUTE)
        bars[242 * MINUTE] = [242 * MINUTE, 100, 121, 99, 120]
        self.assertEqual(classify(order(), bars, hours=4)["touch"], 242 * MINUTE)
        del bars[243 * MINUTE]
        self.assertEqual(classify(order(), bars)["group"], "B2")

    def test_signals_are_point_in_time_directional_and_distinguish_missing_history(self):
        expected = ["结构破坏", "动量转向", "反向穿越均线"]
        for short, close in ((False, 98), (True, 102)):
            bars = market((1, 100, 103, 97, close), start=-19)
            trade = order(short=short)
            self.assertEqual(classify(trade, bars)["signals"], expected)
            bars[2 * MINUTE] = [2 * MINUTE, 100, 151, 55, 145]
            self.assertEqual(classify(trade, bars)["signals"], expected)
            del bars[-19 * MINUTE]
            self.assertIsNone(classify(trade, bars)["signals"])
        # Matched in the previous minute. Its close cannot enter the signals.
        bars = market((1, 100, 101, 97, 98), start=-20)
        self.assertEqual(classify(order(98), bars)["signals"], [])

    def test_incomplete_or_unfilled_orders_keep_reasons_and_no_plan_outcome(self):
        for fields, key in ((dict(entry_status=PENDING_ENTRY), "pending"), (dict(stop_loss=""), "plan"),
                            (dict(stop_loss="101"), "invalid"), (dict(entry_price=""), "invalid")):
            row = classify(order(**fields), {})
            self.assertEqual((row["group"], row["reasonKey"], row["plannedR"]), ("EXCLUDED", key, None))
        for fields, key in ((dict(take_profit=""), "plan"), (dict(exit_time=""), "time"),
                            (dict(end=7 * 1440 + 1), "span")):
            row = classify(order(**fields), {})
            self.assertEqual((row["group"], row["reasonKey"], row["actualR"]), ("UNCERTAIN", key, 0))
        self.assertEqual(classify(order(entry_price="109"), market())["reasonKey"], "entry")
