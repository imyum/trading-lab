"""A single ephemeral loopback server per desktop window."""
import base64
from contextlib import contextmanager
from dataclasses import asdict, replace
from datetime import datetime
from decimal import Decimal
from functools import lru_cache
from http.client import HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
from pathlib import Path
import re
from secrets import token_urlsafe
from threading import Event, Lock, Thread

from PIL import Image

from .calculations import calculate
from .diary import Diary
from .entry_study import EntryStudy
from .contracts import (base_code, change_contracts, fetch_watchlist, instrument,
                        merge_watchlist, read_contracts, registry, watchlist_id, watchlist_url)
from .market import DAY, candles, required_days
from .orders import Inputs, Rates, Settings, zone, parse_time
from .research import Research
from .splash_market import SplashMarket, normalize_market
from .storage import Storage, atomic_write, file_version
from .wallet import Wallet, previous_closes

ROOT = Path(__file__).resolve().parents[1]
STATIC = {
    **dict.fromkeys((
        "analytics.js", "app.js", "charts.js", "dates.js", "diary.js", "optimizer.js",
        "pickers.js", "portrait.js", "practice.js", "quill.js", "quotes.js", "research.js",
        "splash.js", "strategies.js", "trade-image.js", "vue.runtime.global.prod.js", "wallet.js",
        "desktop.js", "launcher.js", "launcher-drag.js", "overview.js", "layout.js", "symbols.js", "previews.js",
        "controls.js", "workspace.js", "dialogs.js", "preferences.js", "splash-chart.js", "homepage.js",
        "entry.js", "entry-report.js", "ladder.js",
    ), "text/javascript; charset=utf-8"),
    **dict.fromkeys((
        "studio.css", "diary.css", "research.css", "quill.snow.css", "desktop.css",
        "workspace.css", "dialogs.css", "layout.css", "preferences.css", "homepage.css",
        "entry.css", "ladder.css",
    ), "text/css; charset=utf-8"),
    "brand.svg": "image/svg+xml; charset=utf-8",
    "trading-lab.ico": "image/x-icon",
}


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, default=str).encode()


def read_preferences(root):
    path = root / "studio-preferences.json"
    return json.loads(path.read_text("utf8")) if path.exists() else {}


def startup_preferences(root):
    try:
        prefs = read_preferences(root)
        return prefs if isinstance(prefs, dict) else {}
    except (OSError, ValueError):
        return {}  # Let the normal snapshot request report a read error.


def light_theme(root):
    return startup_preferences(root).get("light") is True


COLORS = {"riseColor": "--rise", "fallColor": "--fall"}


