"""Replay an original bracket against one contract's closed one-minute bars."""
from dataclasses import replace
from decimal import Decimal, localcontext

from .calculations import calculate
from .market import DAY, MINUTE, minute
from .orders import PENDING_ENTRY, Trade


BAND = Decimal("0.05")
REASONS = {
    "invalid": "订单无效或无法计算净收益",
    "pending": "挂单未成交",
    "plan": "缺少初始止损或止盈",
    "time": "缺少挂单或离场时间",
    "span": "挂单至离场超过 7 天",
    "missing": "分钟线不完整",
    "entry": "未触及入场价",
    "exit": "离场价未匹配",
    "double": "同分钟触及止盈和止损，先后不明",
    "fillBoundary": "成交和触价在同一分钟，先后不明",
    "exitBoundary": "离场和触价在同一分钟，先后不明",
    "timeout": "追踪期内未触及初始止盈或止损",
    "A": "先触止盈，按初始目标离场",
    "B1": "盈利离场后先触止盈",
    "B2": "保本区间离场后先触止盈",
    "B3": "亏损离场后先触止盈",
    "SL": "先触初始止损",
    "HOLD": "先触止盈后继续持仓",
    "H0": "已达止盈，同分钟另价离场，续持待核",
}


def _finish(row, key):
    if row["actualR"] is None:
        group = "EXCLUDED"
    elif key in ("A", "B1", "B2", "B3", "SL", "HOLD", "H0"):
        group = key
    else:
        group = "UNCERTAIN"
    row.update(group=group, reasonKey=key, reason=REASONS[key])
    return row


def _price(value):
    return Decimal(str(value))


def _contains(bar, price):
    return bar is not None and _price(bar[3]) <= price <= _price(bar[2])


def _match(row, bars, actual, entry, out):
    """Match the execution minutes with the same priority as analytics.excursion."""
    start, end = minute(actual.entry_time), minute(actual.exit_time)
    if end - start > 7 * DAY:
        return "span"
    for t in range(start, end + 1, MINUTE):
        bar = bars.get(t)
        if bar is None:
            row["missingAt"] = t
            break
        if row["fill"] is None and _contains(bar, entry):
            row["fill"] = t
    if row["fill"] is None:
        return "missing" if row["missingAt"] is not None else "entry"

    whole = not (actual.exit_time.second or actual.exit_time.microsecond)
    if _contains(bars.get(end), out):
        row["exit"] = end
    elif end in bars and whole and end > row["fill"] and _contains(bars.get(end - MINUTE), out):
        row["exit"] = end - MINUTE
    else:
        return "missing" if row["missingAt"] is not None else "exit"


def _signals(bars, exit_minute, side):
    """Use only closed minutes *before* the matched exit, including on a fallback."""
    history = [bars.get(t) for t in range(exit_minute - 21 * MINUTE, exit_minute, MINUTE)]
    if None in history:
        return None
    closes = [_price(bar[4]) for bar in history]
    last, previous = closes[-1], closes[-2]
    signals = []
    edge = min(_price(b[3]) for b in history[-6:-1]) if side > 0 else max(
        _price(b[2]) for b in history[-6:-1])
    if side * (last - edge) < 0:
        signals.append("结构破坏")
    if side * (previous - closes[-5]) >= 0 > side * (last - closes[-4]):
        signals.append("动量转向")
    if side * (previous * 20 - sum(closes[:-1])) >= 0 > side * (last * 20 - sum(closes[1:])):
        signals.append("反向穿越均线")
    return signals


def _excursion(row, bars, side, entry, out, risk):
    fill, end = row["fill"], row["exit"]
    row["signals"] = _signals(bars, end, side)
    if row["missingAt"] is not None:
        return
    # Only the actual prices are known to be inside the position on both end bars.
    top, bottom = max(entry, out), min(entry, out)
    for t in range(fill + MINUTE, end, MINUTE):
        bar = bars[t]
        top = max(top, _price(bar[2]))
        bottom = min(bottom, _price(bar[3]))
    best, worst = (top, bottom) if side > 0 else (bottom, top)
    row.update(minutes=(end - fill) // MINUTE, mfe=abs(best - entry) / risk,
               mae=abs(entry - worst) / risk, giveback=abs(best - out) / risk)


