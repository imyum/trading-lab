"""Disposable entry-study and wallet history. Run with --preview for a local URL."""
from contextlib import contextmanager
from dataclasses import asdict
from datetime import datetime
import json
from math import sin
from pathlib import Path
from subprocess import run
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from modules.market import DAY, MINUTE, minute
from modules.orders import Inputs, PENDING_ENTRY, zone
from modules.server import Journal, local_server
from modules.wallet import DEFAULT

TZ = zone("UTC+8")
START = minute(datetime(2025, 3, 3, tzinfo=TZ))
INST = "BTC-USDT-SWAP"

# Each row is one local trading day at 08:00, 14:00 and 20:00.
# Reserve the final three days for replay, including one failed breakout.
DAYS = (
    ("A", "SL", "SL"),
    ("A", "saved", "more"),
    ("A", "SL", "B1"),
    ("B3", "saved", "A"),
    ("B2", "SL", "less"),
    ("more", "saved", "A"),
    ("A", "SL", "flat"),
    ("B1", "SL", "A"),
    ("B3", "saved", "less"),
    ("A", "failed", "more"),
)

# Minute of actual exit, signed move from entry, minute of plan touch, review.
PATHS = {
    "A": (10, 1, 10, "按初始目标止盈。"),
    "B1": (7, .58, 12, "冲高后提前锁定部分收益。"),
    "B2": (7, .14, 12, "回到成本附近，平仓观望。"),
    "B3": (7, -.34, 103, "短线结构破坏，提前离场。"),
    "SL": (10, -1, 10, "按原计划止损。"),
    "failed": (10, -1, 10, "突破后反向运行，按计划止损。"),
    "saved": (7, -.34, 12, "突破失败，主动控制损失。"),
    "more": (12, 1.46, 7, "到达目标后跟随动量，延后止盈。"),
    "less": (12, .38, 7, "触及目标后继续持有，回撤时离场。"),
    "flat": (12, 1, 7, "续持后回到原目标离场。"),
    "double": (9, -.12, 5, "同一分钟内上下沿均被触及。"),
}


def iso(t):
    return datetime.fromtimestamp(t / 1000, TZ).isoformat()


def at(day, hour):
    return START + day * DAY + hour * 60 * MINUTE


def market(cache, orders):
    # Continuous UTC files cover the 72-hour chart history and 7-day follow-up.
    first = START // DAY - 3
    last = START // DAY + len(DAYS) + 7
    prices = {}
    for t in range(first * DAY, (last + 1) * DAY + MINUTE, MINUTE):
        i = (t - START) // MINUTE
        prices[t] = round(100 + .23 * sin(i / 37) + .12 * sin(i / 9) + .03 * sin(i / 3), 4)
    doubles = set()
    for t, side, kind in orders:
        if kind == "pending":
            continue
        leave, move, touch, _ = PATHS[kind]
        if kind not in ("SL", "saved", "double"):
            # A directional break of the prior 14 bars, known before the order.
            for n in range(-19, 0):
                prices[t + n * MINUTE] = round(100 + side * (-.12 + .015 * n + .03 * sin(n)), 4)
        else:
            prices[t - MINUTE] = 100
        # Interpolate between known closes. Bar n opens at n and closes at n+1.
        knots = {0: 0, leave + 1: move}
        if kind in ("saved", "B3"):
            knots.update({6: 0, 7: -.28})
        if kind == "B3":
            knots.update({18: -.42, 36: -.21, 58: .14, 72: .02, 87: .48, 100: .61})
        if kind == "flat":
            knots[10] = 1.25
        if kind == "double":
            doubles.add(t + touch * MINUTE)
        else:
            knots[touch + 1] = -1 if kind in ("SL", "failed", "saved") else 1
        knots[max(knots) + 5] = 0
        points = sorted(knots.items())
        for (lo, a), (hi, b) in zip(points, points[1:]):
            for n in range(lo, hi):
                move = a + (b - a) * (n - lo) / (hi - lo)
                prices[t + n * MINUTE] = round(100 + side * (move + (.02 * sin(n) if n != lo else 0)), 4)
    for day in range(first, last + 1):
        rows = []
        for t in range(day * DAY, (day + 1) * DAY, MINUTE):
            a, b = prices[t], prices[t + MINUTE]
            wick = .045 + .01 * sin(t / MINUTE)
            high, low = round(max(a, b) + wick, 4), round(min(a, b) - wick, 4)
            if t in doubles:
                high, low = 101.1, 98.9
            rows.append([t, a, high, low, b])
        (cache / f"{INST}-1m-{day}.json").write_text(json.dumps(rows, separators=(",", ":")), "utf-8")


