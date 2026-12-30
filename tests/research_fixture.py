"""Synthetic candles and decisions shared by local Edge and unit tests."""
from datetime import datetime
from decimal import Decimal
import json
import math
from pathlib import Path
from subprocess import run
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from modules.market import DAY, MINUTE, minute
from modules.orders import Inputs, Rates, Trade, zone
from modules.server import local_server
from modules.storage import Storage

TZ = zone("UTC+8")
START = minute(datetime(2024, 2, 1, tzinfo=TZ))
INST = "BTC-USDT-SWAP"


def iso(t):
    return datetime.fromtimestamp(t / 1000, TZ).isoformat()


def curve(i):
    return round(100 + math.cos(i / 37) * 1.2 + math.sin(i / 220) * 2 + math.cos(i / 6) * .3 + i / 12000, 4)


def synthetic(root):
    data, cache = root / "data", root / ".market-cache"
    cache.mkdir(exist_ok=True)
    archive = Storage(data)
    files = {}
    for t in range(START - 4 * DAY, START + 7 * DAY, MINUTE):
        i = (t - START) // MINUTE
        a, b = curve(i), curve(i + 1)
        files.setdefault(t // DAY, []).append([t, a, round(max(a, b) + .07, 4), round(min(a, b) - .06, 4), b])
    for d, rows in files.items():
        (cache / f"{INST}-1m-{d}.json").write_text(json.dumps(rows), "utf-8")
    rows = []
    for i in range(42):
        at = START + (i * 130 + 17) * MINUTE
        s = -1 if i % 3 == 2 else 1
        entry = Decimal(str(curve(i * 130 + 17)))
        trade = Inputs("BTCUSDT.P", "做多" if s > 0 else "做空", "回调挂单" if i % 4 else "趋势追单",
                       iso(at), iso(at + 36 * MINUTE), str(entry), str(entry + (s if i % 2 else -s)),
                       str(entry - s), str(entry + 2 * s), "25", note="等二次确认" if i % 2 else "测试 <svg onload=alert(1)>",
                       tags=("欧盘", "反弹") if i % 3 else ("亚洲",), grade="A" if i % 2 else "B")
        rows.append(Trade(f"00000000-abcd-4567-a000-{i:012d}", trade, Rates(), iso(at), iso(at)))
    archive._write_trades(rows)
    return data


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        with local_server(synthetic(Path(tmp))) as url:
            run(["node", "tests/research_ui.cjs", url, *sys.argv[1:]], check=True)
