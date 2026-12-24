"""Optional Edge integration test. Run from the project root with Playwright available to Node."""
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
from unittest.mock import patch
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from modules.market import MINUTE
from modules.orders import Inputs
from modules.server import local_server
from modules.storage import Storage


def prices(start, end, inst):
    return [[t, 100, 105, 95, 101] for t in range(start, end, MINUTE)]


if __name__ == "__main__":
    with TemporaryDirectory() as tmp, patch("modules.market.pages", prices):
        data = Path(tmp) / "data"
        store = Storage(data)
        for i, price in enumerate(("104", "103", "101", "98")):
            short = i == 2
            store.save_trade(Inputs(
                "BTCUSDT.P", "做空" if short else "做多", "趋势追单" if i == 3 else "回调挂单",
                f"2024-01-01T0{i}:00:00+00:00", f"2024-01-01T0{i}:05:30+00:00",
                "100", price, "102" if short else "98", "96" if short else "104",
                "10", tags=("甲", "乙") if short else ("甲",)))
        with local_server(data) as url:
            run(["node", "tests/ui.cjs", url], check=True)
