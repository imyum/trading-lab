"""Research commands for the desktop loopback API. No order or wallet mutations."""
from collections import Counter
from dataclasses import asdict
from datetime import datetime, timezone
from math import isfinite
from threading import Lock

from . import learning as learn
from . import strategies
from .contracts import instrument, read_contracts
from .market import DAY, MINUTE, candles, minute
from .orders import parse_time, zone
from .research_store import ResearchStore


def text(value, maximum=2000):
    if not isinstance(value, str) or len(value) > maximum:
        raise ValueError(f"请输入不超过 {maximum} 字的文本。")
    return value.strip()


def integer(value, lo, hi):
    if type(value) is not int or not lo <= value <= hi:
        raise ValueError(f"请输入 {lo} 到 {hi} 的整数。")
    return value


def day(value, tz):
    try:
        dt = datetime.strptime(text(value, 10), "%Y-%m-%d").replace(tzinfo=tz)
        if not 1970 <= dt.year < 2200 or dt.date().isoformat() != value:
            raise ValueError
        return minute(dt)
    except ValueError as exc:
        raise ValueError("请填写有效日期。") from exc


def decision(body, actions=learn.ACTIONS):
    if body.get("action") not in actions:
        raise ValueError("请选择本次决定。")
    return dict(action=body["action"], reason=text(body.get("reason", ""), 800),
                confidence=integer(body.get("confidence", 0), 0, 5))


def public(data):
    """Do not ship the answer key or precomputed shadow proposals in an active session."""
    if data["kind"] in ("report", "entry-report"):
        return {k: v for k, v in data.items() if k not in ("trace", "evidence")}
    if data["kind"] == "practice" and not data["closed"]:
        current = len(data["answers"])
        visible = {k: v for k, v in data.items() if k not in ("cards", "order")}
        return dict(**visible, size=len(data["cards"]), chart=data["cards"][current]["chart"])
    if data["kind"] == "shadow" and not data["closed"]:
        visible = {k: v for k, v in data.items() if k not in ("slots", "bars", "matched", "other", "baseline", "bank", "priorOrders")}
        return dict(**visible, bars=[r for r in data["bars"] if r[0] < data["cursor"]])
    return data


def match(data, orders):
    """A record belongs to one fixed 15-minute slot. Never infer intention from absence."""
    by_window = {}
    for row in orders:
        if data["time"] <= row.time < data["time"] + DAY:
            slot = data["time"] + (row.time - data["time"]) // learn.PERIOD * learn.PERIOD
            by_window.setdefault(slot, []).append(dict(**row.info(), historical=row.order.id in data.get("priorOrders", [])))
    matched = set()
    for slot in data["slots"]:
        seen = by_window.get(slot["time"], [])
        slot["actual"] = seen[0] if seen else None
        if seen and not slot.get("control"):
            matched.add(seen[0]["order"])
    for slot in data.get("baseline", []):
        seen = by_window.get(slot["time"], [])
        slot["actual"] = seen[0] if seen else None
    data["other"] = [item for rows in by_window.values() for item in rows if item["order"] not in matched]
    data["checked"] = int(datetime.now(timezone.utc).timestamp() * 1000)


