"""Local, point-in-time descriptions of trading decisions.

The time of a decision is the beginning of the minute it was entered in.
An entry at 09:07:59 can only see through the 09:06 candle.
"""
from collections import Counter, defaultdict
from dataclasses import dataclass, replace
from datetime import datetime
from decimal import Decimal
from heapq import nsmallest
from math import dist
from random import SystemRandom
import re
from statistics import median

from .calculations import Result, calculate
from .contracts import instrument
from .market import DAY, MINUTE, minute
from .orders import DIRECTIONS, ENTRIES, Trade, parse_time

WINDOWS = (5, 15, 60, 240)
ACTIONS = ("挂多", "挂空", "等待", "放弃", "风险受限", "没注意", "没看盘", "记不清")
BLIND = ACTIONS[:4]
UNKNOWN = ACTIONS[4:]
PERIOD = 15 * MINUTE


@dataclass(frozen=True)
class Sample:
    order: Trade
    result: Result
    time: int
    side: int
    x: tuple = ()
    last: float | None = None
    shapes: tuple = ()

    def plan(self):
        # A later exit error must not affect the pre-order price/risk statistics.
        raw = replace(self.order.inputs, exit_time="", exit_price="", note="", grade="", mistake="", tags=())
        return calculate(replace(self.order, inputs=raw))

    def info(self, *, notes=False):
        data = self.order.inputs
        out = dict(order=self.order.id, time=self.time, action=BLIND[0 if self.side > 0 else 1],
                   method=data.entry_method, status=self.result.status, r=self.result.net_r,
                   grade=data.grade, tags=data.tags)
        if notes:
            out.update(note=data.note, mistake=data.mistake)
        return out


def ordered(trades, contracts, inst, before=None):
    samples = []
    for trade in trades:
        if instrument(trade.inputs.symbol, contracts) != inst or trade.inputs.direction not in DIRECTIONS:
            continue
        try:
            at = parse_time(trade.inputs.entry_time)
        except ValueError:
            continue
        if at is None:
            continue
        t = minute(at)
        if before is None or t < before:
            # Neither a later invalid exit nor a pending fill should erase an observed intention.
            result = calculate(trade)
            samples.append(Sample(trade, result, t, 1 if trade.inputs.direction == DIRECTIONS[0] else -1))
    return sorted(samples, key=lambda s: (s.time, parse_time(s.order.inputs.entry_time), s.order.created_at, s.order.id))


def context(bars, t, n, *, shapes=False):
    """Return normalized displacement and location in the last n *closed* minutes."""
    rows = [bars.get(k) for k in range(t - n * MINUTE, t, MINUTE)]
    if None in rows:
        return ()
    high = max(r[2] for r in rows)
    low = min(r[3] for r in rows)
    last = rows[-1][4]
    if high == low:
        return (0., 0., 0., 0.) if shapes else (0., 0.)
    opening = rows[0][1]
    extent = high - low
    base = ((last - opening) / extent, 2 * (last - low) / extent - 1)
    if not shapes:
        return base
    lower = min(opening, last) - low
    upper = high - max(opening, last)
    return (*base, (last - sum(r[4] for r in rows) / n) / extent, (lower - upper) / extent)


def features(bars, t):
    values = tuple(v for n in WINDOWS for v in context(bars, t, n))
    return values if len(values) == 2 * len(WINDOWS) else ()


def enrich(samples, bars):
    result = []
    for s in samples:
        windows = [context(bars, s.time, n, shapes=True) for n in WINDOWS]
        if not all(windows):
            continue
        x = tuple(v for plane in windows for v in plane[:2])
        shapes = tuple(v for plane in windows for v in plane)
        result.append(replace(s, x=x, last=bars[s.time - MINUTE][4], shapes=shapes))
    return result


def neighbors(bank, x, count=17):
    return nsmallest(count, bank, key=lambda s: dist(s.x, x))


def predict(bank, x):
    near = neighbors(bank, x)
    longs = sum(s.side > 0 for s in near)
    return (1 if longs * 2 > len(near) else -1), longs, len(near)


