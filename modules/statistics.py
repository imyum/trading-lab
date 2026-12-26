"""Shared filters, chronological equity and aggregate metrics."""

from dataclasses import dataclass
from datetime import date, timezone
from itertools import product
from statistics import median
from decimal import Decimal, localcontext

from .calculations import Result
from .orders import PENDING_ENTRY, Trade, parse_time

ZERO = Decimal(0)
Row = tuple[Trade, Result]
GROUPS = ("入场方式", "交易方向", "交易标的", "出场原因")


@dataclass(frozen=True)
class Filters:
    start: date | None = None
    end: date | None = None
    symbol: tuple[str, ...] = ()
    direction: tuple[str, ...] = ()
    entry: tuple[str, ...] = ()
    reason: tuple[str, ...] = ()
    status: tuple[str, ...] = ()
    by_close: bool = False
    tags: tuple[str, ...] = ()
    query: str = ""
    untagged: bool = False
    grade: tuple[str, ...] = ()
    mistake: tuple[str, ...] = ()


def filter_rows(rows: list[Row], filters: Filters, tz: timezone) -> list[Row]:
    filtered = []
    for trade, result in rows:
        pairs = (
            (filters.symbol, trade.inputs.symbol), (filters.direction, trade.inputs.direction),
            (filters.entry, trade.inputs.entry_method), (filters.reason, result.exit_reason),
            (filters.status, result.status),
            (filters.grade, trade.inputs.grade.strip()), (filters.mistake, trade.inputs.mistake.strip()),
        )
        if any(options and actual not in options for options, actual in pairs):
            continue
        if filters.untagged and trade.inputs.tags:
            continue
        if filters.tags and not set(filters.tags).intersection(trade.inputs.tags):
            continue
        if filters.query and not any(filters.query.casefold() in field.casefold()
                                     for field in (trade.inputs.note, trade.inputs.grade, trade.inputs.mistake,
                                                   trade.id, *trade.inputs.tags)):
            continue
        if filters.start or filters.end:
            stamp = result.exit_time if filters.by_close else result.entry_time
            if stamp is None:
                continue
            day = stamp.astimezone(tz).date()
            if (filters.start and day < filters.start) or (filters.end and day > filters.end):
                continue
        filtered.append((trade, result))
    return filtered


def group_by_close_day(rows: list[Row], tz: timezone) -> tuple[dict[date, list[Row]], int]:
    days: dict[date, list[Row]] = {}
    untimed = 0
    for trade, result in rows:
        if not result.counts_as_trade:
            continue
        if result.exit_time is None:
            untimed += 1
            continue
        day = result.exit_time.astimezone(tz).date()
        days.setdefault(day, []).append((trade, result))
    for trades in days.values():
        trades.sort(key=lambda row: (row[1].exit_time, parse_time(row[0].created_at), row[0].id))
    return days, untimed


def _ratio(numerator: Decimal | int, denominator: Decimal | int) -> Decimal | None:
    return Decimal(numerator) / Decimal(denominator) if denominator else None


def _streaks(ordered: list[Result]) -> tuple[int, int]:
    wins = losses = longest_win = longest_loss = 0
    for result in ordered:
        wins = wins + 1 if result.net > 0 else 0
        losses = losses + 1 if result.net < 0 else 0
        longest_win, longest_loss = max(wins, longest_win), max(losses, longest_loss)
    return longest_win, longest_loss


def _seconds(result: Result) -> Decimal:
    duration = result.duration
    return Decimal(duration.days * 86400 + duration.seconds) + Decimal(duration.microseconds).scaleb(-6)


def summarize(rows: list[Row]) -> dict:
    valid = [(trade, result) for trade, result in rows if result.counts_as_trade]
    wins = [result.net for _, result in valid if result.net > 0]
    losses = [result.net for _, result in valid if result.net < 0]
    timed = sorted(
        ((trade, result) for trade, result in valid if result.exit_time is not None),
        key=lambda item: (item[1].exit_time, parse_time(item[0].created_at), item[0].id),
    )
    longest_win, longest_loss = _streaks([result for _, result in timed])
    with localcontext() as ctx:
        ctx.prec = 180
        net_total = sum((result.net for _, result in valid), ZERO)
        win_total, loss_total = sum(wins, ZERO), sum(losses, ZERO)
        avg_win, avg_loss = _ratio(win_total, len(wins)), _ratio(loss_total, len(losses))
        durations = [_seconds(result) for _, result in valid if result.duration is not None]
        multiples = [r.net_r for _, r in valid]
        net_r = sum(multiples, ZERO)
        fee_r = sum((r.fees / r.risk for _, r in valid), ZERO)
        slip_r = sum((r.slippage / r.risk for _, r in valid), ZERO)
        curve = []
        running_r = peak_r = max_dd_r = ZERO
        peak_index = trough_index = dd_start = 0
        cumulative_net = cumulative_gross = peak = max_drawdown = ZERO
        for trade, result in timed:
            cumulative_net += result.net
            cumulative_gross += result.gross
            peak = max(peak, cumulative_net)
            drawdown = peak - cumulative_net
            max_drawdown = max(max_drawdown, drawdown)
            running_r += result.net_r
            if running_r >= peak_r:
                peak_r, peak_index = running_r, len(curve) + 1
            dd_r = peak_r - running_r
            if dd_r > max_dd_r:
                max_dd_r, dd_start, trough_index = dd_r, peak_index, len(curve) + 1
            curve.append({
                "net_r": result.net_r, "cumulative_r": running_r, "drawdown_r": dd_r,
                "id": trade.id, "time": result.exit_time, "symbol": trade.inputs.symbol,
                "net": result.net, "cumulative_net": cumulative_net,
                "cumulative_gross": cumulative_gross, "drawdown": drawdown,
            })
        return {
            "net_r": net_r, "avg_r": _ratio(net_r, len(valid)),
            "median_r": median(multiples) if valid else None,
            "best_r": max(multiples, default=None), "worst_r": min(multiples, default=None),
            "gross_r": net_r + fee_r + slip_r, "fee_r": fee_r, "slip_r": slip_r,
            "cost_r": fee_r + slip_r, "max_dd_r": max_dd_r if timed else None,
            "dd_range": (dd_start, trough_index),
            "total": len(rows), "valid": len(valid), "wins": len(wins), "losses": len(losses),
            "flat": len(valid) - len(wins) - len(losses),
            "pending_entry": sum(result.status == PENDING_ENTRY for _, result in rows),
            "incomplete": sum(result.status == "数据不完整" for _, result in rows),
            "invalid": sum(result.status == "数据无效" for _, result in rows),
            "untimed": len(valid) - len(timed), "win_rate": _ratio(len(wins), len(valid)),
            "risk": sum((result.risk for _, result in valid), ZERO),
            "gross": sum((result.gross for _, result in valid), ZERO), "net": net_total,
            "fees": sum((result.fees for _, result in valid), ZERO),
            "slippage": sum((result.slippage for _, result in valid), ZERO),
            "avg_net": _ratio(net_total, len(valid)), "avg_win": avg_win, "avg_loss": avg_loss,
            "avg_rr": _ratio(avg_win, abs(avg_loss)) if wins and losses else None,
            "profit_factor": _ratio(win_total, abs(loss_total)) if losses else (
                Decimal("Infinity") if wins else None
            ),
            "max_drawdown": max_drawdown if timed else None, "longest_win": longest_win,
            "longest_loss": longest_loss, "avg_seconds": _ratio(sum(durations, ZERO), len(durations)),
            "curve": curve,
        }


