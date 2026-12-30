"""Human-readable, frozen hypotheses and independent minute-by-minute validation."""
from dataclasses import asdict
from decimal import Decimal, localcontext
from statistics import median

from .calculations import calculate
from .learning import WINDOWS, context
from .market import DAY, MINUTE
from .orders import DIRECTIONS, ENTRIES, Inputs, Rates, Trade, number

DEFAULTS = dict(family="位置", lookback=15, reverse=False, level="0.25", confirm=0,
                side="双向", every=15, method=ENTRIES[1], pullback="0.1", wait=15,
                stop="0.5", target="2", hold=60, startHour=0, endHour=24, dailyLimit=0, dayStop="0")
SIGNALS = {"位置":1, "动量":0, "均线偏离":2, "影线差":3}
OPTIONS = dict(family=tuple(SIGNALS), lookback=WINDOWS, confirm=(0, *WINDOWS),
               side=("双向", *DIRECTIONS), every=(1, 5, 15, 30, 60), method=ENTRIES,
               wait=(1, 5, 15, 30, 60), hold=(5, 15, 30, 60, 120, 240, 480, 1440))
LIMITS = dict(level=("门槛", "0", "1"), stop=("止损百分比", "0.01", "25"), dayStop=("日内止损 R", "0", "100"),
              target=("目标 R", "0.1", "30"), pullback=("回调百分比", "0.001", "20"))


def params(raw):
    if not isinstance(raw, dict):
        raise ValueError("规则参数格式错误。")
    p = {k: raw[k] if k not in ("dailyLimit", "dayStop") else raw.get(k, DEFAULTS[k]) for k in DEFAULTS}
    for key, values in OPTIONS.items():
        if p[key] not in values or type(p[key]) is not type(values[0]):
            raise ValueError("请选择有效的规则参数。")
    if type(p["reverse"]) is not bool:
        raise ValueError("方向开关无效。")
    if type(p["dailyLimit"]) is not int or not 0 <= p["dailyLimit"] <= 1440:
        raise ValueError("每日成交上限须为 0 到 1440 的整数。")
    if not all(type(p[h]) is int for h in ("startHour", "endHour")) or not 0 <= p["startHour"] < p["endHour"] <= 24:
        raise ValueError("观察时段须在 0 至 24 时之间，结束晚于开始。")
    for k, (label, lo, hi) in LIMITS.items():
        value = number(str(p[k]), label)
        if value is None or not Decimal(lo) <= value <= Decimal(hi) or value.as_tuple().exponent < -6:
            raise ValueError(f"{label}应在 {lo} 到 {hi} 之间，最多六位小数。")
        p[k] = format(value, "f")
    if Decimal(p["stop"]) * Decimal(p["target"]) >= 100 and p["side"] != DIRECTIONS[0]:
        raise ValueError("做空的目标价必须大于零，请减小止损距离或目标倍数。")
    return p


def draft(samples):
    """Fit direction only. Outcomes and future notes never take part in the search."""
    if len(samples) < 3:
        return dict(params=DEFAULTS.copy(), n=len(samples), fit=None, choices=0)
    candidates = []
    # Sort ties deterministically. Score the simplest unconditional direction as a sanity check.
    for j, window in enumerate(WINDOWS):
        for family, column in SIGNALS.items():
            for reverse in (False, True):
                score = sum(((s.shapes[j * 4 + column] >= 0) != reverse) == (s.side > 0) for s in samples)
                candidates.append(dict(family=family, lookback=window, reverse=reverse, score=score))
    best = max(candidates, key=lambda c: c["score"])
    p = {**DEFAULTS, **best, "level": "0"}
    score = p.pop("score")
    plans = [s.plan() for s in samples]
    for field, name, factor, minimum, maximum in (
        ("stop_ratio", "stop", 100, ".01", "25"), ("planned_rr", "target", 1, ".1", "30"),
    ):
        values = [getattr(plan, field) * factor for plan in plans if getattr(plan, field) is not None]
        if values:
            p[name] = str(round(min(max(median(values), Decimal(minimum)), Decimal(maximum)), 3))
    if Decimal(p["stop"]) * Decimal(p["target"]) >= 100:
        p["target"] = "2"
    p["method"] = max(ENTRIES, key=lambda m: sum(s.order.inputs.entry_method == m for s in samples))
    return dict(params=params(p), n=len(samples), fit=score, choices=len(candidates),
                alternatives=sorted(candidates,key=lambda c:-c["score"])[:5],
                majority=max(sum(s.side == d for s in samples) for d in (-1, 1)))


