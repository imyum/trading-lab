from dataclasses import replace
from datetime import date
from decimal import Decimal as D
import unittest

from modules.calculations import calculate
from modules.charts import risk_chart, session_map
from modules.orders import Inputs, PENDING_ENTRY, Rates, Trade, zone
from modules.statistics import DIMENSIONS, Filters, WEEK, filter_rows, group_rows, summarize

START = "2026-01-01T23:50:00+00:00"
BASE = Inputs("TEST", "做多", "回调挂单", START, "2026-01-02T00:05:00+00:00",
              "100", "110", "95", "110", "10")
ZERO = Rates(*(D(0) for _ in range(4)))
UTC = zone("UTC")


def row(key, rates=ZERO, **changes):
    trade = Trade(key, replace(BASE, **changes), rates, START, START)
    return trade, calculate(trade)


class ReviewTests(unittest.TestCase):
    def test_r_is_equal_weight_and_costs_use_snapshot(self):
        rows = [row("1", Rates()), row("2", risk="100", exit_price="95")]
        s = summarize(rows)
        self.assertEqual(s["gross_r"], 1)
        self.assertEqual(s["fee_r"], D(".0084"))
        self.assertEqual(s["net_r"], D(".9916"))
        self.assertEqual(s["avg_r"], s["median_r"])
        self.assertLess(s["net"], 0)
        self.assertEqual(s["max_dd_r"], 1)
        self.assertEqual(s["max_drawdown"], 100)
        self.assertEqual(s["dd_range"], (1, 2))

    def test_untimed_pending_invalid_and_no_data(self):
        bad = [row("x", entry_status=PENDING_ENTRY), row("y", exit_price=""), row("z", risk="-5")]
        s = summarize(bad)
        self.assertEqual(s["valid"], 0)
        self.assertIsNone(s["median_r"])
        self.assertIsNone(s["max_dd_r"])
        s = summarize([*bad, row("1", exit_time="")])
        self.assertEqual((s["net_r"], s["untimed"], s["curve"]), (2, 1, []))
        self.assertEqual(group_rows(bad, ("交易方向",), UTC), {})

    def test_drawdown_includes_first_loss_and_ties_are_stable(self):
        rows = [row("c"), row("b", exit_price="95"), row("a", exit_price="95")]
        s = summarize(rows)
        self.assertEqual(s["dd_range"], (0, 2))
        self.assertEqual(s["max_dd_r"], 2)
        self.assertEqual([p["drawdown_r"] for p in s["curve"]], [1, 2, 0])
        chart = risk_chart(s["curve"], UTC, "滚动期望", 2)
        self.assertEqual(list(chart.data[0].y), [-1, .5])

    def test_cross_groups_dedup_tags_keep_missing(self):
        rows = [row("x", tags=("A", "A", "B")), row("y", take_profit="", entry_time="")]
        groups = group_rows(rows, ("标签", "持仓时长"), UTC)
        self.assertEqual(groups[("A", "15–30 分")], rows[:1])
        self.assertEqual(groups[("B", "15–30 分")], rows[:1])
        self.assertEqual(groups[(None, None)], rows[1:])
        for dimension in DIMENSIONS:
            result = group_rows(rows, (dimension,), UTC)
            self.assertEqual(sum(map(len, result.values())), 3 if dimension == "标签" else 2)
        self.assertEqual(group_rows(rows, ("计划盈亏比",), UTC)[("2–3",)], rows[:1])

    def test_review_multiselect_and_missing_values(self):
        rows = [row("a", grade="A"), row("b", grade="B", mistake="自定义"),
                row("c", grade="C", mistake="追价"), row("d", mistake="追价"), row("e")]
        self.assertEqual(filter_rows(rows, Filters(grade=("",)), UTC), rows[3:])
        self.assertEqual(filter_rows(rows, Filters(mistake=("",)), UTC), [rows[0], rows[-1]])
        f = Filters(grade=("A", "B", ""), mistake=("追价", "自定义"))
        self.assertEqual(filter_rows(rows, f, UTC), [rows[1], rows[3]])
        self.assertEqual(filter_rows(rows, Filters(grade=("",), mistake=("",)), UTC), rows[-1:])

    def test_filters_dates_notes_and_tags(self):
        rows = [row("x", tags=("A", "B"), note="My Breakout"), row("y")]
        self.assertEqual(filter_rows(rows, Filters(query="breakOUT", tags=("C", "B")), UTC), rows[:1])
        self.assertEqual(filter_rows(rows, Filters(untagged=True), UTC), rows[1:])
        since = Filters(start=date(2026, 1, 2))
        self.assertEqual(filter_rows(rows, since, UTC), [])
        self.assertEqual(filter_rows(rows, replace(since, by_close=True), UTC), rows)
        self.assertEqual(filter_rows(rows, since, zone("UTC+8")), rows)
        groups = group_rows(rows, ("开仓星期", "开仓小时"), zone("UTC+8"))
        self.assertEqual(groups[("周五", "07:00")], rows)
        chart = session_map({("周五", 4): (0, 2)}, WEEK, 4)
        self.assertIsNone(chart.data[0].z[4][0])
        self.assertEqual(chart.data[0].z[4][1], 0)