def outcomes(samples):
    valid = [s.result.net_r for s in samples if s.result.counts_as_trade]
    return dict(n=len(samples), longs=sum(s.side > 0 for s in samples),
                settled=len(valid), total=sum(valid, Decimal(0)), wins=sum(r > 0 for r in valid))


def groups(samples, keys):
    sets = defaultdict(list)
    for s in samples:
        for key in dict.fromkeys(keys(s)):
            if key:
                sets[key].append(s)
    return [dict(key=k, **outcomes(v), examples=[s.order.id for s in v[-6:][::-1]])
            for k, v in sorted(sets.items(), key=lambda p: -len(p[1]))[:18]]


def phrases(samples):
    """Repeated literal substrings, at most one vote per order. No strategy ontology."""
    words = Counter()
    for s in samples:
        raw = f"{s.order.inputs.note[:1400]} {s.order.inputs.mistake[:600]}"
        tokens = re.findall(r"[一-鿿]{2,}|[a-zA-Z][\w.+-]{1,18}", raw, re.ASCII)
        terms = set()
        for token in tokens:
            if token.isascii():
                terms.add(token.upper())
            else:
                for n in range(2, min(len(token), 6) + 1):
                    terms.update(token[i:i + n] for i in range(len(token) - n + 1))
        words.update(terms)
    chosen = []
    for word, n in sorted(words.items(), key=lambda p: (-p[1] * (len(p[0]) + 1), p[0])):
        if n < 2 or word in ("这个", "一个", "可以", "没有", "这里", "但是", "然后", "还是", "可能"):
            continue
        if any(word in w or w in word for w, _ in chosen):
            continue
        chosen.append((word, n))
        if len(chosen) >= 12:
            break
    return [dict(key=w, count=n, examples=[s.order.id for s in reversed(samples)
                 if w in (s.order.inputs.note + " " + s.order.inputs.mistake).upper()][:6]) for w, n in chosen]