def signal(bars, t, p):
    values = context(bars, t, p["lookback"], shapes=True)
    if not values:
        return None
    value = values[SIGNALS[p["family"]]]
    if abs(value) < float(p["level"]):
        return 0
    side = (1 if value >= 0 else -1) * (-1 if p["reverse"] else 1)
    if p["side"] != "双向" and DIRECTIONS[0 if side == 1 else 1] != p["side"]:
        return 0
    if p["confirm"]:
        check = context(bars, t, p["confirm"])
        if not check:
            return None
        if check[0] * side <= 0:
            return 0
    return side


def price(v):
    return Decimal(str(v))


def path(bars, t, end, side, p):
    """Follow one opportunity. Never jump across missing candles or fill with hindsight."""
    order_time = t
    passive = p["method"] == ENTRIES[0]
    if passive:
        entry = price(bars[t - MINUTE][4]) * (1 - side * price(p["pullback"]) / 100)
        for _ in range(p["wait"]):
            if t >= end:
                return "unfinished", t
            if t not in bars:
                return "broken", t + MINUTE
            if (price(bars[t][3]) <= entry if side > 0 else price(bars[t][2]) >= entry):
                break
            t += MINUTE
        else:
            return "unfilled", t
    else:
        if t not in bars:
            return "broken", t + MINUTE
        entry = price(bars[t][1])
    fill = t
    risk = entry * price(p["stop"]) / 100
    stop, target = entry - side * risk, entry + side * risk * price(p["target"])
    ambiguous = False
    for i in range(p["hold"]):
        if t >= end:
            return "unfinished", t
        if t not in bars:
            return "broken", t + MINUTE
        opening, high, low, close = map(price, bars[t][1:])
        loss = low <= stop if side > 0 else high >= stop
        win = high >= target if side > 0 else low <= target
        if i and (opening - target) * side >= 0:
            exit_price, reason = target, "止盈"
            break
        if (opening - stop) * side <= 0:
            exit_price, reason = opening, "跳空止损"
            break
        if loss:
            ambiguous |= win
            exit_price, reason = stop, "止损"
            break
        if win:
            if passive and not i:
                # The high may precede a buy limit fill. Defer the target, count uncertainty.
                ambiguous = True
            else:
                exit_price, reason = target, "止盈"
                break
        if i + 1 == p["hold"]:
            exit_price, reason = close, "到期"
            break
        t += MINUTE
    return dict(time=order_time, fill=fill, end=t, side=side, entry=entry, stop=stop, target=target,
                exit=exit_price, reason=reason, ambiguous=ambiguous), t + MINUTE


def settle(row, p, rates):
    # Same maker/taker convention and Decimal engine as the journal, unit cash risk.
    record = Inputs(direction=DIRECTIONS[0 if row["side"] > 0 else 1], entry_method=p["method"],
                    entry_price=str(row["entry"]), exit_price=str(row["exit"]), stop_loss=str(row["stop"]),
                    take_profit=str(row["target"]) if row["reason"] == "止盈" else "", risk="1")
    result = calculate(Trade("", record, rates, "", ""))
    if not result.counts_as_trade:
        raise ValueError("行情价格精度不足以完成这组参数的推演。")
    return dict(**row, r=result.net_r, cost=result.fees + result.slippage, gross=result.gross,
                fees=result.fees, slippage=result.slippage, quantity=result.quantity)


