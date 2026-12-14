"""Public OKX candles, cached independently of the order journal."""
from datetime import datetime, timezone
from http.client import HTTPException
import json
from math import isfinite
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
                    try:
                        batch = json.load(res)
                    except ValueError as exc:
                        raise ValueError("OKX 未返回有效 JSON，请检查网络或代理") from exc
                if not isinstance(batch, dict) or "code" not in batch:
                    raise ValueError("OKX 行情响应格式异常")
                if batch["code"] != "0":
                    raise ValueError(batch.get("msg") or "OKX 暂不可用")
                if not isinstance(batch.get("data"), list) or not all(
                        isinstance(row, list) and len(row) >= 6 for row in batch["data"]):
                    raise ValueError("OKX 缺少有效行情数据")
                break
            except (OSError, ValueError, HTTPException) as exc:
                if retry == 2:
                    raise ValueError(f"行情同步失败，请稍后重试。{exc}") from exc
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
                candle = [t, *map(float, row[1:5])]
                if not valid_candle(candle, t // DAY):
                    raise ValueError("OKX 分钟线价格异常")
                yield candle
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


def valid_candle(row, day):
    return (isinstance(row, list) and len(row) == 5
            and all(type(v) in (int, float) and isfinite(v) for v in row)
            and row[0] // DAY == day and row[0] % MINUTE == 0
            and 0 < row[3] <= min(row[1], row[4]) <= max(row[1], row[4]) <= row[2])


def candles(cache: Path, days, sync=False, closing=None):
    results = []
    today = int(datetime.now(timezone.utc).timestamp() // 86400)
    for day in days:
        if day > today:
            continue
        path = cache / f"{INSTRUMENT}-1m-{day}.json"
        try:
            rows = json.loads(path.read_text("utf-8")) if path.exists() else []
            if not isinstance(rows, list) or not all(valid_candle(r, day) for r in rows):
                rows = []
            rows = sorted({r[0]: r for r in rows}.values())
        except (ValueError, OSError, OverflowError):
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
