"""Synthetic entry research. No journal, network or real market cache."""
from dataclasses import asdict, replace
from datetime import datetime, timezone
from decimal import Decimal
import json
from unittest import TestCase

from modules import entry_fit as model
from modules.entry_features import (AVERAGE, BODY, BREAK, EDGE, FAR_EDGE, MOMENTUM, QUIET,
                                    SLOW_AVERAGE, TREND, VOLATILE, WICK)
from modules.market import DAY, MINUTE as M
from modules.orders import Inputs, Rates, Trade, zone

START = 20000 * DAY - 330 * M
CUT = START + 7 * DAY
END = START + 10 * DAY
TZ = "UTC+05:30"


def flat(start, end):
    return {t: [t, 100, 100, 100, 100] for t in range(start - 240 * M, end, M)}


def mark(bars, time, side=1):
    """A 60-minute trend that is visible at this slot only."""
    t = time - 60 * M
    bars[t] = [t, 100 - side, max(100, 100 - side), min(100, 100 - side), 100]


def order(key, t, group="A"):
    data = Inputs(symbol="BTCUSDT.P", direction="做多", entry_method="趋势追单",
                  entry_price="100", stop_loss="99", take_profit="101", risk="5")
    trade = Trade(key, data, Rates(), "", "")
    path = dict(group=group, first="SL" if group == "SL" else "TP", start=t + 30_000,
                fill=t, exit=t + M, touch=t + M)
    return trade, path


def training():
    bars = flat(START, CUT)
    trades, paths = [], {}
    for i, label in enumerate(("A", "B1", "B2", "B3", "HOLD", "H0", "A")):
        for hour, group in ((5, label), (12, "SL")):
            t = START + i * DAY + hour * 60 * M
            trade, paths[f"{i}-{hour}"] = order(f"{i}-{hour}", t, group)
            trades.append(trade)
            if group != "SL":
                mark(bars, t)
                bars[t + M] = [t + M, 100, 101, 100, 100]
    return trades, paths, bars


def frozen(**params):
    p = dict(side="双向", every=15, method="趋势追单", wait=1, pullback="0.1",
             stop="1", target="1", hold=60)
    return dict(start=START, cut=CUT, end=END, tz=TZ, conditions=[TREND], params=dict(p, **params),
                rates={k: str(v) for k, v in asdict(Rates()).items()})


