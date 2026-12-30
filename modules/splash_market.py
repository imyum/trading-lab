"""Small rolling hourly snapshots, independent of replay's historical minute bars."""

from contextlib import nullcontext, suppress
import csv
from http.client import HTTPException
from io import StringIO
import json
import re
from threading import Lock
from time import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from .contracts import base_code
from .market import DAY, INSTRUMENT, MINUTE, valid_candle
from .storage import atomic_write

HOUR = 60 * MINUTE
DISPLAY = 60
# Five EMA20 periods before the visible window to reduce initialization bias.
LIMIT = DISPLAY + 100
MAX_AGE = 12 * 60 * 60  # seconds since a successful refresh
HEADER = ["timestamp_ms", "open", "high", "low", "close"]
DEFAULT_MARKET = {"provider": "OKX", "symbol": INSTRUMENT}
ENDPOINT = "https://openapi.okx.com/api/v5/market/candles"


def okx_symbol(value):
    if not isinstance(value, str) or not value.isascii():
        raise ValueError("请输入 OKX 标的代码")
    symbol = value.strip().upper().removeprefix("OKX:")
    base = base_code(symbol)
    if base and ":" not in symbol:
        return f"{base}-USDT-SWAP"
    if re.fullmatch(r"[A-Z0-9]{1,32}-[A-Z0-9]{1,16}(?:-SWAP)?", symbol):
        return symbol
    if re.fullmatch(r"[A-Z0-9]{1,32}USDT", symbol):
        return symbol[:-4] + "-USDT"
    if re.fullmatch(r"[A-Z0-9]{1,32}", symbol):
        return symbol + "-USDT-SWAP"
    raise ValueError("请输入 OKX 标的，例如 BTC-USDT-SWAP 或 BTC-USDT")


def parse_hours(data):
    """Validate exchange and CSV rows identically, including continuity."""
    bars = []
    for row in data:
        if (not isinstance(row, list) or len(row) < 5 or not isinstance(row[0], (str, int))
                or any(type(v) is bool for v in row[:5])):
            return []
        ts = int(row[0])
        candle = [ts, *map(float, row[1:5])]
        if not 0 < ts < 2**53 or ts % HOUR or not valid_candle(candle, ts // DAY):
            return []
        bars.append(candle)
    bars.sort(key=lambda c: c[0])
    if any(b[0] - a[0] != HOUR for a, b in zip(bars, bars[1:])):
        return []
    return bars


def okx_hours(symbol, limit):
    query = urlencode({"instId": symbol, "bar": "1H", "limit": limit})
    request = Request(ENDPOINT + "?" + query, headers={"User-Agent": "TradingLab", "Accept": "application/json"})
    with urlopen(request, timeout=4) as response:
        payload = json.loads(response.read(256 * 1024))
    if not isinstance(payload, dict) or payload.get("code") != "0":
        return []
    data = payload.get("data")
    return parse_hours(data) if isinstance(data, list) and len(data) <= limit else []


# The stored identifier and a provider's wire format are independent of order symbols.
PROVIDERS = {"OKX": (okx_symbol, okx_hours)}


def normalize_market(config):
    provider = config.get("provider") if isinstance(config, dict) else None
    if not isinstance(provider, str) or provider not in PROVIDERS:
        raise ValueError("不支持的开屏行情来源")
    normalize, _ = PROVIDERS[provider]
    return {"provider": provider, "symbol": normalize(config.get("symbol"))}


def read_snapshot(path):
    try:
        info = path.stat()
        if info.st_size <= 256 * 1024:
            with path.open(encoding="ascii", newline="") as stream:
                reader = csv.reader(stream, strict=True)
                if next(reader, None) == HEADER:
                    rows = list(reader)
                    if DISPLAY <= len(rows) <= LIMIT and all(len(row) == 5 for row in rows):
                        return parse_hours(rows), info.st_mtime
    except (OSError, ValueError, OverflowError, csv.Error):
        pass
    return [], 0


def save_snapshot(path, bars):
    stream = StringIO()
    writer = csv.writer(stream, lineterminator="\n")
    writer.writerow(HEADER)
    writer.writerows(bars)
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_write(path, stream.getvalue().encode("ascii"))


def refresh(fetch, symbol, cached, now):
    # Include the last (possibly open) candle, plus one for a clock-hour boundary
    # crossed between calculating the request size and reaching the exchange.
    limit = LIMIT
    if cached:
        gap = (int(now * 1000) - cached[-1][0]) // HOUR
        limit = min(LIMIT, max(2, gap + 2))
    rows = fetch(symbol, limit)
    if not rows or (cached and rows[-1][0] < cached[-1][0]):
        return []
    if cached and rows[0][0] <= cached[-1][0]:
        rows = [bar for bar in cached if bar[0] < rows[0][0]] + rows
    elif limit < LIMIT:
        return []  # A partial response without overlap cannot finalize the previous open bar.
    return rows[-LIMIT:] if len(rows) >= DISPLAY else []


class SplashMarket:
    def __init__(self, cache):
        self.root = cache / "splash"
        self.lock = Lock()

    def quote(self, prefs, *, cached_only=False):
        try:
            market = normalize_market(prefs.get("splashMarket", DEFAULT_MARKET))
        except ValueError:
            return dict(source="sample", bars=[], stale=True)
        provider, symbol = market["provider"], market["symbol"]
        path = self.root / f"{provider}-{symbol}-1H.csv"
        # Atomic replacement lets a startup read skip the network lock.
        with nullcontext() if cached_only else self.lock:
            cached, modified = read_snapshot(path)
            now = time()
            stale = not cached or not 0 <= now - modified < MAX_AGE
            if stale and not cached_only:
                _, fetch = PROVIDERS[provider]
                try:
                    bars = refresh(fetch, symbol, cached, now)
                except (OSError, HTTPException, TypeError, ValueError, OverflowError, RecursionError):
                    bars = []
                if bars:
                    with suppress(OSError):
                        save_snapshot(path, bars)
                    return dict(source="live", bars=bars, stale=False)
            return dict(source="cache" if cached else "sample", bars=cached, stale=stale)
