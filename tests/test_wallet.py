from dataclasses import asdict
from decimal import Decimal as D
from datetime import timezone, timedelta
from pathlib import Path
from unittest.mock import patch
from tempfile import TemporaryDirectory
import unittest

from modules.orders import Inputs
from modules.server import Journal
from modules.wallet import DEFAULT, ladder, adjust, Wallet, previous_closes


class WalletTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)
        self.j = Journal(self.path)
        s = self.j.snapshot()["settings"]
        s["rates"] = dict.fromkeys(s["rates"], "0")
        self.j.update("settings", s)

    def wallet(self):
        return self.j.snapshot()["wallet"]

    def change(self, kind, **payload):
        return self.j.update("wallet", dict(revision=self.wallet()["revision"], kind=kind, **payload))

    def save(self, day, price="104", pending=False, original=None):
        raw = Inputs("BTCUSDT.P", "做多", "回调挂单", f"2021-01-{day:02}T00:00:00",
                     f"2021-01-{day:02}T01:00:00", "100", price, "99", "104", "999",
                     entry_status="挂单未成交" if pending else "")
        body = dict(inputs=asdict(raw), images=[], removed=[])
        if original:
            body.update(id=original.id, revision=original.updated_at)
        uid = self.j.update("save", body)["id"]
        return next(t for t in self.j.store.list_trades() if t.id == uid)

    def test_calendar_balances_use_local_days_and_carry_over_gaps(self):
        entries = [dict(kind="opening", balance=D(300)),
                   dict(kind="trade", time="2025-01-31T15:59:00Z", amount=D(50)),
                   dict(kind="trade", time="2025-01-31T16:00:00Z", amount=D(-10)),
                   dict(kind="deposit", time="2025-02-04T01:00:00Z", amount=D(100)),
                   dict(kind="trade", time="2025-02-06T00:00:00Z", amount=D(25))]
        base = previous_closes(entries, timezone(timedelta(hours=8)))
        self.assertEqual(base["2025-01-31"], 300)
        self.assertEqual(base["2025-02-01"], 350)
        self.assertEqual(base["2025-02-03"], 340)
        self.assertEqual(base["2025-02-06"], 440)

    def test_withdrawal_during_replay_affects_next_day_not_earlier_days(self):
        self.save(1)
        self.change("withdraw", amount=50)
        self.save(3, "99")
        base = self.wallet()["previousCloses"]
        self.assertEqual(base["2021-01-01"], 300)
        self.assertEqual(base["2021-01-03"], 270)

    def test_transfers_use_replay_boundary_including_consecutive_and_trailing(self):
        self.change("deposit", amount="20")
        self.assertIsNone(self.wallet()["entries"][1]["time"])
        first = self.save(9)
        self.change("withdraw", amount="50")
        self.change("deposit", amount="10")
        entries = self.wallet()["entries"]
        self.assertEqual(entries[1]["timing"], "before")
        self.assertEqual(entries[1]["time"], entries[2]["time"])
        self.assertEqual(entries[2]["id"], first.id)
        for e in entries[3:]:
            self.assertEqual(e["time"], entries[2]["time"])
            self.assertEqual(e["timing"], "after")
        self.save(11)
        replay = self.wallet()
        self.assertEqual(replay["previousCloses"]["2021-01-09"], 320)
        self.assertEqual(replay["previousCloses"]["2021-01-11"], 300)
        self.assertEqual(replay["entries"][3]["time"], entries[2]["time"])
        self.assertEqual(replay["details"][first.id]["sequence"], 2)

    def test_switches(self):
        k, rows = 0, ladder(DEFAULT)
        for balance, risk in [(299, 5), (0, 5), (-5, 5), (D("499.999"), 5),
                              (500, 7.5), (490, 7.5), (485, 5), (499, 5), (500, 7.5)]:
            k = adjust(rows, k, balance, "trade")
            self.assertEqual(rows[k][1], risk)
        for i in range(1, 22):
            self.assertEqual(adjust(rows, i-1, rows[i][0], "trade"), i)
            self.assertEqual(adjust(rows, i, rows[i][2], "trade"), i-1)
        self.assertEqual(adjust(rows, 0, 20000, "trade"), 1)
        self.assertEqual(adjust(rows, 0, 20000, "deposit"), 21)

    def test_lock_and_rules(self):
        self.change("rules", initial="950", rows=DEFAULT)
        order = self.save(1, pending=True)
        self.assertEqual(order.inputs.risk, "12.5")
        self.change("withdraw", amount=500)
        self.assertEqual(self.wallet()["risk"], 5)
        self.change("deposit", amount=50)
        self.assertEqual(self.wallet()["risk"], D("7.5"))
        rows = list(DEFAULT)
        rows[1] = (500, 8, 485)
        self.change("rules", initial=950, rows=rows)
        self.assertEqual(self.wallet()["risk"], 8)
        self.assertEqual(len(self.wallet()["entries"]), 3)
        self.j = Journal(self.path)
        edited = self.save(1, original=order)
        self.assertEqual(edited.inputs.risk, "12.5")
        self.assertEqual(self.wallet()["details"][edited.id]["version"], 1)
        other = self.save(2)
        self.assertEqual(other.inputs.risk, "8")
        self.assertEqual(self.wallet()["details"][other.id]["version"], 2)
        with self.assertRaises(ValueError):
            self.change("rules", initial=300, rows=DEFAULT)

    def test_cash_sequence_and_corrections(self):
        first = self.save(10)
        self.change("withdraw", amount="50")
        self.change("deposit", amount="10")
        last = self.save(2, "99")
        self.assertEqual([e["balance"] for e in self.wallet()["entries"]], [300,320,270,280,275])
        self.assertEqual(self.wallet()["details"][last.id]["cumR"], -1)
        self.assertEqual(self.wallet()["details"][first.id]["cumR"], 3)
        edited = self.save(10, "102", original=first)
        self.assertEqual(self.wallet()["balance"], 265)
        self.j.update("delete", dict(id=edited.id, revision=edited.updated_at))
        self.assertEqual(self.wallet()["balance"], 255)

    def test_failed_creation_does_not_book_or_lock(self):
        for name, obj in [("_write_trades", self.j.store), ("write", Wallet)]:
            with patch.object(obj, name, side_effect=OSError("no space")):
                with self.assertRaises(OSError):
                    self.save(1)
            self.assertEqual(self.j.store.list_trades(), [])
            self.assertFalse(self.wallet()["locked"])

    def test_first_order_permanent_lock(self):
        order = self.save(1, pending=True)
        self.j.update("delete", dict(id=order.id, revision=order.updated_at))
        self.assertTrue(Journal(self.path).snapshot()["wallet"]["locked"])
        with self.assertRaises(ValueError):
            self.change("rules", initial=500, rows=DEFAULT)

    def test_preview_isolation_double_submit_and_invalid_amounts(self):
        body = dict(revision=self.wallet()["revision"], kind="deposit", amount="242.18")
        self.assertEqual(self.j.update("wallet-preview", body)["tier"], 2)
        self.assertFalse(self.wallet()["locked"])
        self.j.update("wallet", body)
        with self.assertRaises(ValueError):
            self.j.update("wallet", body)
        for amount in ("-1", "", "0", "Infinity", "NaN", "542.181"):
            with self.assertRaises(ValueError):
                self.change("withdraw", amount=amount)
        self.change("withdraw", amount=60)
        self.assertEqual(self.wallet()["risk"], 5)
        self.change("deposit", amount=20)
        self.assertEqual(self.wallet()["balance"], D("502.18"))
        self.assertEqual(self.wallet()["risk"], D("7.5"))
        self.assertEqual(len(self.wallet()["entries"]), 4)

    def test_invalid_ladder_and_preferences(self):
        for bad in [(500, 4, 485), (500, 6, 501), (500, 6, 299), (500, 11, 485)]:
            with self.assertRaises(ValueError):
                self.change("rules", initial=300, rows=[DEFAULT[0], bad, *DEFAULT[2:]])
        self.j.update("preferences", {"light": True})
        self.j.update("preferences", {"size": 100})
        self.assertEqual(Journal(self.path).preferences(), dict(light=True, size=100))
