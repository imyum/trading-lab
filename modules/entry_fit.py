"""Fit entry conditions on completed plans and replay frozen rules on fresh bars."""
from collections import Counter
from dataclasses import asdict, dataclass, field
from decimal import Decimal, InvalidOperation, localcontext
from functools import lru_cache
from itertools import chain
from statistics import median

from . import strategies
from .calculations import calculate
from .entry_features import HISTORY, RULES, features, observe, quote
from .market import DAY, MINUTE, minute
from .orders import DIRECTIONS, ENTRIES, Inputs, Rates, Trade, parse_time, zone

EVERY = 15
HOLDS = (60, 240)
SUCCESS = {"A", "B1", "B2", "B3", "HOLD", "H0"}


def cutoff(start, end):
    """Nearest whole training day to 70%, reserving at least one day for replay."""
    days = (end - start) // DAY
    return start + max(0, min(days - 1, (days * 7 + 5) // 10)) * DAY


def _segments(start, end):
    middle = start + (end - start) // (2 * DAY) * DAY
    return [(start, middle), (middle, end)] if middle > start else [(start, end)]


def _coverage(bars, start, end):
    window = range(start, end, MINUTE)
    warmup = range(start - HISTORY * MINUTE, start, MINUTE)
    return dict(expected=len(window), present=sum(t in window for t in bars),
                warmup=HISTORY - sum(t in bars for t in warmup))


def _order_time(order, path):
    if isinstance(path.get("start"), int):
        return path["start"] // MINUTE * MINUTE
    try:
        stamp = parse_time(order.inputs.entry_time)
        return minute(stamp) if stamp else None
    except ValueError:
        return None


@dataclass(frozen=True)
class _Sample:
    order: Trade
    time: int
    positive: bool
    keys: frozenset
    stop: Decimal
    target: Decimal
    pullback: Decimal


def _sample(order, path, t, cut, bars):
    fill, leave, touch = (path.get(k) for k in ("fill", "exit", "touch"))
    # An exit logged at midnight may have matched the preceding candle.
    try:
        actual = parse_time(order.inputs.exit_time)
    except ValueError:
        return "离场时间无效"
    if (actual and minute(actual) >= cut) or any(isinstance(x, int) and x >= cut for x in (fill, leave, touch)):
        return "截止前尚未离场或首触"
    positive = path.get("group") in SUCCESS and path.get("first") == "TP"
    if not positive and not (path.get("group") == "SL" and path.get("first") == "SL"):
        return "首触未确认或不适用"
    if None in (fill, leave, touch) or not t <= fill <= min(leave, touch):
        return "成交、离场或首触时间不完整"
    data = order.inputs
    if data.direction not in DIRECTIONS or data.entry_method not in ENTRIES:
        return "方向或入场方式缺失"
    # Strip the actual outcome, journal fields and rating before reading the plan.
    inputs = Inputs(direction=data.direction, entry_method=data.entry_method, entry_price=data.entry_price,
                    stop_loss=data.stop_loss, take_profit=data.take_profit)
    plan = calculate(Trade("", inputs, order.rates, "", ""))
    if not plan.stop_ratio or not plan.planned_rr:
        return "原始止损止盈计划无效"
    side = 1 if data.direction == DIRECTIONS[0] else -1
    keys = features(bars, t, side)
    if keys is None:
        return "挂单前 240 分钟缺线"
    last = strategies.price(bars[t - MINUTE][4])
    pullback = side * (last - Decimal(data.entry_price)) * 100 / last
    return _Sample(order, t, positive, frozenset(keys), plan.stop_ratio * 100, plan.planned_rr, pullback)


def _evidence(samples, chosen, start, end):
    total, n = len(samples), len(chosen)
    positive = sum(s.positive for s in chosen)
    reference = sum(s.positive for s in samples)
    return dict(start=start, end=end, n=n, positive=positive, total=total, coverage=n / total if total else 0,
                hitRate=positive / n if n else None,
                lift=(positive * total - reference * n) / (n * total) if n else None)


def _shortlist(samples, start, cut):
    parts = [(a, b, [s for s in samples if a <= s.time < b]) for a, b in _segments(start, cut)]
    choices = {}
    for conditions in RULES:
        chosen = [s for s in samples if s.keys.issuperset(conditions)]
        score = _evidence(samples, chosen, start, cut)
        if score["n"] < 6 or score["coverage"] < .2 or score["lift"] <= 0:
            continue
        segments = [_evidence(group, [s for s in chosen if a <= s.time < b], a, b)
                    for a, b, group in parts]
        if any(s["n"] < 2 or s["lift"] <= 0 for s in segments):
            continue
        ids = tuple(s.order.id for s in chosen)
        # Identical support is one hypothesis. Single conditions come first.
        if ids not in choices:
            rank = (min(s["lift"] for s in segments), score["lift"], len(chosen), -len(conditions))
            choices[ids] = rank, chosen, dict(score, conditions=list(conditions), segments=segments, ids=list(ids),
                                              exploratory=score["lift"] < .1)
    ranked = sorted(choices.values(), key=lambda item: item[0], reverse=True)
    strong = [item for item in ranked if not item[2]["exploratory"]]
    return strong[:3] or ranked[:2]


def _profile(samples):
    methods = Counter(s.order.inputs.entry_method for s in samples)
    method = methods.most_common(1)[0][0]
    directions = {s.order.inputs.direction for s in samples}
    offsets = [s.pullback for s in samples if s.order.inputs.entry_method == ENTRIES[0] and s.pullback > 0]

    def typical(values):
        return format(round(median(values), 3).normalize(), "f")

    # Only initial plans inform the distances. Both time exits are fixed in advance.
    return dict(side=next(iter(directions)) if len(directions) == 1 else "双向",
                every=EVERY, method=method, wait=EVERY if method == ENTRIES[0] else 1,
                pullback=typical(offsets) if method == ENTRIES[0] and offsets else "0.1",
                stop=typical(s.stop for s in samples), target=typical(s.target for s in samples))


def _text(p):
    if p["method"] == ENTRIES[0]:
        entry = f"从上根收盘价回调 {p['pullback']}% 挂单，{p['wait']} 分钟未成交撤单"
    else:
        entry = "按下一分钟开盘价追单"
    entry = f"{p['side']}。每 {p['every']} 分钟检查一次，空仓且满足全部条件时{entry}。"
    exit_text = (f"止损距入场价 {p['stop']}%，止盈 {p['target']}R。跳空穿损按开盘价，"
                 f"成交起满 {p['hold']} 分钟仍未触价按收盘价退出。")
    return dict(entry=entry, exit=exit_text)


def _path(prices, t, end, side, p):
    """Stop at the first gap or unresolved touch. Never charge a guessed loss."""
    order_time = t
    passive = p["method"] == ENTRIES[0]
    if passive:
        entry = prices(t - MINUTE)[3] * (1 - side * Decimal(p["pullback"]) / 100)
    for _ in range(p["wait"]):
        if t >= end:
            return "unfinished", end
        candle = prices(t)
        if candle is None:
            # A missing waiting minute leaves even the fill time uncertain.
            latest_fill = order_time + (p["wait"] - 1) * MINUTE
            return "broken", latest_fill + p["hold"] * MINUTE
        if not passive:
            entry = candle[0]
            break
        _, high, low, _ = candle
        if low <= entry <= high:
            break
        # An entire bar beyond a resting limit cannot substantiate a fill
        # at that price. Keep the potential position occupied until expiry.
        if (side > 0 and high < entry) or (side < 0 and low > entry):
            return "ambiguous", t + p["hold"] * MINUTE
        t += MINUTE
    else:
        return "unfilled", t
    fill = t
    risk = entry * Decimal(p["stop"]) / 100
    stop, target = entry - side * risk, entry + side * risk * Decimal(p["target"])
    expires = fill + p["hold"] * MINUTE
    while t < expires:
        if t >= end:
            return "unfinished", end
        candle = prices(t)
        if candle is None:
            return "broken", expires
        opening, high, low, close = candle
        loss = low <= stop if side > 0 else high >= stop
        win = high >= target if side > 0 else low <= target
        if t > fill and (opening - target) * side >= 0:
            price, reason = target, "止盈"
        elif t == fill and passive and (opening - stop) * side <= 0:
            return "ambiguous", expires
        elif (opening - stop) * side <= 0:
            price, reason = opening, "止损" if opening == stop else "跳空止损"
        elif win and loss:
            return "ambiguous", t + MINUTE
        elif win and passive and t == fill and (opening - entry) * side > 0 > (close - target) * side:
            # The favourable extreme may precede the limit fill. Reserve the
            # remaining holding period so a possible open position cannot overlap.
            return "ambiguous", expires
        elif loss:
            price, reason = stop, "止损"
        elif win:
            price, reason = target, "止盈"
        elif t + MINUTE == expires:
            price, reason = close, "到期"
        else:
            t += MINUTE
            continue
        return dict(time=order_time, fill=fill, end=t, side=side, entry=entry, stop=stop,
                    target=target, exit=price, reason=reason), t + MINUTE


def _summary(rows, start, end):
    n = wins = 0
    total = high = drawdown = cost = Decimal(0)
    for row in rows:
        if not start <= row["end"] < end:
            continue
        n += 1
        wins += row["r"] > 0
        total += row["r"]
        cost += row["cost"]
        high = max(high, total)
        drawdown = max(drawdown, high - total)
    return dict(start=start, end=end, n=n, netR=total, avgR=total / n if n else None,
                winRate=wins / n if n else None, costR=cost, doubleR=total - cost, drawdownR=drawdown)


@dataclass
class _Run:
    conditions: list
    params: dict
    details: bool = False
    free: int = 0
    rows: list = field(default_factory=list)
    counts: Counter = field(default_factory=lambda: Counter(
        slots=0, signals=0, broken=0, ambiguous=0, unfilled=0, unfinished=0, missingHistory=0))

    def missing(self, count):
        self.counts["slots"] += count
        self.counts["broken"] += count
        self.counts["missingHistory"] += count

    def advance(self, snapshot, prices, t, end, rates):
        if snapshot is None:
            self.missing(1)
            return
        state, baseline = snapshot
        self.counts["slots"] += 1
        allowed = {"双向": 0, DIRECTIONS[0]: 1, DIRECTIONS[1]: -1}[self.params["side"]]
        if self.conditions:
            side = state.get(self.conditions[0])
            if not side or (allowed and side != allowed) or any(
                    state.get(key) not in (side, 0) for key in self.conditions[1:]):
                return
        else:
            side = allowed or baseline
            if not side:
                return
        self.counts["signals"] += 1
        result, self.free = _path(prices, t, end, side, self.params)
        if isinstance(result, str):
            self.counts[result] += 1
            return
        row = strategies.settle(result, self.params, rates)
        self.rows.append(row if self.details else {k: row[k] for k in ("end", "r", "cost")})

    def summary(self, start, end):
        stats = _summary(self.rows, start, end)
        stats.update(self.counts)
        stats["segments"] = [_summary(self.rows, a, b) for a, b in _segments(start, end)]
        if self.details:
            stats["rows"] = self.rows
        return stats


def _replay(bars, start, end, runs, rates):
    # One pass through the market. Candidates share the closed history at each
    # clock tick but their order lifetimes and last possible exit are independent.
    @lru_cache(maxsize=HISTORY + max(HOLDS) + EVERY)
    def prices(t):
        return quote(bars.get(t))

    step = EVERY * MINUTE
    grid = range(start, end, step)
    slots = grid
    if len(bars) < len(grid) * EVERY // 2:
        # The last closed bar is mandatory. On sparse data count entire gaps
        # at once, excluding slots during which this run was still occupied.
        slots = sorted(t + MINUTE for t in bars if t + MINUTE in grid)
    with localcontext() as ctx:
        ctx.prec = 80
        for run in runs:
            run.free = start
        cursor = start
        for t in chain(slots, (end,)):
            if t > cursor:
                for run in runs:
                    run.missing(max(0, (t - max(cursor, run.free)) // step))
            if t == end:
                break
            cursor = t + step
            ready = [run for run in runs if run.free <= t]
            if ready:
                snapshot = observe(prices, t)
                for run in ready:
                    run.advance(snapshot, prices, t, end, rates)
        return [run.summary(start, end) for run in runs]


def _enough(stats):
    parts = stats["segments"]
    return stats["n"] >= 6 and len(parts) >= 2 and all(p["n"] >= 2 for p in parts)


def _weakness(stats):
    if not _enough(stats):
        return "需至少 6 笔可判定交易，且前后两段各至少 2 笔。"
    if any(p["netR"] <= 0 for p in stats["segments"]):
        return "前后两段净 R 未能均为正。"
    return ""


def _rank(stats):
    # A plan with no completions must not outrank one with measurable losses.
    enough = _enough(stats)
    evidence = min(p["netR"] for p in stats["segments"]) if enough else stats["n"]
    return enough, evidence, stats["netR"] - stats["drawdownR"]


def _params(p):
    if p["every"] != EVERY or p["hold"] not in HOLDS:
        raise ValueError("观察或持仓周期无效。")
    return strategies.params(dict(strategies.DEFAULTS, **p))


def fit(trades, paths, bars, tz, *, start=None, end=None, rates=None):
    """Only order dates set the horizon. Never inspect test outcomes or test bars."""
    tz = zone(tz) if isinstance(tz, str) else tz
    offset = int(tz.utcoffset(None).total_seconds()) * 1000
    excluded = Counter()
    dated = []
    for order in trades:
        t = _order_time(order, paths.get(order.id, {}))
        if t is None:
            excluded["无挂单时间"] += 1
        else:
            dated.append((t, order))
    dated.sort(key=lambda row: (row[0], row[1].id))
    if start is None and dated:
        start = (dated[0][0] + offset) // DAY * DAY - offset
    if end is None and dated:
        end = ((dated[-1][0] + offset) // DAY + 1) * DAY - offset
    result = dict(start=start, end=end, cut=None, trainDays=0, testDays=0, n=0, positive=0, negative=0,
                  candidates=[], reason="", excluded=excluded, expected=0, present=0, warmup=0)
    if start is None or end is None or end - start < 2 * DAY:
        return dict(result, reason="至少需要两个完整交易日来划分训练和检验区间。")
    if (start + offset) % DAY or (end + offset) % DAY:
        raise ValueError("请选择从工作台时区零点起算的完整交易日。")
    days = (end - start) // DAY
    cut = cutoff(start, end)
    train_days = (cut - start) // DAY
    result.update(cut=cut, trainDays=train_days, testDays=days - train_days, **_coverage(bars, start, cut))
    samples = []
    for t, order in dated:
        if start <= t < cut:
            sample = _sample(order, paths.get(order.id, {}), t, cut, bars)
            if isinstance(sample, str):
                excluded[sample] += 1
            else:
                samples.append(sample)
    positive = sum(s.positive for s in samples)
    result.update(n=len(samples), positive=positive, negative=len(samples) - positive)
    if train_days < 2 or len(samples) < 12 or min(positive, len(samples) - positive) < 4:
        return dict(result, reason="训练至少需要 2 天、12 笔可判定订单，达标与先止损各至少 4 笔。")
    choices = _shortlist(samples, start, cut)
    if not choices:
        return dict(result, reason="暂无条件覆盖至少 6 笔及 20% 的订单，且总体与前后两段达标率均有提高。")
    rates = rates or samples[-1].order.rates
    runs, candidates = [], []
    for _, selected, evidence in choices:
        try:
            profile = _profile(selected)
            _params(dict(profile, hold=HOLDS[0]))
        except (InvalidOperation, ValueError):
            continue
        candidates.append(dict(evidence, cut=cut, end=end, symbol=selected[0].order.inputs.symbol,
                               tz=str(tz), rates={k: str(v) for k, v in asdict(rates).items()}))
        runs.extend(_Run(evidence["conditions"], dict(profile, hold=h)) for h in HOLDS)
    if not candidates:
        return dict(result, reason="入选订单的挂单或止损止盈距离超出可模拟范围。")
    stats = _replay(bars, start, cut, runs, rates)
    for i, candidate in enumerate(candidates):
        indices = range(i * len(HOLDS), (i + 1) * len(HOLDS))
        best = max(indices, key=lambda j: _rank(stats[j]))
        p = runs[best].params
        reason = _weakness(stats[best])
        if candidate["exploratory"]:
            reason = (f"观察项覆盖 {candidate['n']}/{candidate['total']} 笔，达标率提高 "
                      f"{candidate['lift'] * 100:.2f} 个百分点，未达 10 个百分点。") + reason
        candidate.update(params=p, train=stats[best], passed=not reason, reason=reason, **_text(p))
    result["candidates"] = sorted(candidates, key=lambda c: _rank(c["train"]), reverse=True)
    return result


def verify(candidate, bars):
    """Frozen inputs only. A second pass over other candidates cannot affect this one."""
    start, end = candidate["cut"], candidate["end"]
    offset = int(zone(candidate["tz"]).utcoffset(None).total_seconds()) * 1000
    if not candidate["start"] < start < end or (start + offset) % DAY or (end + offset) % DAY:
        raise ValueError("检验区间必须从训练截止日开始，并按完整交易日计算。")
    if tuple(candidate["conditions"]) not in RULES:
        raise ValueError("缺少可重放的入场条件。")
    p = _params(candidate["params"])
    rates = Rates(**{key: Decimal(value) for key, value in candidate["rates"].items()})
    control = ("按前 15 分钟收盘相对区间中点的方向入场，居中跳过" if p["side"] == "双向"
               else f"每 {EVERY} 分钟按固定方向{p['side']}")
    control += "，沿用相同挂单、退出与费用。"
    main, baseline = _replay(bars, start, end, [_Run(candidate["conditions"], p, True), _Run([], p)], rates)
    coverage = _coverage(bars, start, end)
    warnings = []
    if coverage["present"] < coverage["expected"] or coverage["warmup"]:
        warnings.append("行情有缺口，仅统计连续且可判定的交易。")
    if main["ambiguous"]:
        warnings.append("触价顺序不明的交易未计入盈亏。")
    return dict(start=start, end=end, main=main, baseline=baseline, control=control,
                reason="".join(warnings) + _weakness(main), **coverage)