def profile(samples, data, tz, requested=None):
    count = len(data)
    cut = requested if requested is not None else min(300, max(1, count * 2 // 3))
    cut = min(max(cut, 1), count)
    # Do not put two orders at the same instant on opposite sides of the split.
    while 0 < cut < count and data[cut - 1].time == data[cut].time:
        cut += 1
    bank, later = data[:cut], data[cut:]
    majority = 1 if sum(s.side for s in bank) > 0 else -1
    tests = []
    for sample in later:
        side, votes, k = predict(bank, sample.x)
        tests.append(dict(**sample.info(), votes=votes, k=k, close=sample.x[3],
                          local=side == sample.side, majority=majority == sample.side,
                          middle=(sample.x[3] >= 0) == (sample.side > 0),
                          momentum=(sample.x[4] >= 0) == (sample.side > 0)))
    scores = {name: sum(row[name] for row in tests) for name in ("local", "majority", "middle", "momentum")}
    zones = groups(data, lambda s: [["下沿", "下半区", "上半区", "上沿"][min(3, int((1 + s.x[3]) * 2))]])
    for zone in zones:
        zone["rank"] = ["下沿", "下半区", "上半区", "上沿"].index(zone["key"])
    def session(sample):
        h = datetime.fromtimestamp(sample.time / 1000, tz).hour // 4 * 4
        return [f"{h:02d}–{h + 4:02d} 时"]

    def med(field):
        seq = [getattr(s.result, field) for s in samples if getattr(s.result, field) is not None]
        return median(seq) if seq else None

    return dict(**outcomes(samples), covered=count, cut=cut, scores=scores, tests=tests[::-1],
                referenceEnd=bank[-1].time if bank else None, first=samples[0].time if samples else None,
                last=samples[-1].time if samples else None, stop=med("stop_ratio"), target=med("planned_rr"),
                zones=sorted(zones, key=lambda z: z["rank"]), methods=groups(samples, lambda s: [s.order.inputs.entry_method]),
                hours=sorted(groups(samples, session), key=lambda p: p["key"]),
                grades=groups(samples, lambda s: [s.order.inputs.grade]),
                tags=groups(samples, lambda s: s.order.inputs.tags), phrases=phrases(samples),
                noted=sum(bool(s.order.inputs.note.strip() or s.order.inputs.mistake.strip()) for s in samples),
                matched=outcomes([s for s, t in zip(later, tests) if t["local"]]),
                different=outcomes([s for s, t in zip(later, tests) if not t["local"]]),
                examples=[s.info() for s in data[::-1]])


def similar(data, order):
    sample = next((s for s in data if s.order.id == order), None)
    if not sample:
        raise ValueError("这笔订单缺少有效时间、方向或挂单前连续 240 分钟行情。")
    bank = [s for s in data if s.time < sample.time]
    found = neighbors(bank, sample.x)
    opposite = neighbors([s for s in bank if s.side != sample.side], sample.x, 3)
    return dict(target=sample.info(notes=True), x=sample.x, prior=len(bank),
                opposite=[dict(**s.info(), distance=dist(sample.x, s.x)) for s in opposite],
                near=[dict(**s.info(notes=True), x=s.x, distance=dist(sample.x, s.x)) for s in found])


def compare_pair(data, bars, first, second):
    pair = []
    for uid in (first, second):
        s = next((r for r in data if r.order.id == uid), None)
        if not s or first == second:
            raise ValueError("请选择两笔有完整盘面的不同订单。")
        pair.append(dict(chart=blind_chart(bars, s.time), x=s.x, time=s.time, original=s.info(notes=True)))
    return pair


def blind_chart(bars, t):
    """A sealed card contains no absolute price, symbol, date, order ID or future bar."""
    base = bars[t - MINUTE][4]
    chart = {}
    start = t
    while t - start < 73 * 60 * MINUTE and start - MINUTE in bars:
        start -= MINUTE
    for n in (1, 5, 15, 60):
        buckets = []
        step = n * MINUTE
        first = max(start, (t - 1) // step * step - 71 * step)
        for j in range(first, t, MINUTE):
            row = bars[j]
            at = j // step * step
            if not buckets or at != buckets[-1][0]:
                buckets.append([at, *row[1:]])
            else:
                bar = buckets[-1]
                bar[2], bar[3], bar[4] = max(bar[2], row[2]), min(bar[3], row[3]), row[4]
        # Relative end times align the partial newest candle with the shorter periods.
        chart[str(n)] = [[min(0, r[0] + step - t),
                          *[round((v / base - 1) * 100, 6) for v in r[1:]]] for r in buckets]
    return chart


def deck(data, bars, *, single=None, rng=None, occupied=(), recent=()):
    """Pair similar but contradictory decisions, plus times with no recorded order."""
    rng = rng or SystemRandom()
    if single:
        one = next((s for s in data if s.order.id == single), None)
        if not one:
            raise ValueError("这笔订单需要方向、时间和挂单前连续 240 分钟行情，才能重新判断。")
        return [dict(chart=blind_chart(bars, one.time), x=one.x, original=one.info(notes=True), pair=0, time=one.time)]
    # Prefer held-back examples; cap the quadratic search on long journals.
    pool = data[300:] if len(data) >= 340 else data
    unique = {s.time: s for s in pool}
    if not unique:
        raise ValueError("没有可出题的记录。请检查合约和挂单前连续 240 分钟行情。")
    pool = list(unique.values())
    if len(pool) > 450:
        pool = rng.sample(pool, 450)
    recent = set(recent)
    ranked = []
    for i, s in enumerate(pool):
        for v in pool[i + 1:]:
            if v.side == s.side or abs(v.time - s.time) < PERIOD:
                continue
            penalty = (int((v.x[3] > 0) != (s.x[3] > 0)) * 2 + int(s.order.inputs.entry_method != v.order.inputs.entry_method)
                       + int(abs(v.time - s.time) < 3 * DAY) + 2 * int(s.time in recent or v.time in recent))
            ranked.append((penalty + dist(s.x, v.x) + rng.random() * .18, i, v.time))
    selected = []
    pairs = 0
    used = set()
    for spacing in (18 * 60 * MINUTE, PERIOD):
        for _, i, at in sorted(ranked):
            if pairs >= 3:
                break
            a, b = pool[i], unique[at]
            if any(abs(t - u) < spacing for t in (a.time, b.time) for u in used):
                continue
            pairs += 1
            selected.extend([(a.time, a, pairs), (b.time, b, pairs)])
            used.update((a.time, b.time))
    rng.shuffle(pool)
    for sample in sorted(pool, key=lambda s: s.time in recent):
        if len(selected) >= 6:
            break
        if sample.time not in used:
            selected.append((sample.time, sample, 0))
            used.add(sample.time)
    occupied = set(occupied) | {s.time for s in data}
    times = [t for t in bars if t % PERIOD == 0 and min(unique) <= t <= max(unique)
             and all(k not in occupied for k in range(t - 2 * PERIOD, t + 2 * PERIOD + MINUTE, MINUTE))]
    rng.shuffle(times)
    controls = [(t, x) for t in times[:400] if (x := features(bars, t))]
    for _, s, _ in selected[:min(2, len(selected))]:
        if not controls:
            break
        t, _ = min(controls, key=lambda p: dist(s.x, p[1]))
        controls = [p for p in controls if abs(p[0] - t) > 4 * PERIOD]
        selected.append((t, None, 0))
    rng.shuffle(selected)
    return [dict(chart=blind_chart(bars, t), x=features(bars, t), time=t, original=s.info(notes=True) if s else None, pair=pair)
            for t, s, pair in selected]


def candidate_plan(near, side, close):
    """A historical plan, never an assumed fill. Aggregate like-for-like intentions only."""
    same = [s for s in near if s.side == side and s.order.inputs.entry_method in ENTRIES and s.last]
    if not same:
        return None
    method = max(ENTRIES, key=lambda m: sum(s.order.inputs.entry_method == m for s in same))
    plans = []
    for s in same:
        if s.order.inputs.entry_method != method:
            continue
        raw = s.plan()
        if raw.stop_ratio and raw.planned_rr:
            delta = Decimal(s.order.inputs.entry_price) / Decimal(str(s.last)) - 1
            plans.append((delta, raw.stop_ratio, raw.planned_rr))
    if len(plans) < 3:
        return None
    change, risk, rr = (median(col) for col in zip(*plans))
    entry = Decimal(str(close)) * (1 + change)
    stop, target = entry * (1 - side * risk), entry * (1 + side * risk * rr)
    if min(stop, target) <= 0:
        return None
    return dict(n=len(plans), method=method, entry=entry, stop=stop, target=target, offset=change,
                stopRatio=risk, rr=rr)


def forecast(bank, bars, start, feedback=(), budget=6):
    """No ranking against later slots. Only the first strong vote in each block can qualify."""
    if len(bank) < 5:
        raise ValueError("静默跟练需要当天以前至少 5 笔有完整盘面的决定。")
    if any(s.time >= start for s in bank):
        raise ValueError("参考样本必须早于跟练日。")
    if budget not in (2, 3, 4, 6, 8, 12):
        raise ValueError("请选择每日候选上限。")
    proposals = []
    known = [f for f in feedback if f["time"] < start and f["action"] in BLIND and f.get("x")]
    for block in range(start, start + DAY, DAY // budget):
        for t in range(block, block + DAY // budget, PERIOD):
            x = features(bars, t)
            if not x:
                continue
            side, votes, k = predict(bank, x)
            if max(votes, k - votes) * 5 < 4 * k:
                continue
            # Unobserved slots and risk limits never count as negative training labels.
            close = nsmallest(5, known, key=lambda f: dist(x, f["x"]))
            abstentions = sum(f["action"] in BLIND[2:] for f in close)
            if len(close) >= 3 and abstentions * 3 >= len(close) * 2:
                continue
            source = neighbors(bank, x)
            proposals.append(dict(time=t, action=BLIND[0 if side > 0 else 1], votes=votes, k=k, until=t+PERIOD,
                                  x=x, neighbors=[s.order.id for s in source[:3]],
                                  plan=candidate_plan(source, side, bars[t - MINUTE][4]),
                                  labeled=len(close), passed=abstentions))
            break
    return proposals


def clock_baseline(bars, start, budget):
    """Precommit the same maximum budget, one simple direction call per block at its start."""
    result = []
    for at in range(start, start + DAY, DAY // budget):
        x = context(bars, at, 15)
        if x:
            result.append(dict(time=at, action=BLIND[0 if x[1] >= 0 else 1]))
    return result