def simulate(bars, start, end, p, rates, *, details=True):
    """[start, end) is aligned to local midnight, so clock filters are stable in any zone."""
    p = params(p)
    step = p["every"] * MINUTE
    activity = dict(slots=0, signals=0, unfilled=0, broken=0, unfinished=0, ambiguous=0, stopped=0)
    rows = []
    next_free = start
    total = high = drawdown = cost = Decimal(0)
    wins = 0
    daily, fills = {}, {}
    stop_at = price(p["dayStop"])
    for t in range(start, end, step):
        hour = ((t - start) // (60 * MINUTE)) % 24
        if t < next_free or not p["startHour"] <= hour < p["endHour"]:
            continue
        activity["slots"] += 1
        current_day = (t - start) // DAY
        if ((p["dailyLimit"] and fills.get(current_day, 0) >= p["dailyLimit"])
                or (stop_at and daily.get(current_day, 0) <= -stop_at)):
            activity["stopped"] += 1
            continue
        side = signal(bars, t, p)
        if side is None:
            activity["broken"] += 1
            continue
        if not side:
            continue
        activity["signals"] += 1
        result, next_free = path(bars, t, end, side, p)
        if isinstance(result, str):
            activity[result] += 1
            continue
        row = settle(result, p, rates)
        # No new order is considered while the current one is active. A cross-midnight
        # fill belongs to its fill day, and realized P/L only to its exit day.
        fill_day, exit_day = (row["fill"] - start) // DAY, (row["end"] - start) // DAY
        fills[fill_day] = fills.get(fill_day, 0) + 1
        daily[exit_day] = daily.get(exit_day, Decimal(0)) + row["r"]
        total += row["r"]
        cost += row["cost"]
        wins += int(row["r"] > 0)
        activity["ambiguous"] += int(row["ambiguous"])
        high = max(high, total)
        drawdown = max(drawdown, high - total)
        rows.append(row if details else None)
    return dict(**activity, n=len(rows), total=total, cost=cost, double=total - cost, wins=wins, gross=total + cost,
                days=[dict(time=start + d * DAY, r=value) for d,value in sorted(daily.items())],
                drawdown=drawdown, average=total / len(rows) if rows else None, rows=rows if details else [])


def compare_entries(main, baseline):
    """Attribute the difference by signal minute without pairing unrelated events."""
    left, right = ({r["time"]: r for r in run["rows"]} for run in (main, baseline))
    common = left.keys() & right.keys()
    missed = sorted(right.keys() - left.keys())
    extra = sorted(left.keys() - right.keys())
    def summarize(rows, times):
        values = [rows[t]["r"] for t in times]
        return dict(n=len(values), wins=sum(r > 0 for r in values), total=sum(values, Decimal(0)),
                    winners=sum((r for r in values if r > 0), Decimal(0)))
    return dict(both=len(common), opposite=sum(left[t]["side"] != right[t]["side"] for t in common),
                missed=summarize(right, missed), extra=summarize(left, extra),
                overlapMain=summarize(left, common), overlapBase=summarize(right, common),
                examples=[{k: right[t][k] for k in ("time","side","reason","r","ambiguous")}
                          for t in sorted(missed, key=lambda t: right[t]["r"], reverse=True)[:12]])


def coverage(bars, start, end):
    missing = []
    for at in range(start, end, DAY):
        count = sum(t not in bars for t in range(at, min(end, at + DAY), MINUTE))
        if count:
            missing.append(dict(time=at, count=count))
    warmup = sum(t not in bars for t in range(start - 240 * MINUTE, start, MINUTE))
    expected = (end - start) // MINUTE
    return dict(expected=expected, present=expected - sum(m["count"] for m in missing), missing=missing, warmup=warmup)


def verify(bars, start, end, rule, baseline=None):
    if start < rule["cutoff"] or start >= end:
        raise ValueError("请使用参考截止日之后、未用于生成规则的日期。")
    if end - start > 31 * 1440 * MINUTE:
        raise ValueError("每轮最多检验 31 天，便于逐段向前核对。")
    p = params(rule["params"])
    rates = Rates(**{k: price(v) for k, v in rule["rates"].items()})
    control = baseline or dict(p, lookback=15, family="位置", reverse=False, confirm=0, level="0")
    with localcontext() as ctx:
        ctx.prec = 45
        main = simulate(bars, start, end, p, rates)
        base = simulate(bars, start, end, control, rates)
        attribution = compare_entries(main, base)
        base["rows"] = []
    counts = coverage(bars, start, end)
    if not counts["present"]:
        raise ValueError("所选区间没有行情，请先补齐该段分钟线。")
    return dict(start=start, end=end, main=main, baseline=base, control=control,
                **counts, rates=asdict(rates), attribution=attribution)
