"""Shared filters, chronological equity and aggregate metrics."""

from dataclasses import dataclass
from datetime import date, timezone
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


def filter_rows(rows: list[Row], filters: Filters, tz: timezone) -> list[Row]:
    filtered = []
    for trade, result in rows:
        pairs = (
            (filters.symbol, trade.inputs.symbol), (filters.direction, trade.inputs.direction),
            (filters.entry, trade.inputs.entry_method), (filters.reason, result.exit_reason),
            (filters.status, result.status),
        )
        if any(options and actual not in options for options, actual in pairs):
            continue
        if filters.start or filters.end:
            if result.entry_time is None:
                continue
            day = result.entry_time.astimezone(tz).date()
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
        curve = []
        cumulative_net = cumulative_gross = peak = max_drawdown = ZERO
        for trade, result in timed:
            cumulative_net += result.net
            cumulative_gross += result.gross
            peak = max(peak, cumulative_net)
            drawdown = peak - cumulative_net
            max_drawdown = max(max_drawdown, drawdown)
            curve.append({
                "id": trade.id, "time": result.exit_time, "symbol": trade.inputs.symbol,
                "net": result.net, "cumulative_net": cumulative_net,
                "cumulative_gross": cumulative_gross, "drawdown": drawdown,
            })
        return {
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
