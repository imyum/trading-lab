"""Collect the wallet's actual transitions without adjusting tiers or reordering trades."""
from dataclasses import dataclass, field
from datetime import timedelta
from decimal import Decimal


@dataclass
class _Performance:
    count: int = 0
    wins: int = 0
    net: Decimal = Decimal(0)
    r: Decimal = Decimal(0)
    peak: Decimal = Decimal(0)
    drawdown: Decimal = Decimal(0)

    def add(self, net, r):
        self.count += 1
        self.wins += net > 0
        self.net += net
        self.r += r
        self.peak = max(self.peak, self.r)
        self.drawdown = max(self.drawdown, self.peak - self.r)

    def report(self):
        return dict(count=self.count, wins=self.wins, net=self.net, r=self.r,
                    winRate=Decimal(self.wins) / self.count if self.count else None,
                    averageR=self.r / self.count if self.count else None,
                    maxDrawdown=self.drawdown if self.count else None)


@dataclass
class _Tier(_Performance):
    entries: int = 0
    stages: int = 0
    promotions: int = 0
    demotions: int = 0
    promotion_trades: int = 0
    versions: set = field(default_factory=set)

    def report(self):
        average = Decimal(self.promotion_trades) / self.promotions if self.promotions else None
        return dict(super().report(), entries=self.entries, stages=self.stages,
                    promotions=self.promotions, demotions=self.demotions,
                    averagePromotionTrades=average, versions=sorted(self.versions))


@dataclass
class _Risk(_Performance):
    issued_versions: set = field(default_factory=set)
    unknown: int = 0
    versions: set = field(default_factory=set)

    def report(self):
        return dict(super().report(), issuedVersions=sorted(self.issued_versions),
                    unknown=self.unknown, versions=sorted(self.versions))


class LadderHistory:
    """An event starts a new batch. Only a tier or version change starts a new stage."""

    def __init__(self, rows, index, balance, version):
        self.trades, self.events, self.stages = [], [], []
        self.tiers, self.risks = {}, {}
        self.last_close = None
        self._begin(rows, index, balance, version, "opening", "opening")

    def _begin(self, rows, index, balance, version, source, key, continued=False):
        self.rows = rows
        tier = index + 1
        entry, risk, down = rows[index]
        self.tier = self.tiers.setdefault(tier, _Tier())
        self.tier.stages += 1
        self.tier.versions.add(version)
        if not continued:
            self.tier.entries += 1
            self.visit_count = 0
        self.start = self.last_close
        self.reordered = False
        self.performance = _Performance()
        self.stage = dict(number=len(self.stages) + 1, key=f"{key}:{tier}:{version}",
                          source=source, tier=tier, version=version, risk=risk, entry=entry,
                          target=rows[tier][0] if tier < len(rows) else None, floor=down,
                          balanceBefore=balance, balanceAfter=balance, cash=Decimal(0),
                          tradeStart=len(self.trades), startTime=self.start.isoformat() if self.start else None)

    def _finish(self, reason, next_tier=None, trigger=None):
        # Opening and operations before the first close have no market timestamp.
        # A backfill may reverse time even if the two endpoints look chronological.
        issue = ("reordered" if self.reordered else "noTrades" if not self.performance.count
                 else "unknownStart" if not self.start else None)
        elapsed = None if issue else (self.last_close - self.start) // timedelta(milliseconds=1)
        self.stage.update(self.performance.report(), reason=reason, nextTier=next_tier,
                          trigger=trigger, durationMs=elapsed, timeIssue=issue,
                          endTime=self.last_close.isoformat() if self.last_close else None)
        self.stages.append(self.stage)

    def settle(self, entry, timestamp, index, sequence, r, risk, issued):
        stage = self.stage
        tier, version = stage["tier"], stage["version"]
        before, after = stage["balanceAfter"], entry["balance"]
        net = entry["amount"]
        if self.last_close is not None and timestamp < self.last_close:
            self.reordered = True
        self.last_close = timestamp
        self.visit_count += 1
        if risk not in self.risks:
            self.risks[risk] = _Risk()
        group = self.risks[risk]
        group.versions.add(version)
        if issued.get("version") is None:
            group.unknown += 1
        else:
            group.issued_versions.add(issued["version"])
        for sample in (group, self.tier, self.performance):
            sample.add(net, r)
        stage["balanceAfter"] = after
        # Count only newly crossed lines. A prior large gain can leave the
        # account over the next threshold before this settlement even begins.
        crossed = 0
        if index + 1 > tier:
            crossed = sum(before < row[0] <= after for row in self.rows[tier:])
            self.tier.promotions += 1
            self.tier.promotion_trades += self.visit_count
        elif index + 1 < tier:
            crossed = sum(after <= row[2] < before for row in self.rows[1:tier])
            self.tier.demotions += 1
        self.trades.append(dict(id=entry["id"], time=entry["time"], sequence=sequence,
                                batch=len(self.events) + 1, stage=stage["number"],
                                version=version, risk=risk, issuedTier=issued.get("tier"),
                                issuedVersion=issued.get("version"), net=net, r=r,
                                beforeTier=tier, afterTier=index + 1, crossedLines=crossed,
                                balanceBefore=before, balanceAfter=after))
        if index + 1 != tier:
            reason = "promotion" if index + 1 > tier else "demotion"
            self._finish(reason, index + 1, entry["id"])
            self._begin(self.rows, index, after, version, reason, "trade:" + entry["id"])

    def change(self, kind, rows, index, balance, version, cash=None):
        stage = self.stage
        same = index + 1 == stage["tier"]
        boundary = not same or kind == "rules"
        number = len(self.events) + 1
        self.events.append(dict(number=number, kind=kind, stage=stage["number"],
                                toStage=stage["number"] + int(boundary),
                                time=self.last_close.isoformat() if self.last_close else None,
                                beforeTier=stage["tier"], afterTier=index + 1,
                                beforeVersion=stage["version"], afterVersion=version,
                                balanceBefore=stage["balanceAfter"], balanceAfter=balance,
                                beforeRisk=stage["risk"], afterRisk=rows[index][1],
                                amount=cash["amount"] if cash else None,
                                sequence=cash["sequence"] if cash else None,
                                note=cash["note"] if cash else ""))
        if boundary:
            # Cash that moves the account belongs between the two balances.
            # A same-tier version switch continues the visit for promotion length.
            self._finish(kind, index + 1)
            self._begin(rows, index, balance, version, kind, f"event:{number}", continued=same)
        else:
            stage["balanceAfter"] = balance
            stage["cash"] += cash["amount"]

    def report(self):
        self._finish("current")
        current = self.stage
        target = current["target"]
        remaining = max(Decimal(0), target - current["balanceAfter"]) if target is not None else None
        summary = dict(promotions=sum(t.promotions for t in self.tiers.values()),
                       demotions=sum(t.demotions for t in self.tiers.values()),
                       currentCount=current["count"], currentR=current["r"],
                       currentNet=current["net"], remaining=remaining)
        return dict(summary=summary, stages=self.stages, trades=self.trades, events=self.events,
                    tiers=[dict(t.report(), tier=i) for i, t in sorted(self.tiers.items())],
                    risks=[dict(g.report(), risk=r) for r, g in sorted(self.risks.items())])