class PointInTime(TestCase):
    def test_decimal_ties_and_a_real_tick_are_distinct(self):
        bars = {t: [t, .12345, .12345, .12345, .12345] for t in range(-240 * M, 0, M)}
        for side in (-1, 1):
            self.assertEqual(model.features(bars, 0, side), [])
        bars[-M] = [-M, .12345, .1234500000000001, .12345, .1234500000000001]
        self.assertTrue({TREND, AVERAGE, SLOW_AVERAGE}.issubset(model.features(bars, 0, 1)))
        bars = flat(0, M)
        for t in range(-60 * M, 0, M):
            bars[t] = [t, 100.1, 100.2, 100.1, 100.1] if t >= -15 * M else [t, 100, 100.1, 100, 100]
        self.assertTrue({VOLATILE, QUIET}.isdisjoint(model.features(bars, 0, 1)))

    def test_exact_half_body_wick_quarter_range_and_equal_returns(self):
        bars = flat(0, M)
        bars[-M] = [-M, 100, 100.2, 100, 100.1]
        self.assertIn(BODY, model.features(bars, 0, 1))
        self.assertIn(WICK, model.features(bars, 0, -1))
        for side, close in ((1, 100.3), (-1, 100.1)):
            bars[-M] = [-M, 100, 100.4, 100, close]
            self.assertIn(EDGE, model.features(bars, 0, side))
            self.assertIn(FAR_EDGE, model.features(bars, 0, -side))
        for side, middle, close in ((1, 100.1, 100.2001), (-1, 99.9, 99.8001)):
            bars[-6 * M] = [-6 * M, 100, max(100, middle), min(100, middle), middle]
            bars[-5 * M] = [-5 * M, middle, middle, middle, middle]
            bars[-M] = [-M, middle, max(middle, close), min(middle, close), close]
            self.assertNotIn(MOMENTUM, model.features(bars, 0, side))

    def test_side_windows_and_unfinished_candles(self):
        bars = flat(0, M)
        self.assertEqual(model.features(bars, 0, 1), [])
        for side in (-1, 1):
            quiet = {t: [t, .11, .11, .11, .11] for t in bars}
            self.assertEqual(model.features(quiet, 0, side), [])
        bars[-M] = [-M, 100, 103, 100, 103]
        active = model.features(bars, 0, 1)
        self.assertTrue({TREND, BREAK, MOMENTUM, AVERAGE, EDGE, BODY, VOLATILE}.issubset(active))
        self.assertNotIn(TREND, model.features(bars, 0, -1))
        bars[0] = [0, 99, 101, 80, 82]
        self.assertEqual(model.features(bars, M - 1, 1), active)
        bars[-M] = [-M, 100, 100, 97, 97]
        self.assertEqual(model.features(bars, 0, -1), active)
        del bars[-240 * M]
        self.assertIsNone(model.features(bars, 0, 1))

    def test_train_without_test_or_exit_outcomes(self):
        trades, paths, bars = training()
        result = model.fit(trades, paths, bars, zone(TZ), start=START, end=END)
        self.assertEqual((result["cut"], result["trainDays"], result["testDays"]), (CUT, 7, 3))
        self.assertEqual((result["positive"], result["negative"]), (7, 7))
        self.assertEqual(len(result["candidates"]), 1)
        best = result["candidates"][0]
        self.assertEqual((best["n"], best["hitRate"], best["lift"], best["coverage"]), (7, 1, .5, .5))
        self.assertEqual(best["conditions"], [TREND])
        self.assertEqual(best["train"]["netR"], Decimal("6.3686"))
        self.assertEqual([s["n"] for s in best["train"]["segments"]], [3, 4])
        self.assertTrue(best["passed"])
        self.assertFalse(best["exploratory"])
        self.assertEqual(best["params"]["hold"], 60)
        self.assertEqual(best["ids"], [f"{i}-5" for i in range(7)])
        for trade in trades:
            paths[trade.id].update(actualR=999, plannedR=-123, deltaR=123, signals=["离场后才知道"])
        altered = [replace(t, inputs=replace(t.inputs, grade="D", exit_price="1")) for t in reversed(trades)]
        held, paths["held"] = order("held", END - 12 * 60 * M)
        altered.append(replace(held, rates=Rates(taker_fee=Decimal(".3"))))
        bars[CUT] = [CUT, 1, 1, 1, 1]
        self.assertEqual(model.fit(altered, paths, bars, TZ), result)

    def test_late_label_or_actual_exit_rejected_and_too_few(self):
        trades, paths, bars = training()
        paths["0-5"]["touch"] = CUT
        paths["1-5"]["exit"] = CUT
        midnight = datetime.fromtimestamp(CUT / 1000, timezone.utc).isoformat()
        trades[4] = replace(trades[4], inputs=replace(trades[4].inputs, exit_time=midnight))
        paths["3-5"]["group"] = "UNCERTAIN"
        stats = model.fit(trades, paths, bars, TZ, start=START, end=END)
        self.assertEqual(stats["excluded"]["截止前尚未离场或首触"], 3)
        self.assertEqual(stats["positive"], 3)
        self.assertEqual(stats["candidates"], [])
        self.assertIn("至少", stats["reason"])

    def test_weak_candidates_are_not_promoted_or_forced(self):
        trades, paths, bars = training()
        # No variation in entry conditions, even though the labels differ.
        empty = model.fit(trades, paths, flat(START, CUT), TZ, start=START, end=END)
        self.assertEqual(empty["candidates"], [])
        for t in range(START + 5 * 60 * M, CUT, DAY):
            bars[t + M] = [t + M, 100, 100, 99, 100]
        candidate = model.fit(trades, paths, bars, TZ, start=START, end=END)["candidates"][0]
        self.assertFalse(candidate["passed"])
        self.assertIn("净 R", candidate["reason"])

    def test_time_exit_with_too_few_completions_cannot_win_on_smaller_losses(self):
        trades, paths, _ = training()
        bars = flat(START, CUT)
        for i in range(7):
            t = START + (0 if i < 3 else 3 * DAY) + (300 + (i if i < 3 else i - 3) * 75) * M
            paths[f"{i}-5"].update(start=t, fill=t, exit=t + M, touch=t + M)
            bars[t - 60 * M] = [t - 60 * M, 99.9, 100, 99.9, 100]
        item = model.fit(trades, paths, bars, TZ, start=START, end=END)["candidates"][0]
        self.assertEqual(item["params"]["hold"], 60)
        self.assertEqual(item["train"]["n"], 7)
        self.assertEqual(item["train"]["netR"], Decimal("-.98"))
        self.assertFalse(item["passed"])

    def test_observation_requires_positive_lift_in_each_period(self):
        bars, trades, paths = flat(START, CUT), [], {}
        for period in (0, 1):
            for i in range(10):
                t = START + period * 3 * DAY + (i + 1) * 300 * M
                key = f"{period}-{i}"
                trade, paths[key] = order(key, t, "A" if i < 5 else "SL")
                trades.append(trade)
                if i in (0, 1, 2, 3, 5, 6, 7):
                    mark(bars, t)
                    bars[t + M] = [t + M, 100, 101, 100, 100]
        def choices():
            return model.fit(trades, paths, bars, TZ, start=START, end=END)["candidates"]
        item, = choices()
        self.assertTrue(item["exploratory"])
        self.assertFalse(item["passed"])
        self.assertEqual(item["lift"], 1 / 14)
        self.assertIn("14/20", item["reason"])
        mark(bars, START + 3 * DAY + 9 * 300 * M)
        self.assertEqual(choices(), [])