def classify(rows: list[Row], group: str) -> list[dict]:
    selectors = {
        "入场方式": lambda trade, result: trade.inputs.entry_method,
        "交易方向": lambda trade, result: trade.inputs.direction,
        "交易标的": lambda trade, result: trade.inputs.symbol,
        "出场原因": lambda trade, result: result.exit_reason,
    }
    buckets = {}
    for trade, result in rows:
        if result.counts_as_trade:
            key = selectors[group](trade, result) or "未填写"
            buckets.setdefault(key, []).append(result)
    with localcontext() as ctx:
        ctx.prec = 180
        table = []
        for key, results in sorted(buckets.items()):
            count = len(results)
            net = sum((result.net for result in results), ZERO)
            costs = sum((result.fees + result.slippage for result in results), ZERO)
            table.append({
                "name": key, "count": count, "win_rate": _ratio(sum(r.net > 0 for r in results), count),
                "net": net, "avg_net": _ratio(net, count), "costs": costs,
            })
        return table

DIMENSIONS = (*GROUPS, "标签", "开仓星期", "开仓小时", "开仓月份", "平仓月份",
              "持仓时长", "计划盈亏比", "止损幅度", "风险金额", "执行成本", "执行评级", "失误类型", "复盘笔记情况")
WEEK = tuple("周" + day for day in "一二三四五六日")


def _band(value, edges, labels):
    if value is None:
        return None
    return labels[sum(value >= edge for edge in edges)]


def _keys(trade, r, dimension, tz):
    data = trade.inputs
    if dimension == "标签":
        return tuple(dict.fromkeys(data.tags)) or (None,)
    start = r.entry_time.astimezone(tz) if r.entry_time else None
    selectors = {
        "交易标的": lambda: data.symbol or None,
        "入场方式": lambda: data.entry_method,
        "交易方向": lambda: data.direction,
        "出场原因": lambda: r.exit_reason,
        "开仓星期": lambda: WEEK[start.weekday()] if start else None,
        "开仓小时": lambda: start.strftime("%H:00") if start else None,
        "开仓月份": lambda: start.strftime("%Y-%m") if start else None,
        "平仓月份": lambda: r.exit_time.astimezone(tz).strftime("%Y-%m") if r.exit_time else None,
        "持仓时长": lambda: _band(_seconds(r) if r.duration is not None else None,
                             (900, 1800, 3600, 7200, 14400),
                             ("<15 分", "15–30 分", "30–60 分", "1–2 小时", "2–4 小时", "≥4 小时")),
        "计划盈亏比": lambda: _band(r.planned_rr, (1, 2, 3, 4), ("<1", "1–2", "2–3", "3–4", "≥4")),
        "止损幅度": lambda: _band(r.stop_ratio, (Decimal(".005"), Decimal(".01"), Decimal(".02")),
                             ("<0.5%", "0.5–1%", "1–2%", "≥2%")),
        "风险金额": lambda: r.risk,
        "执行成本": lambda: _band((r.fees + r.slippage) / r.risk,
                             (Decimal(".05"), Decimal(".1"), Decimal(".2")),
                             ("<0.05R", "0.05–0.1R", "0.1–0.2R", "≥0.2R")),
        "执行评级": lambda: data.grade or "未评",
        "失误类型": lambda: data.mistake or "未标注",
        "复盘笔记情况": lambda: "有笔记" if data.note.strip() else "无笔记",
    }
    return (selectors[dimension](),)


def group_rows(rows: list[Row], dimensions: tuple[str, ...], tz: timezone) -> dict[tuple, list[Row]]:
    """Keep each trade once per distinct key, including overlapping tag groups."""
    buckets = {}
    with localcontext() as ctx:
        ctx.prec = 180
        for trade, result in rows:
            if result.counts_as_trade:
                for key in product(*(_keys(trade, result, dim, tz) for dim in dimensions)):
                    buckets.setdefault(key, []).append((trade, result))
    return buckets
