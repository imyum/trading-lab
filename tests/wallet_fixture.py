"""Run wallet_ui.cjs against a disposable library, optionally copying a local CSV."""
from pathlib import Path
from shutil import copyfile
from subprocess import run
from tempfile import TemporaryDirectory
from unittest.mock import patch
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from modules.orders import Inputs
from modules.server import local_server
from modules.storage import Storage


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        data = Path(tmp) / "data"
        store = Storage(data)
        cache = None
        if len(sys.argv) > 1:
            source = Path(sys.argv[1])
            copyfile(source / "trades.csv", store.csv_path)
            copyfile(source / "order-columns.json", data / "order-columns.json")
            cache = source.parent / ".market-cache"
        else:
            dates = ["2021-01-01", "2021-01-03", "2021-01-25", "2021-01-29",
                     "2021-02-01", "2021-02-25", "2023-01-01", "2023-01-12",
                     "2023-12-31", "2024-01-31", *(f"2024-02-{day:02}" for day in range(1, 26))]
            for date in dates:
                store.save_trade(Inputs(
                    "BTCUSDT.P", "做多", "回调挂单", f"{date}T00:00:00+00:00",
                    f"{date}T01:00:00+00:00", "100", "102", "99", "102", "5"))
        with patch("modules.market.pages", side_effect=OSError("offline")), local_server(data, cache) as url:
            run(["node", "tests/wallet_ui.cjs", url, *sys.argv[2:]], check=True)
