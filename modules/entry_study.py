"""Read-only order research, with explicit writes only for frozen validation reports."""
from collections import defaultdict
from dataclasses import asdict
from datetime import datetime, timezone
from hashlib import sha256
from http.client import HTTPException
from threading import Lock

from . import entry_fit
from .calculations import calculate
from .contracts import instrument
from .entry_features import order_features
from .entry_path import classify
from .market import DAY, MINUTE, candles, minute
from .orders import zone
from .research import integer, text
from .research_store import packed
from .storage import file_version


HOURS = (4, 24, 72, 168)
WARMUP = 240 * MINUTE
REPORT = "entry-report"
MODEL = 1


def digest(value):
    return sha256(packed(value).encode()).hexdigest()


def day_ranges(start, end):
    """Use the same UTC files as the replay, even for non-hour time zones."""
    for day in range(start // DAY, (end - 1) // DAY + 1):
        yield day, max(day * DAY, start), min((day + 1) * DAY, end)


def order_window(trade, hours):
    result = calculate(trade)
    if not (result.counts_as_trade and result.entry_time and result.exit_time):
        return None
    start, end = minute(result.entry_time), minute(result.exit_time)
    if not 0 <= end - start <= 7 * DAY:
        return None
    return start - WARMUP, end + (hours * 60 + 1) * MINUTE


def study_periods(trades, tz, now):
    """Bound automatic fetches without hiding earlier orders or splitting a local date."""
    offset = int(tz.utcoffset(None).total_seconds() * 1000)

    def local_day(t):
        return (t + offset) // DAY * DAY - offset

    today = local_day(now)
    dates = [local_day(minute(t)) for trade in trades
             if (t := calculate(trade).entry_time) and minute(t) < today]
    if not dates:
        return []
    last = max(dates)
    chunks = defaultdict(list)
    for d in dates:
        chunks[(last - d) // (180 * DAY)].append(d)
    return [dict(start=min(batch), end=max(batch) + DAY, count=len(batch)) for _, batch in sorted(chunks.items())]


def period_for(body, periods):
    if body.get("period") is None:
        return periods[0] if periods else None
    selected = next((p for p in periods if p["start"] == body["period"]), None)
    if not selected:
        raise ValueError("可研究的日期已变化，请重新提炼。")
    return selected


def evidence_for(trades, paths, ids):
    # Deliberately omit review notes, ratings, screenshots and all validation orders.
    return [dict(paths[t.id], inputs={k: getattr(t.inputs, k) for k in
            ("direction", "entry_method", "entry_time", "exit_time", "entry_price", "exit_price",
             "stop_loss", "take_profit", "risk")}, rates=asdict(t.rates))
            for t in sorted(trades, key=lambda trade: trade.id) if t.id in ids]


def visible_report(data):
    # Historical minute traces and the complete training rows stay on disk until requested.
    return {k: v for k, v in data.items() if k not in ("trace", "evidence")}


class EntryStudy:
    def __init__(self, journal):
        self.journal = journal
        self.research = journal.research
        self.db = self.research.db
        self.lock = Lock()
        self.last_scan = None
        self.last_fit = None

    def request(self, body):
        if not isinstance(body, dict):
            raise ValueError("入场研究请求无效。")
        op = body.get("op")
        hours = body.get("hours", 24)
        if type(hours) is not int or hours not in HOURS:
            raise ValueError("请选择 4、24、72 小时或 7 天。")
        if op == "read":
            return visible_report(self.db.read(body.get("id"), REPORT))
        if op == "report-evidence":
            data = self.db.read(body.get("id"), REPORT)
            return dict(rows=sorted(data["evidence"], key=lambda x: x["start"]), zone=data["zone"])
        if op == "report-chart":
            data = self.db.read(body.get("id"), REPORT)
            index = integer(body.get("index"), 0, len(data["main"]["rows"]) - 1)
            row = data["main"]["rows"][index]
            return dict(row=row, zone=data["zone"],
                        bars=[b for b in data["trace"] if row["time"] - 72 * 60 * MINUTE <= b[0] <= row["end"]])
        if op == "history":
            return self.db.index(REPORT)
        if op == "sync":
            return self.sync(hours, body)
        with self.lock:
            if self.journal.closing.is_set():
                raise ValueError("工作台正在退出。")
            settings, contracts, trades = self.research.source()
            if op == "chart":
                return self.chart(trades, contracts, hours, text(body.get("order"), 200))
            if op == "scan":
                rows = self.scan(trades, contracts, hours)
                warning = ""
                try:
                    annotated = self.with_decisions(rows)
                except ValueError as exc:
                    warning = f"未能核对离场记录。{exc}"
                    annotated = [dict(row, decisions=[], decisionsUnavailable=True) for row in rows]
                return dict(hours=hours, rows=annotated, warning=warning, needsSync=any(row["needsSync"] for row in rows))
            if op in ("periods", "fit", "verify"):
                inst = self.research.contract(body.get("inst"), contracts)
                selected = [t for t in trades if instrument(t.inputs.symbol, contracts) == inst]
                if op == "periods":
                    return study_periods(selected, zone(settings.time_zone), minute(datetime.now(timezone.utc)))
                return self.fit_or_verify(body, inst, selected, settings, hours)
        raise ValueError("未知的入场研究操作。")

    def with_decisions(self, rows):
        # A trade review, a recollection, and a decision at the time are distinct evidence.
        notes = defaultdict(list)
        for event in self.db.index("decision"):
            if event.get("order") and event.get("stage") in ("主动离场", "移动止损"):
                notes[event["order"]].append({k: event.get(k, "") for k in
                    ("stage", "source", "time", "reason", "condition", "invalid", "inst")})
        return [dict(row, decisions=[e for e in notes[row["id"]] if e["inst"] == row["inst"]])
                for row in rows]

    def versions(self, inst, days):
        versions = []
        for day in sorted(days):
            try:
                version = file_version(self.journal.cache / f"{inst}-1m-{day}.json")
            except FileNotFoundError:
                version = None
            versions.append((day, version))
        return versions

    def scan(self, trades, contracts, hours):
        groups = defaultdict(list)
        days = defaultdict(set)
        for trade in trades:
            inst = instrument(trade.inputs.symbol, contracts)
            groups[inst].append(trade)
            window = order_window(trade, hours)
            if inst and window:
                days[inst].update(d for d, _, _ in day_ranges(*window))
        now = minute(datetime.now(timezone.utc))
        signature = (hours, now, tuple(trades), tuple(groups),
                     [(inst, self.versions(inst, dates)) for inst, dates in days.items()])
        if self.last_scan and self.last_scan[0] == signature:
            return self.last_scan[1]
        rows = []
        for inst, group in groups.items():
            bars = {r[0]: r for r in candles(self.journal.cache, sorted(days[inst]), inst=inst)} if inst else {}
            for trade in group:
                row = classify(trade, bars, hours)
                if not inst and row["reasonKey"] == "missing":
                    row.update(reason="未关联此合约", reasonKey="contract", missingAt=None)
                t = row["start"]
                side = 1 if trade.inputs.direction == "做多" else -1
                features = (order_features(bars, t, side, trade.inputs.entry_price)
                            if inst and t is not None and row["group"] != "EXCLUDED" else None)
                needs = bool(inst and t is not None and t < now and order_window(trade, hours) and (
                    (row["missingAt"] is not None and row["missingAt"] < now) or
                    (features is None and row["group"] != "EXCLUDED")))
                rows.append(dict(row, inst=inst, features=features, needsSync=needs))
        self.last_scan = (signature, rows)
        return rows

    def chart(self, trades, contracts, hours, uid):
        trade = next((t for t in trades if t.id == uid), None)
        if not trade:
            raise ValueError("原订单已变更，请刷新页面。")
        inst = instrument(trade.inputs.symbol, contracts)
        window = order_window(trade, hours)
        if not (inst and window):
            return dict(bars=[])
        bars = self.research.get_bars(inst, window[0] - 68 * 60 * MINUTE, window[1])
        outcome = classify(trade, bars, hours)
        end = max(minute(calculate(trade).exit_time) + 60 * MINUTE,
                  outcome["touch"] or outcome.get("ambiguousAt") or window[1] - MINUTE)
        return dict(bars=[row for t, row in bars.items() if t <= end], outcome=outcome, revision=trade.updated_at)

    def sync(self, hours, body):
        """Only fetch windows justified by actual orders. Never accept arbitrary ranges."""
        settings, contracts, trades = self.research.source()
        now = minute(datetime.now(timezone.utc))
        targets = {}

        def require(inst, start, end):
            for d, left, right in day_ranges(start, min(now, end)):
                a, b = targets.get((inst, d), (left, right))
                targets[inst, d] = min(a, left), max(b, right)

        if body.get("inst"):
            inst = self.research.contract(body["inst"], contracts)
            selected = [t for t in trades if instrument(t.inputs.symbol, contracts) == inst]
            period = period_for(body, study_periods(selected, zone(settings.time_zone), now))
            if period and period["count"] >= 12:
                require(inst, period["start"] - WARMUP, period["end"])
        else:
            with self.lock:
                by_id = {t.id: t for t in trades}
                for row in self.scan(trades, contracts, hours):
                    if row["needsSync"]:
                        start, end = order_window(by_id[row["id"]], hours)
                        if row["missingAt"] is None:
                            end = row["start"] // MINUTE * MINUTE
                        elif row["first"] and row["exit"] is not None:
                            end = row["exit"] + MINUTE
                        require(row["inst"], start, end)
        if not self.journal.sync_lock.acquire(False):
            raise ValueError("行情正在同步中，请稍后重试。")
        errors, changed = [], False
        try:
            for i, ((inst, day), window) in enumerate(sorted(targets.items()), 1):
                if self.journal.closing.is_set():
                    break
                self.journal.progress = f"{i} / {len(targets)} · {inst}"
                try:
                    before = self.versions(inst, [day])
                    candles(self.journal.cache, [day], True, self.journal.closing, inst, window)
                    changed |= before != self.versions(inst, [day])
                except (OSError, ValueError, HTTPException) as exc:
                    errors.append(f"{inst} · {exc}")
                    if len(errors) >= 3:
                        break
            return dict(days=len(targets), changed=changed, errors=errors)
        finally:
            self.journal.progress = ""
            self.journal.sync_lock.release()

    def fit_or_verify(self, body, inst, trades, settings, hours):
        tz = zone(settings.time_zone)
        now = minute(datetime.now(timezone.utc))
        period = period_for(body, study_periods(trades, tz, now))
        if not period:
            if body["op"] == "verify":
                raise ValueError("样本已变更，请重新提炼规则。")
            return dict(inst=inst, candidates=[], reason="暂无完整交易日。", n=0)
        start, end = period["start"], period["end"]
        trades = [t for t in trades if (at := calculate(t).entry_time) and start <= minute(at) < end]
        # Do not even supply the fitting code with a candle from the reserved interval.
        left, right = start - WARMUP, entry_fit.cutoff(start, end)
        versions = self.versions(inst, range(left // DAY, (right - 1) // DAY + 1))
        training = [t for t in trades if minute(calculate(t).entry_time) < right]
        signature = (inst, tuple(training), settings.rates, settings.time_zone, period, hours, versions)
        if not self.last_fit or self.last_fit[0] != signature:
            bars = self.research.get_bars(inst, left, right)
            paths = {t.id: classify(t, bars, hours) for t in training}
            model = entry_fit.fit(training, paths, bars, tz, start=start, end=end, rates=settings.rates)
            model.update(inst=inst, zone=settings.time_zone, hours=hours, model=MODEL)
            for candidate in model["candidates"]:
                candidate["evidenceKey"] = digest(evidence_for(training, paths, set(candidate["ids"])))
            model["token"] = digest(model)
            self.last_fit = signature, model, paths
        _, model, paths = self.last_fit
        if body["op"] == "fit":
            return model
        if model["token"] != body.get("token"):
            raise ValueError("样本、费率或行情已变更，请重新提炼规则。")
        index = integer(body.get("index"), 0, len(model["candidates"]) - 1)
        candidate = model["candidates"][index]
        # The client selects an index only. It cannot inject fitted conditions, dates or rates.
        return self.verify(model, candidate, paths, trades)

    def verify(self, model, candidate, paths, trades):
        inst, start, end = model["inst"], model["cut"], model["end"]
        bars = self.research.get_bars(inst, start - WARMUP, end)
        frozen = dict(model=model["model"], inst=inst, zone=model["zone"], hours=model["hours"],
                      candidate=candidate, trainStart=model["start"], trainN=model["n"])
        fingerprint = digest([frozen, list(bars.values())])
        previous = [r for r in self.db.index(REPORT) if r["inst"] == inst]
        for prior in previous:
            if prior["fingerprint"] == fingerprint:
                return dict(visible_report(self.db.read(prior["id"], REPORT)), reused=True)
        if not any(t >= start for t in bars):
            raise ValueError("检验区间没有已收盘的分钟线，请先补齐行情。")
        result = entry_fit.verify(candidate, bars)
        evidence = evidence_for(trades, paths, set(candidate["ids"]))
        familiar = sum(1 for t in trades if (at := calculate(t).entry_time) and start <= minute(at) < end)
        # Serialize overlap checks and commits with the existing strategy page.
        with self.research.lock:
            overlapping = [r for r in [*previous, *self.db.index("report")]
                           if r["inst"] == inst and r["end"] > start and end > r["start"]]
            report = dict(**frozen, **result, title=" · ".join(candidate["conditions"]),
                          repeated=len(overlapping), familiar=familiar, fingerprint=fingerprint,
                          evidence=evidence, trace=list(bars.values()))
            if self.journal.closing.is_set():
                raise ValueError("工作台正在退出，未保存报告。")
            return visible_report(self.db.put(REPORT, report))
