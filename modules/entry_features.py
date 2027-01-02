"""Directional conditions shared by entry review, training and market replay."""
from decimal import Decimal, localcontext

from .market import MINUTE

HISTORY = 240
TREND = "趋势 · 60 分钟收盘较开盘顺向"
LONG_TREND = "趋势 · 240 分钟收盘较开盘顺向"
PULLBACK = "趋势 · 15 分钟收盘较开盘逆向"
BREAK = "结构 · 15 分钟收盘突破此前 14 分钟高低点"
STRUCTURE = "结构 · 近 15 分钟高低点较前 15 分钟同向移动"
BODY = "形态 · 5 分钟顺向实体占振幅至少一半"
WICK = "形态 · 5 分钟逆向影线占振幅至少一半"
MOMENTUM = "动量 · 近 5 分钟顺向涨跌幅超过前 5 分钟"
DRIFT = "动量 · 15 分钟收盘较开盘顺向"
AVERAGE = "均线 · 5 分钟均线位于 15 分钟均线顺向一侧"
SLOW_AVERAGE = "均线 · 60 分钟均线位于 240 分钟均线顺向一侧"
VOLATILE = "波动 · 近 15 分钟平均高低价差大于前 45 分钟"
QUIET = "波动 · 近 15 分钟平均高低价差小于前 45 分钟"
EDGE = "位置 · 收盘在 60 分钟区间顺向的 1/4 内"
FAR_EDGE = "位置 · 收盘在 240 分钟区间逆向的 1/4 内"

# The first condition gives a unique direction. Volatility can only filter it.
# Keep a small, fixed menu instead of mining all possible conjunctions.
RULES = tuple((key,) for key in (TREND, LONG_TREND, PULLBACK, BREAK, STRUCTURE, BODY,
                                 WICK, MOMENTUM, DRIFT, AVERAGE, SLOW_AVERAGE, EDGE, FAR_EDGE)) + (
    (TREND, PULLBACK), (LONG_TREND, MOMENTUM), (BREAK, VOLATILE),
    (AVERAGE, QUIET), (WICK, FAR_EDGE), (STRUCTURE, SLOW_AVERAGE),
)


def quote(row):
    """Share the decimal values used for order execution and signal comparisons."""
    if row is not None:
        return tuple(Decimal(str(v)) for v in row[1:])


def observe(prices, t):
    """Return directional conditions and the independent 15-minute midpoint side."""
    t -= t % MINUTE
    rows = []
    for k in range(t - HISTORY * MINUTE, t, MINUTE):
        row = prices(k)
        if row is None:
            return None
        rows.append(row)
    state = {}
    highs = [row[1] for row in rows]
    lows = [row[2] for row in rows]
    closes = [row[3] for row in rows]
    close = closes[-1]

    def direction(key, a, b):
        if a != b:
            state[key] = 1 if a > b else -1

    direction(TREND, close, rows[-60][0])
    direction(LONG_TREND, close, rows[0][0])
    direction(PULLBACK, rows[-15][0], close)
    direction(DRIFT, close, rows[-15][0])
    if close > max(highs[-15:-1]):
        state[BREAK] = 1
    elif close < min(lows[-15:-1]):
        state[BREAK] = -1
    h, l = max(highs[-15:]), min(lows[-15:])
    midpoint_offset = 2 * close - h - l
    baseline = (midpoint_offset > 0) - (midpoint_offset < 0)
    prev_h, prev_l = max(highs[-30:-15]), min(lows[-30:-15])
    if h > prev_h and l > prev_l:
        state[STRUCTURE] = 1
    elif h < prev_h and l < prev_l:
        state[STRUCTURE] = -1

    opening = rows[-5][0]
    h, l = max(highs[-5:]), min(lows[-5:])
    if h > l:
        if abs(close - opening) * 2 >= h - l:
            direction(BODY, close, opening)
        lower, upper = min(opening, close) - l, h - max(opening, close)
        if max(lower, upper) * 2 >= h - l:
            direction(WICK, lower, upper)
    # Cross-multiply equal periods and averages to keep ties exact, including
    # repeating percentage changes and decimal price ranges at the threshold.
    change = close * rows[-10][0] - closes[-6] * opening
    if close > opening and change > 0:
        state[MOMENTUM] = 1
    elif close < opening and change < 0:
        state[MOMENTUM] = -1
    direction(AVERAGE, 3 * sum(closes[-5:]), sum(closes[-15:]))
    direction(SLOW_AVERAGE, 4 * sum(closes[-60:]), sum(closes))
    recent = 3 * sum(highs[i] - lows[i] for i in range(-15, 0))
    older = sum(highs[i] - lows[i] for i in range(-60, -15))
    if recent != older:
        state[VOLATILE if recent > older else QUIET] = 0
    for key, n, side in ((EDGE, 60, 1), (FAR_EDGE, HISTORY, -1)):
        h, l = max(highs[-n:]), min(lows[-n:])
        if h > l and 4 * (h - close) <= h - l:
            state[key] = side
        elif h > l and 4 * (close - l) <= h - l:
            state[key] = -side
    return state, baseline


def features(bars, t, side):
    if side not in (-1, 1):
        raise ValueError("请选择做多或做空。")
    with localcontext() as ctx:
        ctx.prec = 80
        snapshot = observe(lambda k: quote(bars.get(k)), t)
    if snapshot is None:
        return None
    state, _ = snapshot
    return [key for key, direction in state.items() if direction in (0, side)]


def order_features(bars, t, side, entry):
    """Extra placement facts belong to the journal, not the independent signal feed."""
    t -= t % MINUTE
    keys = features(bars, t, side)
    if keys is None:
        return None
    with localcontext() as ctx:
        ctx.prec = 80
        price = Decimal(entry)
        prior = [quote(bars[k]) for k in range(t - 60 * MINUTE, t, MINUTE)]
        high = max(row[1] for row in prior)
        low = min(row[2] for row in prior)
        if side * (price - prior[-1][3]) < 0:
            keys.append("挂单 · 入场价较上一分钟收盘价回调")
        if side * (price * 15 - sum(row[3] for row in prior[-15:])) > 0:
            keys.append("挂单 · 入场价在 15 分钟均线顺向一侧")
        if price > high or price < low:
            keys.append("挂单 · 入场价在前 60 分钟区间外")
        elif high > low:
            distance = high - price if side > 0 else price - low
            if distance * 4 <= high - low:
                keys.append("挂单 · 入场价在 60 分钟区间顺向的 1/4 内")
            elif distance * 4 >= 3 * (high - low):
                keys.append("挂单 · 入场价在 60 分钟区间逆向的 1/4 内")
    return keys