def _first(row, bars, hours, side, entry, stop, target, out):
    fill, end = row["fill"], row["exit"]
    for t in range(fill, end + hours * 60 * MINUTE + 1, MINUTE):
        bar = bars.get(t)
        if bar is None:
            row["missingAt"] = t
            return "missing", None
        high, low = _price(bar[2]), _price(bar[3])
        win, loss = (high >= target, low <= stop) if side > 0 else (low <= target, high >= stop)
        if not (win or loss):
            continue
        opening = _price(bar[1])
        # The open is first only on minutes that start with a position already filled.
        if t > fill and side * (opening - stop) <= 0:
            row["touch"] = t
            return "SL", opening
        if t > fill and side * (opening - target) >= 0:
            row["touch"] = t
            if t == end and out == opening != target:
                row["ambiguousAt"] = t
            return "TP", target
        if win and loss:
            row["ambiguousAt"] = t
            return "double", None

        level, toward = (target, side) if win else (stop, -side)
        exited_through = t == end and toward * (out - level) >= 0
        if t == fill:
            # A move from the far side of entry must cross entry before the level.
            # For an order placed mid-minute the opening price predates the order.
            crossed = t >= row["start"] and toward * (opening - entry) <= 0
            closed_through = toward * (_price(bar[4]) - level) >= 0
            if not (crossed or closed_through or exited_through):
                row["ambiguousAt"] = t
                return "fillBoundary", None
        # First touch can be known even when an exit cannot be ordered against it.
        if t == end and (not exited_through or (win and out != target)):
            row["ambiguousAt"] = t
        row["touch"] = t
        return ("TP" if win else "SL"), level
    return "timeout", None


def _plan(trade, actual, side, entry, stop, first, price):
    if first == "TP" or price == stop:
        planned = calculate(replace(trade, inputs=replace(trade.inputs, exit_price=str(price))))
        return planned.net_r, planned.net
    # A gap is a market quote, not a user-entered decimal subject to the
    # journal's digit limits. Factor out quantity exactly as calculate does.
    rates = trade.rates
    taker = rates.taker_fee + rates.taker_slippage
    opening = rates.maker_fee + rates.maker_slippage if actual.entry_type == "Maker" else taker
    net = side * (price - entry) - entry * opening - price * taker
    return net / actual.price_risk, net * actual.risk / actual.price_risk


def classify(trade: Trade, bars, hours=24) -> dict:
    """Return one auditable row. Timestamps are epoch ms and amounts stay Decimal."""
    data = trade.inputs
    actual = calculate(trade)
    row = dict(id=trade.id, first=None, start=None, fill=None, exit=None, touch=None, missingAt=None, ambiguousAt=None,
               actualR=actual.net_r, actualNet=actual.net if actual.counts_as_trade else None,
               plannedR=None, plannedNet=None, plannedExit=None, deltaR=None, deltaNet=None, holdResult=None,
               mfe=None, mae=None, giveback=None, minutes=None, signals=None, saved=False, early=False, earlyLoss=False)
    if actual.entry_time:
        row["start"] = int(actual.entry_time.timestamp() * 1000)
    if data.entry_status == PENDING_ENTRY:
        return _finish(row, "pending")
    if actual.errors:
        return _finish(row, "invalid")
    if not (actual.entry_time and actual.exit_time):
        return _finish(row, "time")
    if not (data.stop_loss.strip() and data.take_profit.strip()):
        return _finish(row, "plan")
    if not actual.counts_as_trade:
        return _finish(row, "invalid")

    side = 1 if data.direction == "做多" else -1
    entry, out, stop, target = map(Decimal, (data.entry_price, data.exit_price, data.stop_loss, data.take_profit))
    error = _match(row, bars, actual, entry, out)
    if error:
        return _finish(row, error)
    with localcontext() as ctx:
        ctx.prec = 160
        _excursion(row, bars, side, entry, out, actual.price_risk)
        first, price = _first(row, bars, hours, side, entry, stop, target, out)
        if price is None:
            return _finish(row, first)
        planned_r, planned_net = _plan(trade, actual, side, entry, stop, first, price)
        early = row["exit"] < row["touch"]
        row.update(first=first, early=early, earlyLoss=early and actual.net_r < -BAND,
                   plannedExit=price, plannedR=planned_r, plannedNet=planned_net,
                   deltaR=actual.net_r - planned_r, deltaNet=actual.net - planned_net)
        if row["ambiguousAt"] is not None:
            if first == "TP" and side * (out - target) > 0:
                return _finish(row, "H0")
            return _finish(row, "exitBoundary")
        if first == "SL":
            row["saved"] = row["earlyLoss"] and row["deltaNet"] > 0
            return _finish(row, "SL")
        if early:
            group = "B1" if actual.net_r > BAND else "B3" if actual.net_r < -BAND else "B2"
            return _finish(row, group)
        if row["exit"] == row["touch"] and out == target:
            return _finish(row, "A")
        row["holdResult"] = "多赚" if row["deltaR"] > 0 else "回吐" if row["deltaR"] < 0 else "持平"
        return _finish(row, "HOLD")