def seed(root):
    """Populate a new data directory and its sibling .market-cache, returning data."""
    root = Path(root)
    if root.exists() and any(root.iterdir()):
        raise ValueError("测试档案需要空目录。")
    cache = root.parent / ".market-cache"
    cache.mkdir(parents=True)
    journal = Journal(root)

    def wallet(kind, **params):
        revision = journal.snapshot()["wallet"]["revision"]
        journal.update("wallet", dict(kind=kind, revision=revision, **params))

    wallet("rules", initial=496, rows=DEFAULT)
    orders = [(at(day, hour), 1 if (day + slot) % 2 == 0 else -1, kind)
              for day, kinds in enumerate(DAYS) for slot, (hour, kind) in enumerate(zip((8, 14, 20), kinds))]
    orders.extend([(at(2, 2), 1, "double"), (at(5, 2), 1, "pending")])
    orders.sort()
    market(cache, orders)
    for t, side, kind in orders:
        if t == at(1, 20):
            wallet("deposit", amount=10, note="补充保证金")
        if t == at(4, 8):
            wallet("deposit", amount=450, note="追加练习资金")
        if t == at(6, 8):
            wallet("withdraw", amount=450, note="转回练习资金")
        if t == at(7, 8):
            wallet("rules", initial=496, rows=[(300, 6, None), (500, 8, 485), *DEFAULT[2:]])
        if kind == "pending":
            item = Inputs("BTCUSDT.P", "做多", "回调挂单", iso(t), "", "98", "", "97", "99",
                          entry_status=PENDING_ENTRY, note="回调未到挂单价，撤单。")
        else:
            leave, move, _, note = PATHS[kind]
            item = Inputs("BTCUSDT.P", "做多" if side > 0 else "做空", "趋势追单", iso(t),
                          iso(t + leave * MINUTE), "100", str(round(100 + side * move, 2)),
                          str(100 - side), str(100 + side), note=note,
                          grade="B" if kind == "A" else "A", tags=("突破", "日内"))
        uid = journal.update("save", dict(inputs=asdict(item), removed=[], images=[]))["id"]
        if kind in ("B3", "saved"):
            journal.update("study", dict(op="record", order=uid, inst=INST, time=t + leave * MINUTE,
                                        action="放弃", stage="主动离场", confidence=4,
                                        source="当时记录" if kind == "B3" else "回忆补录",
                                        reason="上一分钟收盘反向穿过突破区间，先平仓。",
                                        condition="价格重新站稳区间外再评估。"))
    return root


@contextmanager
def offline_server(data):
    with (patch("modules.market.pages", side_effect=OSError("offline")),
          patch("modules.splash_market.urlopen", side_effect=OSError("offline")),
          patch("modules.contracts.urlopen", side_effect=OSError("offline")),
          local_server(data) as url):
        yield url


if __name__ == "__main__":
    with TemporaryDirectory() as tmp, offline_server(seed(Path(tmp) / "data")) as url:
        if sys.argv[1:] == ["--preview"]:
            print(url, flush=True)
            try:
                input()
            except (EOFError, KeyboardInterrupt):
                pass
        else:
            run(["node", "tests/entry_ui.cjs", url, *sys.argv[1:]], check=True)
