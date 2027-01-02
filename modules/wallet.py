"""Per-library simulated wallet. The CSV remains authoritative for order P&L."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from decimal import Decimal, localcontext
from hashlib import sha256
import json

from .calculations import calculate
from .ladder import LadderHistory
from .orders import number
from .storage import atomic_write

# Entry, locked price risk, downgrade threshold. Next entry is the upgrade threshold.
DEFAULT = [
    (300, 5, None), (500, 7.5, 485), (700, 10, 680), (900, 12.5, 875),
    (1100, 15, 1070), (1300, 17.5, 1265), (1500, 20, 1460), (1740, 25, 1690),
    (2040, 30, 1980), (2400, 35, 2330), (2820, 42.5, 2735), (3330, 50, 3230),
    (3980, 60, 3860), (4760, 70, 4620), (5670, 80, 5510), (6790, 95, 6600),
    (8120, 110, 7900), (9660, 125, 9410), (11410, 140, 11130),
    (13510, 160, 13190), (15910, 180, 15550), (18610, 200, 18210)
]


def positive(value):
    result = number(str(value), "金额")
    if result is None or result <= 0:
        raise ValueError("请输入大于零的金额")
    return result


def ladder(rows):
    if not isinstance(rows, list) or len(rows) != len(DEFAULT):
        raise ValueError("需要完整的 22 档风险表")
    result = []
    for i, (entry, risk, down) in enumerate(rows):
        entry, risk = positive(entry), positive(risk)
        down = positive(down) if i else None
        if risk < 5 or risk > 200 or (i and risk <= result[-1][1]):
            raise ValueError(f"第 {i+1} 档风险应逐档递增且在 5 至 200 U 之间")
        if i and not result[-1][0] < down < entry:
            raise ValueError(f"第 {i+1} 档降档线应介于上一档和本档入档净值之间")
        result.append((entry, risk, down))
    return result


def adjust(rows, index, balance, kind):
    # Trades move one step. Transfers can cross several thresholds at once.
    if kind != "withdraw" and index+1 < len(rows) and balance >= rows[index+1][0]:
        while index+1 < len(rows) and balance >= rows[index+1][0]:
            index += 1
            if kind == "trade":
                break
    elif kind != "deposit":
        while index and balance <= rows[index][2]:
            index -= 1
            if kind == "trade":
                break
    return index


def dump(obj):
    return json.dumps(obj, default=str, ensure_ascii=False).encode()


def previous_closes(entries, tz):
    """Full-account balances at the start of trading days, Monday weeks and months."""
    with localcontext() as ctx:
        ctx.prec = 160
        balance = entries[0]["balance"]
        changes = {}
        starts = set()
        for event in entries[1:]:
            if event.get("timing") == "before":
                # A transfer before the first settlement is part of the opening capital.
                balance += event["amount"]
                continue
            day = datetime.fromisoformat(event["time"]).astimezone(tz).date()
            starts.update((day, day - timedelta(days=day.weekday()), day.replace(day=1)))
            changes[day] = changes.get(day, Decimal(0)) + event["amount"]
        result = {}
        for day in sorted(starts | changes.keys()):
            if day in starts:
                result[day.isoformat()] = balance
            balance += changes.get(day, 0)
        return result


class Wallet:
    def __init__(self, root, trades):
        self.path = root / "wallet.json"
        self.trades = trades
        self.state = (json.loads(self.path.read_text("utf8")) if self.path.exists() else
                      dict(initial="300", locked=False, events=[], issued={}))
        # Ignore deleted orders and uncommitted metadata on a failed save.
        active = {t.id for t in trades}
        self.state["issued"] = {uid: meta for uid, meta in self.state["issued"].items() if uid in active}
        if trades and not self.state["locked"]:
            self.state["locked"] = True
            self.write()
        self.closed = {}
        self.results = {t.id: calculate(t) for t in trades}
        for t in trades:
            c = self.results[t.id]
            if c.counts_as_trade and c.exit_time:
                self.closed[t.id] = (c.exit_time, t.created_at, t.id, c.net, c.net_r)

    def write(self):
        atomic_write(self.path, dump(self.state))

    def remember(self, uid, snapshot):
        # Stage the version before CSV commit. A failed CSV write leaves an unused UUID,
        # never a saved order without its version. Lock only when a real order exists.
        self.state["issued"][uid] = dict(tier=snapshot["tier"], version=snapshot["version"])
        self.write()

    def snapshot(self):
        with localcontext() as ctx:
            ctx.prec = 160
            return self._replay()

    def _replay(self):
        state = self.state
        balance = Decimal(state["initial"])
        rows = ladder(DEFAULT)
        index = adjust(rows, 0, balance, "initial")
        version = 1
        history = LadderHistory(rows, index, balance, version)
        entries = [dict(kind="opening", amount=balance, balance=balance)]
        remaining = self.closed.copy()
        last_close = None
        net = total_r = Decimal(0)
        details = {}
        # Trade-only totals always use global exit order. The wallet also honors
        # intervening cash operations when an earlier market date is added later.
        for _, _, uid, pnl, r in sorted(self.closed.values()):
            net += pnl
            total_r += r
            details[uid] = dict(cumNet=net, cumR=total_r)
        # Each cash or rule event seals the preceding backtest interval. In each
        # interval, sort by market close time, never by the PC's wall clock.
        for event in [*state["events"], None]:
            ids = event["closed"] if event else list(remaining)
            batch = [remaining.pop(uid) for uid in ids if uid in remaining]
            for timestamp, _, uid, pnl, r in sorted(batch):
                balance += pnl
                index = adjust(rows, index, balance, "trade")
                entries.append(dict(kind="trade", time=timestamp.isoformat(), id=uid,
                                    amount=pnl, balance=balance))
                if last_close is None:
                    for cash in entries[1:-1]:
                        cash["time"] = timestamp.isoformat()
                last_close = timestamp.isoformat()
                details[uid].update(balance=balance, afterTier=index+1, sequence=len(entries)-1)
                history.settle(entries[-1], timestamp, index, len(entries)-1, r,
                               self.results[uid].risk, state["issued"].get(uid, {}))
            if not event:
                break
            kind = event["kind"]
            if kind == "rules":
                rows = ladder(event["rows"])
                version += 1
                if not state["locked"] or event["empty"]:
                    index = 0
            else:
                amount = Decimal(event["amount"])
                balance += amount
                # event["time"] is audit time. The sealed batches define replay order,
                # including multiple transfers after the same settlement and legacy events.
                entries.append(dict(kind=kind, time=last_close, timing="after" if last_close else "before",
                                    note=event["note"],
                                    amount=amount, balance=balance))
            index = adjust(rows, index, balance, kind)
            cash = None if kind == "rules" else dict(entries[-1], sequence=len(entries)-1)
            history.change(kind, rows, index, balance, version, cash)

        # Keep the legacy details fields for compatibility. Only issuedKnown
        # establishes an opening tier. History always reads issued directly.
        levels = {risk: i+1 for i, (_, risk, _) in enumerate(ladder(DEFAULT))}
        for t in self.trades:
            risk = self.results[t.id].risk
            old = dict(tier=levels.get(risk), version=1)
            issued = state["issued"].get(t.id)
            details.setdefault(t.id, {}).update(issued if issued is not None else old)
            details[t.id]["issuedKnown"] = bool(issued and issued.get("tier") and issued.get("version"))
        rev = sha256(dump([state, [(t.id, t.updated_at) for t in self.trades]])).hexdigest()
        for i, entry in enumerate(entries):
            entry["sequence"] = i
        return dict(initial=state["initial"], locked=state["locked"], balance=balance, tier=index+1,
                    risk=rows[index][1], rows=rows, version=version, entries=entries,
                    details=details, revision=rev, history=history.report())

    def change(self, body, commit):
        current = self.snapshot()
        if body["revision"] != current["revision"]:
            raise ValueError("钱包已更新，请重新打开后核对余额")
        original = self.state
        state = deepcopy(original)
        kind = body["kind"]
        event = dict(kind=kind, time=datetime.now(timezone.utc).isoformat())
        if kind == "rules":
            initial = positive(body["initial"])
            if current["locked"] and initial != Decimal(current["initial"]):
                raise ValueError("已有记录，初始余额已锁定")
            rows = ladder(body["rows"])
            state["initial"] = str(initial)
            if rows != current["rows"]:
                event.update(rows=rows, empty=not current["locked"])
            else:
                event = None
        elif kind in ("deposit", "withdraw"):
            amount = positive(body["amount"])
            if kind == "withdraw":
                if amount > current["balance"]:
                    raise ValueError("出金金额超过钱包余额")
                amount = amount.copy_negate()
            event.update(amount=str(amount), note=str(body.get("note", "")).strip()[:300])
            state["locked"] = True
        else:
            raise ValueError("未知钱包操作")
        if event:
            sealed = {uid for e in state["events"] for uid in e["closed"]}
            event["closed"] = sorted(self.closed.keys() - sealed)
            state["events"].append(event)
        self.state = state
        try:
            new = self.snapshot()
        finally:
            self.state = original
        if commit:
            atomic_write(self.path, dump(state))
            self.state = state
        return {k: new[k] for k in ("tier", "risk", "balance", "version")}