class Research:
    def __init__(self, journal):
        self.journal = journal
        self.db = ResearchStore(journal.store.root)
        self.lock = Lock()

    def request(self, body):
        if not isinstance(body, dict):
            raise ValueError("研究请求无效。")
        op = body.get("op")
        if op == "index":
            return self.db.index()
        if op == "read":
            return public(self.db.read(body.get("id")))
        if op == "report-chart":
            report = self.db.read(body.get("id"), "report")
            index = integer(body["index"], 0, len(report["main"]["rows"]) - 1)
            row = report["main"]["rows"][index]
            bars = [b for b in report.get("trace", []) if row["time"] - 72 * 60 * MINUTE <= b[0] <= row["end"]]
            if not bars:
                raise ValueError("这份报告没有封存的分钟线。")
            return dict(bars=bars, zone=report["zone"], row=row, index=index)
        if op == "get-marks":
            return self.db.read("marks-" + text(body.get("order"), 200), "marks", optional=True) or dict(rev=0, lines=[])
        if op == "fetch":
            return self.fetch(body)
        if op == "coverage":
            settings, contracts, _ = self.source()
            inst = self.contract(body["inst"], contracts)
            tz = zone(text(body.get("zone", settings.time_zone), 16))
            start, end = day(body["from"], tz), day(body["to"], tz) + DAY
            if not 0 < end - start <= 31 * DAY:
                raise ValueError("请选择连续 1 到 31 个交易日。")
            bars = self.get_bars(inst, start - 240 * MINUTE, end)
            return strategies.coverage(bars, start, end)
        with self.lock:
            if self.journal.closing.is_set():
                raise ValueError("工作台正在退出。")
            if op in ("answer", "reflection", "observe", "finish", "feedback", "reconcile", "verdict"):
                return self.advance(body)
            if op == "remove":
                return self.db.remove(text(body["id"], 200), integer(body["rev"], 1, 10**9))
            settings, contracts, trades = self.source()
            if op == "marks":
                return self.marks(body, trades)
            if op == "record":
                return self.record(body, settings, contracts, trades)
            if op == "verify":
                return self.verify(body, contracts, trades)
            if op not in ("profile", "neighbors", "pair", "practice", "shadow", "draft", "save-rule"):
                raise ValueError("未知研究操作。")
            inst = self.contract(body["inst"], contracts)
            tz = zone(settings.time_zone)
            cutoff = None
            if op in ("draft", "save-rule"):
                cutoff = day(body["until"], tz) + DAY
            elif op == "shadow":
                cutoff = day(body["day"], tz)
            samples = learn.ordered(trades, contracts, inst, cutoff)
            bars = self.history(inst, samples, 73 * 60 if op in ("practice", "pair") else 240)
            data = learn.enrich(samples, bars)
            if op == "profile":
                count = body.get("count")
                if count is not None:
                    count = integer(count, 1, 1_000_000)
                decisions = [d for d in self.db.index("decision") if d["inst"] == inst]
                return dict(**learn.profile(samples, data, tz, count),
                            decisions=Counter(d["action"] for d in decisions))
            if op == "neighbors":
                return learn.similar(data, body["order"])
            if op == "pair":
                return learn.compare_pair(data, bars, body["first"], body["second"])
            if op == "practice":
                single = text(body.get("order", ""), 200)
                recent = []
                last = next((p for p in self.db.index("practice") if p["inst"] == inst and p["closed"]), None)
                if last:
                    recent = [c["time"] for c in self.db.read(last["id"])["cards"]]
                occupied = []
                for tr in trades:
                    if instrument(tr.inputs.symbol, contracts) == inst:
                        try:
                            at = parse_time(tr.inputs.entry_time)
                            if at:
                                occupied.append(minute(at))
                        except ValueError:
                            pass
                deck = learn.deck(data, bars, single=single, recent=recent, occupied=occupied)
                title = "重新判断" if single else ("八次选择" if len(deck) == 8 else f"短练 · {len(deck)} 次选择")
                exercise = dict(inst=inst, zone=settings.time_zone, title=title, order=single, cards=deck,
                                answers=[], closed=False, reflection="")
                return public(self.db.put("practice", exercise))
            if op == "shadow":
                budget = integer(body.get("budget", 6), 2, 12)
                # Used only at unsealing to distinguish old exercises from new records.
                prior = [s.order.id for s in learn.ordered(trades, contracts, inst, cutoff + DAY) if s.time >= cutoff]
                return self.shadow(inst, data, cutoff, body["day"], settings, budget, prior)
            return self.rule(body, inst, cutoff, data, settings)

    def source(self):
        with self.journal.lock:
            store = self.journal.store
            return store.read_settings(), read_contracts(store.root), store.list_trades()

    @staticmethod
    def contract(inst, contracts):
        if not isinstance(inst, str) or not inst or instrument(inst, contracts) != inst:
            raise ValueError("请在合约管理选择已支持的 USDT 永续合约。")
        return inst

    def get_bars(self, inst, start, end):
        days = range(start // DAY, (end - 1) // DAY + 1)
        return {row[0]: row for row in candles(self.journal.cache, days, inst=inst, window=(start, end))}

    def history(self, inst, samples, before):
        days = sorted({d for s in samples for d in range((s.time - before * MINUTE) // DAY, (s.time - 1) // DAY + 1)})
        return {row[0]: row for row in candles(self.journal.cache, days, inst=inst)}

    def fetch(self, body):
        settings, contracts, _ = self.source()
        inst = self.contract(body["inst"], contracts)
        tz = zone(body.get("zone", settings.time_zone))
        start, end = day(body["from"], tz), day(body["to"], tz) + DAY
        if not 0 < end - start <= 31 * DAY or start >= minute(datetime.now(timezone.utc)):
            raise ValueError("请选择过去连续 1 至 31 天的行情。")
        if not self.journal.sync_lock.acquire(False):
            raise ValueError("行情正在同步中，请稍后再试。")
        try:
            days = range((start - 240 * MINUTE) // DAY, (end - 1) // DAY + 1)
            rows = candles(self.journal.cache, days, True, self.journal.closing, inst, (start - 240 * MINUTE, end))
            return dict(n=sum(start <= row[0] < end for row in rows))
        finally:
            self.journal.sync_lock.release()

    def marks(self, body, trades):
        order = text(body["order"], 200)
        trade = next((tr for tr in trades if tr.id == order), None)
        if not trade:
            raise ValueError("订单不存在。")
        lines = body["lines"]
        if not isinstance(lines, list) or len(lines) > 80:
            raise ValueError("每笔订单最多保留 80 条标记。")
        checked = []
        for line in lines:
            if not isinstance(line, dict) or line.get("type") not in ("line", "level", "ruler"):
                raise ValueError("线段格式不正确。")
            points = {}
            for key in ("a", "b"):
                point = line[key]
                if not isinstance(point, list) or len(point) != 2 or not all(
                        type(v) in (int, float) and isfinite(v) and abs(v) < 1e35 for v in point):
                    raise ValueError("请检查画线坐标。")
                points[key] = point
            at = integer(line.get("at", 0), 0, 7_258_118_400_000)
            checked.append(dict(type=line["type"], at=at, **points))
        return self.db.put("marks", dict(lines=checked, order=order, symbol=trade.inputs.symbol,
                                        entry=trade.inputs.entry_time), "marks-" + order, integer(body["rev"], 0, 10**9))

    def record(self, body, settings, contracts, trades):
        inst = self.contract(body["inst"], contracts)
        at = integer(body["time"], 0, 7_258_118_400_000) // MINUTE * MINUTE
        order = text(body.get("order", ""), 200)
        if order and not any(t.id == order and instrument(t.inputs.symbol, contracts) == inst for t in trades):
            raise ValueError("关联订单不存在或标的不匹配。")
        stage = body.get("stage", "观察")
        source = body.get("source", "回忆补录")
        if stage not in ("观察", "挂单", "确认成交", "移动止损", "撤单", "主动离场") or source not in ("当时记录", "回忆补录", "揭晓后复盘"):
            raise ValueError("请选择有效的记录时点。")
        saved = dict(inst=inst, time=at, order=order, zone=settings.time_zone, **decision(body),
                     stage=stage, source=source,
                     condition=text(body.get("condition", ""), 800), invalid=text(body.get("invalid", ""), 800),
                     method=text(body.get("method", ""), 120))
        if body.get("id"):
            self.db.read(body["id"], "decision")
            return self.db.put("decision", saved, body["id"], integer(body["rev"], 1, 10**9))
        return self.db.put("decision", saved)

    def shadow(self, inst, bank, start, label, settings, budget, prior):
        end = start + DAY
        if end > minute(datetime.now(timezone.utc)):
            raise ValueError("请等该交易日结束，或换一个历史日期。")
        bars = self.get_bars(inst, start - 73 * 60 * MINUTE, end)
        if any(t not in bars for t in range(start - 240 * MINUTE, end, MINUTE)):
            raise ValueError("缺少当天或此前 240 分钟的连续 K 线，请先补齐当日行情。")
        labels = {}
        sessions = self.db.index("shadow")
        for item in sessions:
            if item["closed"] and item["inst"] == inst and item["time"] + DAY <= start:
                for slot in self.db.read(item["id"])["slots"]:
                    # An actual order resolves a preceding wait in the same opportunity.
                    answer = slot.get("actual") or slot.get("answer")
                    if answer:
                        labels.setdefault(slot["time"], dict(time=slot["time"], action=answer["action"], x=slot["x"]))
        observations = []
        for item in self.db.index("decision"):
            if (item["inst"] == inst and item["time"] < start and item["action"] in learn.BLIND
                    and item.get("stage","观察") in ("观察","挂单") and item.get("source") == "当时记录"):
                observations.append(item)
        available = {d for o in observations for d in range((o["time"] - 240 * MINUTE) // DAY, (o["time"] - 1) // DAY + 1)}
        observed = {r[0]: r for r in candles(self.journal.cache, sorted(available), inst=inst)}
        order_slots = {(s.time - start) // learn.PERIOD for s in bank}
        seen = {(at - start) // learn.PERIOD for at in labels}
        for item in observations:
            at = item["time"]
            slot = (at - start) // learn.PERIOD
            if slot in seen or slot in order_slots:
                continue
            x = learn.features(observed, at)
            if x:
                seen.add(slot)
                labels[at] = dict(time=at, action=item["action"], x=x)
        known = [f for f in labels.values() if f["action"] in learn.BLIND]
        slots = learn.forecast(bank, bars, start, known, budget)
        for h in (3, 11, 19):
            at = start + h * 60 * MINUTE
            if all(s["time"] != at for s in slots):
                slots.append(dict(time=at, control=True, x=learn.features(bars, at)))
        slots.sort(key=lambda s: s["time"])
        shadow = dict(inst=inst, time=start, day=label, zone=settings.time_zone, cursor=start,
                      budget=budget, baseline=learn.clock_baseline(bars, start, budget), priorOrders=prior,
                      started=int(datetime.now(timezone.utc).timestamp() * 1000), model="KNN-17 · v1",
                      bank=[dict(id=s.order.id, time=s.time, side=s.side, x=s.x) for s in bank],
                      repeats=sum(it["inst"] == inst and it["time"] == start for it in sessions),
                      jumps=0, moves=0, title="静默跟练", n=len(bank), labels=len(known), observations=[], closed=False,
                      slots=slots, bars=list(bars.values()), reflection="")
        return public(self.db.put("shadow", shadow))

    def rule(self, body, inst, cutoff, data, settings):
        suggested = strategies.draft(data)
        if body["op"] == "draft":
            return dict(**suggested, defaults=strategies.DEFAULTS, rates=asdict(settings.rates), cutoff=cutoff)
        title = text(body.get("title", ""), 80)
        if not title:
            raise ValueError("请为规则命名。")
        parent = text(body.get("parent", ""), 200)
        version = 1
        family = ""
        if parent:
            origin = self.db.read(parent, "rule")
            if origin["inst"] != inst or origin["cutoff"] > cutoff:
                raise ValueError("派生规则需使用相同标的，且不得把参考区间往前缩短。")
            family = origin.get("family") or parent
            version = 1 + max(r["version"] for r in self.db.index("rule")
                              if r["id"] == family or r.get("family") == family)
        source = text(body.get("source", ""), 200)
        if source and not (parent and origin.get("source") == source):
            case = self.db.read(source)
            if case["kind"] not in ("practice", "shadow") or case["inst"] != inst or not case["closed"]:
                raise ValueError("请选择已结束的同标的训练作为来源。")
            last = max(c["time"] for c in case["cards"]) if case["kind"] == "practice" else case["time"] + DAY - 1
            if last >= cutoff:
                raise ValueError("参考截止日必须覆盖提出假设的训练日期。")
        rule = dict(inst=inst, zone=settings.time_zone, title=title, parent=parent, family=family, version=version, source=source,
                    thesis=text(body.get("thesis", "")), params=strategies.params(body["params"]),
                    until=body["until"], cutoff=cutoff, rates=asdict(settings.rates), suggested=suggested)
        return self.db.put("rule", rule)

    def verify(self, body, contracts, trades):
        rule = self.db.read(body["rule"], "rule")
        tz = zone(rule["zone"])
        start, end = day(body["from"], tz), day(body["to"], tz) + DAY
        if start < rule["cutoff"] or not 0 < end - start <= 31 * DAY or end > minute(datetime.now(timezone.utc)):
            raise ValueError("请选择参考截止日之后 1 至 31 个已结束的交易日。")
        bars = self.get_bars(rule["inst"], start - 240 * MINUTE, end)
        previous = self.db.read(rule["parent"], "rule")["params"] if rule["parent"] else None
        report = strategies.verify(bars, start, end, rule, previous)
        repeats = [r["id"] for r in self.db.index("report")+self.db.index("entry-report") if r["inst"] == rule["inst"]
                   and r["end"] > start and end > r["start"]]
        prior = sum(start <= s.time < end for s in learn.ordered(trades,contracts,rule["inst"],end))
        practiced = sum(s["inst"] == rule["inst"] and start <= s["time"] < end for s in self.db.index("shadow"))
        report.update(inst=rule["inst"], zone=rule["zone"], rule=rule["id"], title=rule["title"], trace=list(bars.values()),
                      repeated=len(repeats), familiar=prior, practiced=practiced, verdict="", comment="", against=rule["parent"])
        return public(self.db.put("report", report))

    def advance(self, body):
        op = body["op"]
        data = self.db.read(body["id"])
        kind = data["kind"]
        if integer(body["rev"], 1, 10**9) != data["rev"]:
            raise ValueError("本轮已变更，请从列表重新打开。")
        if op == "answer" and kind == "practice" and not data["closed"]:
            data["answers"].append(decision(body, learn.BLIND))
            data["closed"] = len(data["answers"]) == len(data["cards"])
        elif op == "reflection" and kind in ("practice", "shadow") and data["closed"]:
            data["reflection"] = text(body["reflection"])
        elif op == "observe" and kind == "shadow" and not data["closed"]:
            previous = data["cursor"]
            data["cursor"] = integer(body["cursor"], data["cursor"], data["time"] + DAY)
            data["moves"] = data.get("moves", 0) + int(data["cursor"] > previous)
            data["jumps"] = data.get("jumps", 0) + int(data["cursor"] > previous + MINUTE)
            if data["cursor"] % MINUTE:
                raise ValueError("请选择整分钟。")
            if body.get("action"):
                if data["cursor"] >= data["time"] + DAY:
                    raise ValueError("已经到达次日，请结束对照。")
                if data["observations"] and data["observations"][-1]["time"] == data["cursor"]:
                    raise ValueError("本分钟已记录，向前推进后再做下一次选择。")
                data["observations"].append(dict(time=data["cursor"], source="当时记录", **decision(body)))
        elif op in ("finish", "reconcile") and kind == "shadow" and data["closed"] == (op == "reconcile"):
            _, contracts, trades = self.source()
            if not data["closed"]:
                for slot in data["slots"]:
                    obs = next((o for o in reversed(data["observations"])
                                if slot["time"] <= o["time"] < slot["time"] + learn.PERIOD), None)
                    if obs:
                        slot["answer"] = obs
            match(data, learn.ordered(trades, contracts, data["inst"]))
            data["closed"] = True
        elif op == "feedback" and kind == "shadow" and data["closed"]:
            i = integer(body["index"], 0, len(data["slots"]) - 1)
            data["slots"][i]["answer"] = dict(**decision(body), source="揭晓后复盘")
        elif op == "verdict" and kind == "report":
            if body["verdict"] not in ("继续观察", "保留", "否决", "证据不足"):
                raise ValueError("请选择本轮结论。")
            data.update(verdict=body["verdict"], comment=text(body.get("comment", "")))
        else:
            raise ValueError("当前阶段不支持这个操作。")
        return public(self.db.put(kind, data, data["id"], data["rev"]))
