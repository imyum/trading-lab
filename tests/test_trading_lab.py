import csv
import json
from dataclasses import replace
from datetime import date
from decimal import Decimal
from io import BytesIO
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from PIL import Image

from modules.calculations import calculate
from modules.charts import equity_figures, outcome_figure
from modules.orders import Inputs, PENDING_ENTRY, Rates, Settings, Trade, zone
from modules.statistics import Filters, classify, filter_rows, group_by_close_day, summarize
from modules.storage import Storage

D = Decimal
ENTRY = "2024-01-02T09:00:12+08:00"
EXIT = "2024-01-02T09:05:30+08:00"
LONG = Inputs("BTCUSDT.P", "做多", "回调挂单", ENTRY, EXIT, "100", "120.00", "95", "120", "10")
SHORT = Inputs("ETHUSDT.P", "做空", "趋势追单", ENTRY, "2024-01-02T09:06:00+08:00",
               "200", "210.0", "210", "180", "30")
OTHER = replace(LONG, exit_price="105", stop_loss="90", take_profit="", risk="5", exit_time="")


def make_trade(data=LONG, rates=Rates()):
    return Trade("sample", data, rates, ENTRY, ENTRY)


def png():
    buffer = BytesIO()
    Image.new("RGB", (8, 4), "blue").save(buffer, format="PNG")
    return buffer.getvalue()


class Calculations(unittest.TestCase):
    def test_long_maker_take_profit(self):
        result = calculate(make_trade())
        self.assertEqual((result.entry_type, result.exit_type, result.exit_reason), ("Maker", "Maker", "初始止盈"))
        self.assertEqual(result.quantity, D(2))
        self.assertEqual((result.entry_value, result.exit_value), (D(200), D(240)))
        self.assertEqual(result.planned_rr, D(4))
        self.assertEqual(result.price_risk, D(5))
        self.assertEqual(result.stop_ratio, D(".05"))
        self.assertEqual((result.entry_fee, result.exit_fee), (D(".04"), D(".048")))
        self.assertEqual(result.slippage, D(0))
        self.assertEqual((result.gross, result.net, result.net_r), (D(40), D("39.912"), D("3.9912")))
        self.assertEqual(result.duration.total_seconds(), 318)

    def test_short_taker_stop_loss(self):
        result = calculate(make_trade(SHORT))
        self.assertEqual((result.entry_type, result.exit_type, result.exit_reason), ("Taker", "Taker", "初始止损"))
        self.assertEqual(result.quantity, D(3))
        self.assertEqual((result.entry_fee, result.exit_fee), (D(".30"), D(".315")))
        self.assertEqual((result.entry_slippage, result.exit_slippage), (D(".12"), D(".126")))
        self.assertEqual((result.gross, result.net), (D(-30), D("-30.861")))

    def test_other_exit_without_target_or_time(self):
        result = calculate(make_trade(OTHER))
        self.assertEqual((result.exit_reason, result.exit_type), ("其他出场", "Taker"))
        self.assertEqual(result.net, D("2.45325"))
        self.assertIsNone(result.duration)
        self.assertIsNone(result.planned_rr)

    def test_exact_break_even_with_repeating_quantity(self):
        rates = Rates(maker_fee=D(".05"), taker_fee=D(0), taker_slippage=D(0))
        result = calculate(make_trade(replace(OTHER, stop_loss="97", risk="1"), rates))
        self.assertEqual(result.net, D(0))
        self.assertEqual(result.status, "保本")

    def test_partial_derivations_and_draft(self):
        empty = calculate(make_trade(Inputs()))
        self.assertEqual(empty.status, "数据不完整")
        self.assertIsNone(empty.quantity)
        partial = calculate(make_trade(replace(LONG, direction="", exit_price="")))
        self.assertEqual(partial.quantity, D(2))
        self.assertEqual(partial.entry_fee, D(".04"))
        self.assertEqual(partial.planned_rr, D(4))
        self.assertIsNone(partial.exit_fee)
        self.assertIsNone(partial.net)

    def test_invalid_directional_prices_time_and_nonfinite(self):
        examples = [
            replace(LONG, risk="NaN"), replace(LONG, entry_price="0"), replace(LONG, stop_loss="100"),
            replace(LONG, stop_loss="105"), replace(LONG, take_profit="90"),
            replace(SHORT, stop_loss="190"), replace(SHORT, take_profit="210"),
            replace(LONG, exit_time="2024-01-01T09:00:00+08:00"), replace(LONG, entry_time="invalid"),
        ]
        for data in examples:
            with self.subTest(data=data):
                result = calculate(make_trade(data))
                self.assertEqual(result.status, "数据无效")
                self.assertTrue(result.errors)
                self.assertIsNone(result.net)


