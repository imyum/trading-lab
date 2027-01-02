"""Public OKX candles, cached independently of the order journal."""
from datetime import datetime, timezone
from http.client import HTTPException
import json
from math import isfinite
from pathlib import Path
from time import sleep
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from .contracts import DEFAULT, instrument
from .orders import parse_time
from .storage import atomic_write

MINUTE = 60_000
DAY = 1440 * MINUTE
INSTRUMENT = "BTC-USDT-SWAP"
ENDPOINT = "https://openapi.okx.com/api/v5/market/history-candles"


def minute(t):
    return int(t.timestamp() // 60) * MINUTE


def pages(start, end, inst=INSTRUMENT):
    cursor = end
    while cursor > start:
        query = urlencode(dict(instId=inst, bar="1m", after=cursor, limit=300))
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


def required_days(trades, tz=timezone.utc, contracts=DEFAULT):
    """Unique (instrument, local midnight in epoch ms), including pending orders."""
    days = set()
    offset = int(tz.utcoffset(None).total_seconds()) * 1000
    for trade in trades:
        inst = instrument(trade.inputs.symbol, contracts)
        if not inst:
            continue
        try:
            start, end = map(parse_time, (trade.inputs.entry_time, trade.inputs.exit_time))
        except ValueError:
            continue
        if not (start or end):
            continue
        a, b = minute(start or end), minute(end or start)
        if b < a or b - a > 7 * DAY:
            continue
        for day in range((a + offset) // DAY, (b + offset) // DAY + 1):
            days.add((inst, day * DAY - offset))
    return sorted(days)


def valid_candle(row, day):
    return (isinstance(row, list) and len(row) == 5
            and all(type(v) in (int, float) and isfinite(v) for v in row)
            and row[0] // DAY == day and row[0] % MINUTE == 0
            and 0 < row[3] <= min(row[1], row[4]) <= max(row[1], row[4]) <= row[2])


def candles(cache: Path, days, sync=False, closing=None, inst=INSTRUMENT, window=None):
    """Keep legacy UTC files, requesting only the slices needed for the local day."""
    results = []
    now = minute(datetime.now(timezone.utc))
    for day in days:
        start, end = day * DAY, (day + 1) * DAY
        if window:
            start, end = max(start, window[0]), min(end, window[1])
        end = min(end, now)
        if start >= end:
            continue
        path = cache / f"{inst}-1m-{day}.json"
        try:
            rows = json.loads(path.read_text("utf-8"))
            if not isinstance(rows, list):
                raise ValueError("分钟线文件格式异常")
            # A bad bar after a local-midnight cutoff must not hide the training
            # portion of the same UTC file. Reads can retain the valid minutes.
            valid = [r for r in rows if valid_candle(r, day)]
            if sync and len(valid) != len(rows):
                raise ValueError("分钟线文件格式异常")
            rows = sorted({r[0]: r for r in valid}.values())
        except FileNotFoundError:
            rows = []
        except (ValueError, OSError, OverflowError) as exc:
            # Never overwrite a whole day with a partial fetch after a failed read.
            if sync:
                raise ValueError(f"{inst} 分钟线缓存读取失败，已保留原文件。") from exc
            rows = []
        available = {r[0] for r in rows}
        missing = [t for t in range(start, end, MINUTE) if t not in available] if sync else []
        if missing:
            cache.mkdir(parents=True, exist_ok=True)
            combined = {row[0]: row for row in rows}
            for row in pages(missing[0], missing[-1] + MINUTE, inst):
                if closing is not None and closing.is_set():
                    return results
                combined[row[0]] = row
            rows = sorted(combined.values())
            if rows:
                atomic_write(path, json.dumps(rows, separators=(",", ":")).encode())

        results.extend(row for row in rows if start <= row[0] < end)
    return results
