"""An isolated multi-day desktop fixture for the optimizer worker."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from modules.orders import Inputs, Trade
from modules.server import local_server
from modules.storage import Storage


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        data = Path(tmp) / "data"
        store = Storage(data)
        rates = store.read_settings().rates
        trades = []
        for i in range(180):
            start = datetime(2025, 1, 1, tzinfo=timezone.utc) + timedelta(hours=i * 4)
            end = start + timedelta(minutes=80)
            inputs = Inputs("BTCUSDT.P", "做多", "回调挂单" if i % 3 else "趋势追单",
                            start.isoformat(), end.isoformat(), "100", "99" if i % 5 < 3 else "102",
                            "99", str(102 + i % 3), "5")
            trades.append(Trade(str(uuid4()), inputs, rates, start.isoformat(), end.isoformat()))
        store._write_trades(trades)
        with patch("modules.market.pages", side_effect=OSError("offline")), local_server(data) as url:
            run(["node", "tests/optimizer_ui.cjs", url], check=True)