class Persistence(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.store = Storage(self.root)

    def test_crud_restart_screenshot_unicode_and_backup(self):
        data = replace(LONG, note='首次复盘, "保留引号"\n第二行')
        order = self.store.save_trade(data, images=(png(), png()))
        reopened = Storage(self.root)
        self.assertEqual(reopened.list_trades(), [order])
        self.assertTrue(reopened.csv_path.read_bytes().startswith(b"\xef\xbb\xbf"))
        before = reopened.csv_path.read_bytes()
        path = reopened.screenshot_path(order.id, order.screenshots[0])
        with Image.open(path) as image:
            self.assertEqual(image.size, (8, 4))
        edited = reopened.save_trade(
            replace(data, symbol="NEW.P"), original=order, removed=order.screenshots[:1],
        )
        self.assertEqual(edited.id, order.id)
        self.assertEqual(edited.screenshots, order.screenshots[1:])
        self.assertEqual(edited.created_at, order.created_at)
        self.assertIn(before, [file.read_bytes() for file in reopened.backups.glob("*.csv")])
        reopened.delete_trade(edited)
        self.assertTrue(path.exists())
        self.assertTrue(reopened.screenshot_path(order.id, order.screenshots[1]).exists())
        self.assertEqual(Storage(self.root).list_trades(), [])
        self.assertEqual(Storage(self.root).read_settings().used_symbols, ("BTCUSDT.P", "NEW.P"))

    def test_snapshot_separation_and_empty_order(self):
        first = self.store.save_trade(LONG)
        new_settings = Settings(Rates(maker_fee=D(".01")), "ETHUSDT.P", "UTC-5", "U")
        self.store.save_settings(new_settings)
        reopened = Storage(self.root)
        self.assertEqual(reopened.read_settings(), new_settings)
        edited = reopened.save_trade(replace(LONG, note="edited"), original=first)
        second = reopened.save_trade(LONG)
        empty = reopened.save_trade(Inputs())
        self.assertEqual(edited.rates, Rates())
        self.assertEqual(second.rates, new_settings.rates)
        self.assertEqual(calculate(edited).net, D("39.912"))
        self.assertEqual(calculate(second).net, D("35.6"))
        self.assertEqual(calculate(empty).status, "数据不完整")

    def legacy_csv(self, omit=()):
        with self.store.csv_path.open(encoding="utf-8-sig", newline="") as stream:
            reader = csv.DictReader(stream)
            legacy_keys = ["notes" if k == "note" else k for k in reader.fieldnames
                           if k not in ("grade", "mistake", *omit)]
            records = list(reader)
        for row in records:
            row["notes"] = row.pop("note")
        with self.store.csv_path.open("w", encoding="utf-8-sig", newline="") as stream:
            writer = csv.DictWriter(stream, legacy_keys, extrasaction="ignore")
            writer.writeheader()
            writer.writerows(records)

    def test_migrate_review_once_and_preserve_backup(self):
        a = self.store.save_trade(replace(LONG, note='原文, "引号"\n第二行', tags=("甲",)), images=(png(),))
        b = self.store.save_trade(replace(SHORT, note="重复"))
        self.legacy_csv()
        before = self.store.csv_path.read_bytes()
        legacy = self.root / "review-v2.json"
        legacy.write_text(json.dumps({a.id: dict(note="笔记", next="计划", grade="B", mistake="追价"),
                                      b.id: dict(note="重复")}))
        store = Storage(self.root)
        expected = replace(a, inputs=replace(a.inputs, note=a.inputs.note+"\n\n笔记\n\n计划", grade="B", mistake="追价"))
        self.assertEqual(store.list_trades(), [expected, b])
        backup, = store.backups.glob("before-review-*")
        self.assertEqual((backup / "trades.csv").read_bytes(), before)
        self.assertEqual((backup / legacy.name).read_bytes(), legacy.read_bytes())
        cleared = store.save_trade(replace(expected.inputs, note="", grade="", mistake=""), original=expected)
        self.assertEqual(Storage(self.root).list_trades(), [cleared, b])
        self.assertEqual(list(store.backups.glob("before-review-*")), [backup])

    def test_pending_entry_with_legacy_csv_and_later_fill(self):
        existing = self.store.save_trade(SHORT)
        self.legacy_csv(("entry_status", "tags"))
        self.assertEqual(self.store.list_trades(), [existing])
        pending = self.store.save_trade(replace(LONG, entry_status=PENDING_ENTRY), images=(png(),))
        self.assertEqual(Storage(self.root).list_trades(), [existing, pending])
        result = calculate(pending)
        self.assertEqual(result.status, PENDING_ENTRY)
        self.assertEqual(result.entry_time.isoformat(), ENTRY)
        self.assertEqual(result.exit_time.isoformat(), EXIT)
        self.assertEqual(result.duration.total_seconds(), 318)
        self.assertEqual((result.exit_reason, result.risk, result.planned_rr), ("初始止盈", D(10), D(4)))
        self.assertEqual((result.gross, result.net), (0, 0))
        self.assertEqual(result.quantity, D(2))
        partial = calculate(make_trade(Inputs(entry_status=PENDING_ENTRY, entry_time=ENTRY)))
        self.assertEqual((partial.entry_time.isoformat(), partial.exit_time, partial.net), (ENTRY, None, 0))
        self.assertIsNone(partial.planned_rr)
        self.assertIsNone(result.entry_fee)
        rows = [(existing, calculate(existing))]
        mixed = [*rows, (pending, result)]
        self.assertEqual(summarize(mixed), {**summarize(rows), "total": 2, "pending_entry": 1})
        self.assertEqual(classify(mixed, "交易标的"), classify(rows, "交易标的"))
        self.assertEqual(filter_rows(mixed, Filters(status=(PENDING_ENTRY,)), zone("UTC")), [(pending, result)])
        filled = self.store.save_trade(LONG, original=pending)
        self.assertEqual((filled.id, filled.screenshots), (pending.id, pending.screenshots))
        self.assertEqual(calculate(filled).status, "盈利")

    def test_backup_limit_and_stale_edit(self):
        original = self.store.save_trade(LONG)
        current = original
        for index in range(12):
            current = self.store.save_trade(replace(LONG, note=str(index)), original=current)
        self.assertEqual(len(list(self.store.backups.glob("*.csv"))), 10)
        with self.assertRaisesRegex(ValueError, "另一页面"):
            self.store.delete_trade(original)
        self.assertEqual(self.store.list_trades(), [current])

    def test_smallest_accepted_percentage_survives_a_restart(self):
        settings = Settings(rates=Rates(maker_fee=D("1e-34")))
        self.store.save_settings(settings)
        reopened = Storage(self.root)
        self.assertEqual(reopened.read_settings().rates, settings.rates)
        reopened.save_trade(LONG)
        self.assertEqual(Storage(self.root).list_trades()[0].rates, settings.rates)

    def test_failed_commit_leaves_old_csv_and_rolls_back_new_image(self):
        order = self.store.save_trade(LONG, images=(png(),))
        original_csv = self.store.csv_path.read_bytes()
        with patch.object(self.store, "_write_trades", side_effect=OSError("test write failure")):
            with self.assertRaises(OSError):
                self.store.save_trade(OTHER, original=order, images=(png(),))
        self.assertEqual(self.store.csv_path.read_bytes(), original_csv)
        self.assertEqual(len(list(self.store.screenshots.rglob("*.png"))), 1)
        self.assertEqual(self.store.list_trades(), [order])

    def test_invalid_image_and_corrupt_csv_are_recoverable(self):
        with self.assertRaisesRegex(ValueError, "截图损坏"):
            self.store.save_trade(LONG, images=(b"not an image",))
        self.assertEqual(self.store.list_trades(), [])
        self.store.csv_path.write_text("bad header\n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "表头不匹配"):
            self.store.save_trade(LONG)
        self.assertEqual(self.store.csv_path.read_text(encoding="utf-8"), "bad header\n")


class Statistics(unittest.TestCase):
    def test_calendar_groups_valid_trades_at_local_close(self):
        close = "2024-01-31T16:00:00+00:00"
        inputs = [replace(LONG, exit_time=close), replace(SHORT, exit_time=close), OTHER,
                  replace(LONG, entry_status=PENDING_ENTRY), Inputs(exit_time=close)]
        rows = [(trade, calculate(trade)) for trade in map(make_trade, inputs)]
        for tz, day in [("UTC+8", date(2024, 2, 1)), ("UTC", date(2024, 1, 31))]:
            days, untimed = group_by_close_day(rows, zone(tz))
            self.assertEqual(list(days), [day])
            self.assertEqual(untimed, 1)
            self.assertEqual(len(days[day]), 2)
            self.assertEqual(sum(result.net for _, result in days[day]), D("9.051"))

    def setUp(self):
        trades = [
            make_trade(SHORT), make_trade(OTHER), make_trade(LONG),
            make_trade(replace(LONG, risk="")), make_trade(replace(LONG, risk="-1")),
        ]
        self.rows = [(replace(trade, id=str(idx)), calculate(trade)) for idx, trade in enumerate(trades)]

    def test_equity_and_classification_use_amounts(self):
        result = summarize(self.rows)
        self.assertEqual((result["total"], result["valid"], result["incomplete"], result["invalid"]), (5, 3, 1, 1))
        self.assertEqual((result["wins"], result["losses"], result["flat"]), (2, 1, 0))
        self.assertEqual(result["net"], D("11.50425"))
        self.assertEqual(result["risk"], D(45))
        self.assertEqual(result["fees"], D(".73925"))
        self.assertEqual(result["slippage"], D(".2565"))
        self.assertEqual(result["max_drawdown"], D("30.861"))
        self.assertEqual((result["longest_win"], result["longest_loss"]), (1, 1))
        self.assertEqual(result["untimed"], 1)
        self.assertEqual([point["cumulative_net"] for point in result["curve"]], [D("39.912"), D("9.051")])
        group = next(row for row in classify(self.rows, "交易方向") if row["name"] == "做空")
        self.assertEqual((group["count"], group["net"], group["costs"]), (1, D("-30.861"), D(".861")))
        figures = equity_figures(result["curve"], zone("UTC+8"), "USDT")
        self.assertEqual(list(figures[0].data[0].y), [0, 39.912, 9.051])
        self.assertEqual(list(figures[1].data[0].y), [0, 40, 10])
        self.assertEqual(list(figures[2].data[0].y), [0, 0, 30.861])
        self.assertEqual(list(figures[3].data[0].y), [39.912, -30.861])
        self.assertEqual(list(outcome_figure(result).data[0].values), [2, 1, 0])

    def test_zero_divisors_break_even_filters_and_opening_loss(self):
        self.assertIsNone(summarize([])["win_rate"])
        chosen = filter_rows(self.rows, Filters(start=date(2024, 1, 2), direction=("做空",)), zone("UTC+8"))
        self.assertEqual(len(chosen), 1)
        self.assertEqual(summarize(chosen)["max_drawdown"], D("30.861"))
        winner = filter_rows(self.rows, Filters(reason=("初始止盈",), status=("盈利",)), zone("UTC+8"))
        flat = make_trade(replace(OTHER, exit_price="100"), Rates(D(0), D(0), D(0), D(0)))
        s = summarize([*winner, (flat, calculate(flat))])
        self.assertEqual((s["valid"], s["flat"], s["win_rate"], s["profit_factor"]), (2, 1, D(".5"), D("Infinity")))
        self.assertIsNone(s["avg_rr"])


if __name__ == "__main__":
    unittest.main()