def valid_color(value):
    return isinstance(value, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", value)


def initial_html(prefs):
    # The first frame precedes the journal snapshot. Only literal hex colors enter the HTML.
    attrs = 'class="light" ' if prefs.get("light") is True else ""
    style = ";".join(f"{prop}:{prefs[key]}" for key, prop in COLORS.items() if valid_color(prefs.get(key)))
    if style:
        attrs += f'style="{style}" '
    html = (ROOT / "studio" / "index.html").read_bytes()
    return html.replace(b"<html ", b"<html " + attrs.encode(), 1)


def appearance_changes(body):
    if not isinstance(body, dict):
        raise ValueError("外观设置无效")
    changes = {}
    for key in COLORS:
        if key in body:
            if not valid_color(body[key]):
                raise ValueError("请选择有效的涨跌颜色")
            changes[key] = body[key].lower()
    if "splashMarket" in body:
        changes["splashMarket"] = normalize_market(body["splashMarket"])
    return changes


def gap_text(value: Decimal | None) -> str | None:
    if value is None:
        return None
    text = format(value, "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def serialize(trade, tz, result=None):
    result = calculate(trade) if result is None else result
    raw = asdict(trade)
    raw["priceGap"] = [gap_text(result.price_reward), gap_text(result.price_risk)]
    for key in ("entry_time", "exit_time"):
        t = getattr(result, key)
        raw[key] = t.astimezone(tz).replace(tzinfo=None).isoformat() if t else ""
        raw[key + "_ms"] = t.timestamp() * 1000 if t else None
    raw["calc"] = {key: float(v) if isinstance(v, Decimal) else v for key, v in asdict(result).items()
                   if key not in ("entry_time", "exit_time", "duration")}
    return raw


def _thumbnail(source, _version):
    with Image.open(source) as img:
        img.thumbnail((520, 320))
        buf = BytesIO()
        img.convert("RGB").save(buf, "JPEG", quality=85)
        return buf.getvalue()


class Journal:
    def __init__(self, data, cache=None):
        self.store = Storage(data)
        # Per journal, keep only compressed previews. Check ownership before every hit.
        self.thumbnail = lru_cache(maxsize=64)(_thumbnail)
        self.cache = cache or data.parent / ".market-cache"
        self.splash = SplashMarket(self.cache)
        self.diary = Diary(data / "diary")
        self.columns = data / "order-columns.json"
        self.lock = Lock()
        self.sync_lock = Lock()
        self.watchlist_lock = Lock()
        self.closing = Event()
        self.research = Research(self)
        self.entry_study = EntryStudy(self)
        self.progress = ""

    def read_columns(self):
        try:
            keys = json.loads(self.columns.read_text("utf-8"))
            return keys if isinstance(keys, list) else []
        except (ValueError, OSError):
            return []

    def preferences(self):
        return read_preferences(self.store.root)

    def snapshot(self):
        with self.lock:
            settings = self.store.read_settings()
            trades = self.store.list_trades()
            tz = zone(settings.time_zone)
            wallet = Wallet(self.store.root, trades)
            account = wallet.snapshot()
            account["previousCloses"] = previous_closes(account["entries"], tz)
            contracts, _, list_id = registry(self.store.root)
            return dict(contracts=contracts, watchlistUrl=watchlist_url(list_id) if list_id else "", wallet=account, preferences=self.preferences(), settings=asdict(settings), version=(ROOT / "VERSION").read_text().strip(),
                        orders=[dict(serialize(t, tz, wallet.results[t.id]),
                                     instrument=instrument(t.inputs.symbol, contracts)) for t in trades],
                        days=required_days(trades, tz, contracts), progress=self.progress, columns=self.read_columns())

    def market(self, sync=False, requested=None, *, partial=False):
        with self.lock:
            tz = zone(self.store.read_settings().time_zone)
            days = required_days(self.store.list_trades(), tz, read_contracts(self.store.root))
        # Only order days are eligible. Existing clients still get the full series.
        targets = set(days)
        if requested is not None:
            if not isinstance(requested, list) or not all(
                    isinstance(pair, list) and len(pair) == 2 and isinstance(pair[0], str)
                    and type(pair[1]) is int for pair in requested):
                raise ValueError("行情日期无效")
            targets.intersection_update(map(tuple, requested))
        if partial:
            days = sorted(targets)
        if sync and not self.sync_lock.acquire(False):
            raise ValueError("行情正在同步中")
        series, errors = {}, []
        try:
            completed = 0
            for inst, start in days:
                if self.closing.is_set():
                    break
                label = f"{inst} {datetime.fromtimestamp(start / 1000, tz):%Y-%m-%d}"
                download = sync and (inst, start) in targets
                if download:
                    completed += 1
                    self.progress = f"{completed} / {len(targets)} · {label}"
                end = start + DAY
                files = range(start // DAY, (end - 1) // DAY + 1)
                try:
                    rows = candles(self.cache, files, download, self.closing, inst, (start, end))
                except (OSError, ValueError, HTTPException) as exc:
                    if not sync:
                        raise
                    errors.append(f"{label} · {exc}")
                    rows = candles(self.cache, files, inst=inst, window=(start, end))
                series.setdefault(inst, []).extend(rows)
            result = dict(series=series, errors=errors)
            if partial:
                # Include empty days so callers can also remove stale candles.
                result["days"] = days
            return result
        finally:
            if sync:
                self.progress = ""
                self.sync_lock.release()

    def update(self, action, body):
        if action == "entry-study":
            return self.entry_study.request(body)
        if action == "study":
            return self.research.request(body)
        if action == "sync-watchlist":
            if not self.watchlist_lock.acquire(False):
                raise ValueError("TradingView 自选表正在同步")
            try:
                list_id = watchlist_id(body["url"]) if "url" in body else registry(self.store.root)[2]
                if list_id is None:
                    raise ValueError("请先设置 TradingView 自选表分享链接")
                incoming, skipped = fetch_watchlist(list_id)
                # Orders may have been created while the public page was loading.
                with self.lock:
                    return merge_watchlist(self.store.root, self.store.list_trades(), incoming, skipped,
                                           list_id, self.store.read_settings().default_symbol)
            finally:
                self.watchlist_lock.release()
        if action == "sync":
            return self.market(True, body.get("days"), partial=body.get("partial") is True)
        with self.lock:
            if action in ("diary-save", "diary-trash", "diary-photo"):
                return self.diary.update(action, body)
            if action == "contracts":
                return change_contracts(self.store.root, body, self.store.list_trades(), self.store.read_settings().default_symbol)
            if action == "preferences":
                prefs = self.preferences()
                prefs.update(appearance_changes(body))
                if "light" in body:
                    prefs["light"] = body["light"] is True
                if "chartMode" in body:
                    if type(body["chartMode"]) is not int or body["chartMode"] not in (0, 1, 5, 15, 60):
                        raise ValueError("图表周期无效")
                    prefs["chartMode"] = body["chartMode"]
                if "chartMA" in body:
                    prefs["chartMA"] = body["chartMA"] is True
                if "hidePlan" in body:
                    prefs["hidePlan"] = body["hidePlan"] is True
                if "size" in body:
                    if body["size"] not in (20, 50, 100):
                        raise ValueError("无效分页大小")
                    prefs["size"] = body["size"]
                if "columnOrder" in body:
                    order = body["columnOrder"]
                    if (not isinstance(order, list) or len(order) > 100 or
                            not all(isinstance(k, str) and k.isidentifier() and len(k) <= 64 for k in order) or
                            len(set(order)) != len(order)):
                        raise ValueError("订单列顺序无效")
                    prefs["columnOrder"] = order
                atomic_write(self.store.root / "studio-preferences.json", encode(prefs))
                return prefs
            if action in ("wallet", "wallet-preview"):
                wallet = Wallet(self.store.root, self.store.list_trades())
                return wallet.change(body, action == "wallet")
            if action == "columns":
                keys = body["columns"]
                if not isinstance(keys, list) or len(keys) > 100 or not all(
                        isinstance(k, str) and k.isidentifier() and len(k) <= 64 for k in keys):
                    raise ValueError("订单显示列无效")
                atomic_write(self.columns, encode(keys))
                return {}
            if action == "settings":
                appearance = appearance_changes(body.get("appearance", {}))
                if appearance:
                    prefs = self.preferences() | appearance
                rates = Rates(**{k: Decimal(str(v)) for k, v in body["rates"].items()})
                previous = self.store.read_settings()
                symbol = body["default_symbol"]
                after = previous.default_after
                if symbol != previous.default_symbol:
                    if base_code(symbol) not in read_contracts(self.store.root):
                        raise ValueError("请选择合约管理中的默认标的")
                    trades = self.store.list_trades()
                    after = trades[-1].id if trades else ""
                self.store.save_settings(Settings(rates, symbol, body["time_zone"], body["currency"], default_after=after))
                if appearance:
                    try:
                        atomic_write(self.store.root / "studio-preferences.json", encode(prefs))
                    except OSError:
                        self.store.save_settings(previous)
                        raise
                return {}
            original = None
            trades = self.store.list_trades()
            if body.get("id"):
                original = trades[Storage._find(trades, body["id"], body["revision"])]
            if action in ("save", "journal"):
                raw = body["inputs"]
                raw["tags"] = tuple(dict.fromkeys(v.strip() for v in raw["tags"] if v.strip()))
                if not all(isinstance(raw.get(k), str) for k in ("note", "grade", "mistake")):
                    raise ValueError("复盘记录格式无效。")
            if action == "journal" and original:
                review = {k: raw[k] for k in ("tags", "note", "grade", "mistake")}
                saved = self.store.save_trade(replace(original.inputs, **review), original=original)
                return {"revision": saved.updated_at, "review": review}
            wallet = Wallet(self.store.root, trades)
            if action == "delete" and original:
                self.store.delete_trade(original)
                return {}
            if action != "save":
                raise ValueError("操作无效")
            snapshot = wallet.snapshot()
            if not original and body.get("walletRevision", snapshot["revision"]) != snapshot["revision"]:
                raise ValueError("钱包已更新，请重新核对本笔风险")
            raw["risk"] = original.inputs.risk if original else str(snapshot["risk"])
            tz = zone(self.store.read_settings().time_zone)
            for key in ("entry_time", "exit_time"):
                if not raw[key]:
                    continue
                stamp = datetime.fromisoformat(raw[key]).replace(tzinfo=tz)
                before = getattr(original.inputs, key) if original else ""
                raw[key] = before if before and parse_time(before) == stamp else stamp.isoformat()
            images = tuple(base64.b64decode(b, validate=True) for b in body["images"])
            saved = self.store.save_trade(Inputs(**raw), original=original,
                                          removed=tuple(body["removed"]), images=images,
                                          before_create=lambda uid: wallet.remember(uid, snapshot))
            return {"id": saved.id}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_data(self, data, mime, status=200):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; "
                         "img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(data)

    def handle_app(self):
        server = self.server
        journal = server.journal
        if self.headers.get("Host") != server.host or not self.path.startswith(server.prefix):
            self.send_error(404)
            return
        path = self.path[len(server.prefix):]
        try:
            if self.command == "POST":
                length = int(self.headers.get("Content-Length", 0))
                if (self.headers.get("X-Trading-Lab") != "studio" or length > 80 * 1024**2
                        or length < 1 or self.headers.get("Origin", server.origin) != server.origin):
                    raise ValueError("请求无效或附件总大小超过限制")
                output = journal.update(path, json.loads(self.rfile.read(length)))
            elif path == "":
                html = initial_html(startup_preferences(journal.store.root))
                return self.send_data(html, "text/html; charset=utf-8")
            elif path in STATIC:
                return self.send_data((ROOT / "studio" / path).read_bytes(), STATIC[path])
            elif path.startswith(("image/", "thumb/")):
                kind, uid, name = path.split("/")
                source = journal.store.linked_screenshot(uid, name)
                if kind == "image":
                    return self.send_data(source.read_bytes(), "image/png")
                return self.send_data(journal.thumbnail(source, file_version(source)), "image/jpeg")
            elif path.startswith("diary-image/"):
                return self.send_data(journal.diary.image_path(path).read_bytes(), "image/png")
            elif path == "diary" or path.startswith("diary/"):
                with journal.lock:
                    output = journal.diary.index() if path == "diary" else journal.diary.read(path[6:])
            elif path == "snapshot":
                output = journal.snapshot()
            elif path in ("splash-cache", "splash-market"):
                # Network I/O stays outside the journal lock and off the startup path.
                output = journal.splash.quote(startup_preferences(journal.store.root),
                                              cached_only=path == "splash-cache")
                try:
                    return self.send_data(encode(output), "application/json")
                except ConnectionError:
                    return  # Manual entry may have cancelled the request.
            elif path == "market":
                output = journal.market()
            elif path == "progress":
                output = journal.progress
            elif path == "sync":
                return self.send_data(encode({"error": "行情同步需要 POST 请求"}), "application/json", 405)
            else:
                return self.send_data(encode({"error": "本地接口不存在"}), "application/json", 404)
            self.send_data(encode(output), "application/json")
        except (ValueError, ArithmeticError, KeyError, TypeError, OSError, IndexError) as exc:
            self.send_data(encode({"error": str(exc)}), "application/json", 400)

    do_GET = do_POST = handle_app


@contextmanager
def local_server(data, cache=None):
    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        # Keep the native window responsive during a network read. Wait for disk writes on exit.
        server.daemon_threads = True
        server.host = f"127.0.0.1:{server.server_port}"
        server.origin = "http://" + server.host
        server.prefix = "/" + token_urlsafe(24) + "/"
        server.journal = Journal(data, cache)
        worker = Thread(target=server.serve_forever, args=(.1,), daemon=True)
        worker.start()
        try:
            yield server.origin + server.prefix
        finally:
            server.journal.closing.set()
            server.shutdown()
            with server.journal.entry_study.lock:
                pass
            with server.journal.research.lock:
                pass
            with server.journal.lock:
                pass
            worker.join()