class FrozenReplay(TestCase):
    def test_control_skips_exact_decimal_midpoint(self):
        bars = {t: [t, 100.1, 100.2, 100, 100.1] for t in range(CUT - 240 * M, END, M)}
        report = model.verify(frozen(), bars)
        self.assertEqual(report["baseline"]["signals"], 0)
        self.assertEqual(report["baseline"]["broken"], 0)
        self.assertEqual(report["main"]["signals"], 0)

    def test_sparse_replay_counts_missing_slots_but_respects_occupied_time(self):
        days = 100_000
        rule = dict(frozen(), end=CUT + days * DAY)
        bars = flat(CUT, CUT + M)
        mark(bars, CUT)
        report = model.verify(rule, bars)
        self.assertEqual((report["present"], report["expected"], report["warmup"]), (1, days * 1440, 0))
        main = report["main"]
        self.assertEqual((main["slots"], main["missingHistory"]), (days * 96 - 3, days * 96 - 4))
        self.assertEqual(main["broken"], main["slots"])
        self.assertEqual((main["signals"], main["n"]), (1, 0))

    def test_sparse_counts_match_grid_walk_and_do_not_read_past_end(self):
        bars = flat(CUT, CUT + 5 * M)
        mark(bars, CUT)
        rule = frozen(method="回调挂单", wait=15, pullback="1")
        sparse = model.verify(rule, bars)
        self.assertEqual(sparse["main"]["slots"], 3 * 96 - 4)
        # Extra future keys force the grid branch without supplying any test data.
        bars.update({t: [t, 100, 101, 99, 100] for t in range(END, END + 2 * DAY, M)})
        self.assertEqual(model.verify(rule, bars), sparse)

    def test_limit_expires_before_the_next_observation(self):
        bars = flat(CUT, END)
        mark(bars, CUT)
        bars[CUT + 15 * M] = [CUT + 15 * M, 100, 100, 99, 100]
        main = model.verify(frozen(method="回调挂单", wait=15, pullback="1"), bars)["main"]
        self.assertEqual((main["signals"], main["unfilled"], main["n"]), (1, 1, 0))

    def test_bar_entirely_beyond_limit_skips_trade_in_both_directions(self):
        for side in (-1, 1):
            bars = flat(CUT, END)
            for offset in (0, 15, 30, 45, 75):
                mark(bars, CUT + offset * M, side)
            # A potential fill four minutes in still occupies the next four slots.
            mid = 100 - 5 * side
            bars[CUT + 4 * M] = [CUT + 4 * M, mid, mid + 1, mid - 1, mid]
            opening = 100 - .5 * side
            bars[CUT] = [CUT, opening, max(opening, 100), min(opening, 100), 100]
            rule = frozen(method="回调挂单", wait=15, pullback="1")
            main = model.verify(rule, bars)["main"]
            self.assertEqual((main["signals"], main["ambiguous"], main["unfilled"]), (2, 1, 1))
            self.assertEqual((main["n"], main["netR"]), (0, 0))

    def test_fractional_limit_stop_and_target_on_both_sides(self):
        rule = frozen(method="回调挂单", wait=15, pullback=".125", stop=".375", target="1.6")
        rule["rates"] = dict.fromkeys(rule["rates"], "0")
        for side, entry, stop, target in ((1, 99.875, 99.50046875, 100.47425),
                                           (-1, 100.125, 100.50046875, 99.52425)):
            bars = flat(CUT, END)
            mark(bars, CUT, side)
            fill = CUT + 14 * M
            bars[fill] = [fill, 100, max(entry, 100), min(entry, 100), entry]
            bars[fill + M] = [fill + M, 100, max(100, target), min(100, target), target]
            row, = model.verify(rule, bars)["main"]["rows"]
            self.assertEqual(row["fill"], fill)
            self.assertEqual([row[k] for k in ("entry", "stop", "target")],
                             [Decimal(str(x)) for x in (entry, stop, target)])
            self.assertEqual(row["r"], Decimal("1.6"))
            bars[fill + M] = [fill + M, 100, max(100, stop), min(100, stop), stop]
            row, = model.verify(rule, bars)["main"]["rows"]
            self.assertEqual((row["reason"], row["r"]), ("止损", -1))

    def test_frozen_costs_and_signals_without_any_historical_test_order(self):
        trades, paths, bars = training()
        zero = Rates(*(Decimal(0) for _ in range(4)))
        fitted = model.fit(trades, paths, bars, TZ, start=START, end=END, rates=zero)
        rule = json.loads(json.dumps(fitted["candidates"][0], default=str))
        market = flat(CUT, END)
        mark(market, CUT)
        mark(market, CUT + 15 * M)  # already in the first trade
        main = model.verify(rule, market)["main"]
        self.assertEqual((main["signals"], main["n"], main["netR"]), (1, 1, 0))
        self.assertEqual(main["rows"][0]["end"], CUT + 59 * M)
        self.assertEqual(main["rows"][0]["reason"], "到期")

    def test_control_uses_its_own_side_and_identical_fees(self):
        bars = flat(CUT, END)
        mark(bars, CUT)
        bars[CUT - M] = [CUT - M, 100, 103, 99, 100]
        bars[CUT] = [CUT, 100, 101, 100, 100]
        bars[CUT + 14 * M] = [CUT + 14 * M, 100, 100, 99, 100]
        report = model.verify(frozen(), bars)
        self.assertEqual(report["main"]["netR"], Decimal(".9098"))
        self.assertEqual(report["baseline"]["netR"], Decimal("-1.1407"))

    def test_bidirectional_cost_gap_drawdown_and_segments(self):
        bars = flat(CUT, END)
        for i, (at, side) in enumerate(((0, 1), (300, -1), (1440, 1), (1740, -1))):
            t = CUT + at * M
            mark(bars, t, side)
            prices = [(100, 101, 100, 100), (102, 103, 98, 100),
                      (100, 100, 99, 100), (100, 100, 99, 100)][i]
            bars[t + M] = [t + M, *prices]
        rule = frozen()
        report = model.verify(rule, bars)
        main = report["main"]
        self.assertEqual(main["n"], 4)
        self.assertEqual([s["n"] for s in main["segments"]], [2, 2])
        self.assertEqual(main["costR"], Decimal(".4607"))
        self.assertEqual(main["netR"], Decimal("-1.4607"))
        self.assertEqual(main["drawdownR"], Decimal("3.2807"))
        self.assertEqual(main["doubleR"], Decimal("-1.9214"))
        self.assertEqual(main["rows"][1]["reason"], "跳空止损")
        self.assertEqual(main["rows"][1]["exit"], 102)
        self.assertNotIn("rows", report["baseline"])
        self.assertEqual(model.verify(json.loads(json.dumps(rule)), bars), report)

    def test_gaps_double_touches_and_window_end(self):
        bars = flat(CUT, END)
        for t in (CUT, CUT + DAY, END - 15 * M):
            mark(bars, t)
        bars[CUT] = [CUT, 100, 101, 99, 100]
        del bars[CUT + DAY + M]
        bars[CUT + DAY + 2 * M] = [CUT + DAY + 2 * M, 100, 101, 99.5, 100]
        bars[END] = [END, 100, 101, 99.5, 100]
        report = model.verify(frozen(), bars)
        main = report["main"]
        self.assertEqual((main["n"], main["ambiguous"], main["unfinished"]), (0, 1, 1))
        self.assertGreater(main["broken"], main["missingHistory"])
        self.assertEqual(report["expected"] - report["present"], 1)
        self.assertIn("缺口", report["reason"])

    def test_limit_order_first_bar_and_expiry(self):
        rule = frozen(side="做多", method="回调挂单", wait=15, pullback="1")
        bars = flat(CUT, END)
        for t in (CUT, CUT + DAY):
            mark(bars, t)
        bars[CUT + 4 * M] = [CUT + 4 * M, 100, 101, 99, 99.5]
        main = model.verify(rule, bars)["main"]
        self.assertEqual((main["n"], main["ambiguous"], main["unfilled"]), (0, 1, 1))
        self.assertEqual(main["netR"], 0)
        # A close through target proves a post-fill hit on this candle.
        bars[CUT + 4 * M][4] = 100
        settled = model.verify(rule, bars)["main"]
        self.assertEqual(settled["rows"][0]["fill"], CUT + 4 * M)
        self.assertEqual(settled["rows"][0]["entry"], 99)
        self.assertEqual(settled["netR"], Decimal(".9598"))
