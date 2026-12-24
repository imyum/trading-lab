"""Exercise mixed OKX orders and dated wallet activity in a disposable journal."""
import json
from pathlib import Path
from subprocess import run
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from modules.market import MINUTE
from modules.orders import Inputs
from modules.server import local_server
from modules.storage import Storage


def prices(start, end, inst):
    base = {"BTC-USDT-SWAP": 100, "ETH-USDT-SWAP": 200}[inst]
    return [[t, base, base+5, base-5, base+1] for t in range(start, end, MINUTE)]


if __name__ == "__main__":
    def remote(list_id):
        return {"SOL": "短线 & 趋势" if list_id == 98765 else "加密", "TSLA": "美股", "XAU": "大宗"}, 0
    with (TemporaryDirectory() as tmp, patch("modules.market.pages", prices),
          patch("modules.server.fetch_watchlist", side_effect=remote)):
        data = Path(tmp) / "data"
        store = Storage(data)
        for symbol, price, delta in [("BTCUSDT.P", 100, 4), ("ETHUSDT.P", 200, -1)]:
            store.save_trade(Inputs(symbol, "做多", "回调挂单", "2026-01-31T09:00:00+08:00",
                "2026-01-31T10:00:00+08:00", str(price), str(price+delta), str(price-1), str(price+4), "5"))
        store.save_trade(Inputs("ETHUSDT.P", "做多", "回调挂单", "2026-02-01T09:00:00+08:00",
            "2026-02-01T10:00:00+08:00", "200", "204", "199", "204", "5"))
        btc, eth, feb = store.list_trades()
        events = [dict(kind="deposit" if v>0 else "withdraw", time="2026-12-24T08:00:00+08:00",
                       amount=str(v), closed=ids, note="测试")
                  for ids, v in [([btc.id], 200), ([], -300), ([eth.id, feb.id], 50)]]
        (data / "wallet.json").write_text(json.dumps(dict(initial="500", locked=True, events=events, issued={})), "utf8")
        with local_server(data) as url:
            run(["node", "tests/contracts_ui.cjs", url, *sys.argv[1:]], check=True)
