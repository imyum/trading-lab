"""Public OKX candles, cached independently of the order journal."""
from datetime import datetime, timezone
import json
from pathlib import Path
from time import sleep
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from .storage import atomic_write

MINUTE = 60_000
DAY = 1440 * MINUTE
SYMBOLS = {"BTCUSDT.P", "BTC-USDT-SWAP"}
INSTRUMENT = "BTC-USDT-SWAP"
ENDPOINT = "https://openapi.okx.com/api/v5/market/history-candles"


def minute(t):
    return int(t.timestamp() // 60) * MINUTE


def pages(start, end):
    cursor = end
    while cursor > start:
        query = urlencode(dict(instId=INSTRUMENT, bar="1m", after=cursor, limit=300))
        for retry in range(3):
            try:
                request = Request(ENDPOINT + "?" + query, headers={"User-Agent": "TradingLab/2.0", "Accept": "application/json"})
                with urlopen(request, timeout=12) as res:
                    batch = json.load(res)
                if batch["code"] != "0":
                    raise ValueError(batch.get("msg") or "OKX 暂不可用")
                break
            except (OSError, ValueError):
                if retry == 2:
                    raise
                sleep(1 + retry)
        data = batch["data"]
        if not data:
            break
        oldest = min(int(row[0]) for row in data)
        if oldest >= cursor:
            raise ValueError("行情分页时间异常")
        for row in data:
            t = int(row[0])
            if start <= t < end and row[-1] == "1" and t % MINUTE == 0:
                yield [t, *map(float, row[1:5])]
        cursor = oldest
        sleep(.15)


def required_days(trades):
    from .calculations import calculate
    days = set()
    for trade in trades:
        if trade.inputs.symbol.upper() not in SYMBOLS:
            continue
        r = calculate(trade)
        if not (r.counts_as_trade and r.entry_time and r.exit_time):
            continue
        start, end = minute(r.entry_time), minute(r.exit_time)
        if end - start <= 7 * DAY:
            days.update(range(start // DAY - 1, (end + 240 * MINUTE) // DAY + 1))
    return sorted(days)


def candles(cache: Path, days, sync=False, closing=None):
    results = []
    today = int(datetime.now(timezone.utc).timestamp() // 86400)
    for day in days:
        if day > today:
            continue
        path = cache / f"{INSTRUMENT}-1m-{day}.json"
        try:
            rows = json.loads(path.read_text("utf-8")) if path.exists() else []
            if not isinstance(rows, list) or not all(
                isinstance(r, list) and len(r) == 5 and all(isinstance(v, (int, float)) for v in r)
                and r[0] // DAY == day and r[0] % MINUTE == 0
                and 0 < r[3] <= min(r[1], r[4]) <= max(r[1], r[4]) <= r[2] for r in rows
            ):
                rows = []
            rows = sorted({r[0]: r for r in rows}.values())
        except (ValueError, OSError):
            rows = []
        if sync and len(rows) < 1440:
            cache.mkdir(parents=True, exist_ok=True)
            combined = {row[0]: row for row in rows}
            for row in pages(day * DAY, (day + 1) * DAY):
                if closing is not None and closing.is_set():
                    return results
                combined[row[0]] = row
            rows = sorted(combined.values())
            atomic_write(path, json.dumps(rows, separators=(",", ":")).encode())

        results.extend(rows)
    return results
