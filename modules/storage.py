"""Local CSV and JSON persistence. A CSV replacement commits the order change."""

from contextlib import suppress
import csv
from dataclasses import asdict, fields, replace
from datetime import datetime, timezone
from decimal import Decimal
from io import BytesIO, StringIO
import json
import os
from pathlib import Path, PurePosixPath
import tempfile
from threading import RLock
from typing import Callable
from uuid import UUID, uuid4

from PIL import Image, ImageOps

from .orders import Inputs, PENDING_ENTRY, RATE_LABELS, Rates, Settings, Trade, check_settings, number, parse_inputs, parse_time

INPUT_KEYS = tuple(field.name for field in fields(Inputs))
CSV_KEYS = ("id", *INPUT_KEYS, "created_at", "updated_at", *RATE_LABELS, "screenshots")
PRE_REVIEW_CSV_KEYS = tuple("notes" if k == "note" else k for k in CSV_KEYS if k not in ("grade", "mistake"))
PRE_TAG_CSV_KEYS = tuple(key for key in PRE_REVIEW_CSV_KEYS if key != "tags")
LEGACY_CSV_KEYS = tuple(key for key in PRE_TAG_CSV_KEYS if key != "entry_status")
OLD_HEADERS = (PRE_REVIEW_CSV_KEYS, PRE_TAG_CSV_KEYS, LEGACY_CSV_KEYS)
IMAGE_LIMIT = 10 * 1024 * 1024
IMAGE_FORMATS = {"PNG", "JPEG", "WEBP", "GIF", "BMP"}
_lock = RLock()


def file_version(path: Path) -> tuple[int, ...]:
    info = path.stat()
    return info.st_dev, info.st_ino, info.st_mtime_ns, info.st_ctime_ns, info.st_size


def atomic_write(path: Path, contents: bytes) -> None:
    # Replace from the same directory so a failed write leaves the old file intact.
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".write-", delete=False) as stream:
        temporary = Path(stream.name)
        try:
            stream.write(contents)
            stream.flush()
            os.fsync(stream.fileno())
            stream.close()
            os.replace(temporary, path)
        finally:
            stream.close()
            with suppress(OSError):
                temporary.unlink()


def screenshot_png(contents: bytes) -> bytes:
    if not contents or len(contents) > IMAGE_LIMIT:
        raise ValueError("每张截图最多 10 MB。")
    try:
        with Image.open(BytesIO(contents)) as image:
            if image.format not in IMAGE_FORMATS or image.width * image.height > 25_000_000:
                raise ValueError("仅支持 PNG、JPEG、WEBP、GIF、BMP，且最多 2500 万像素。")
            image = ImageOps.exif_transpose(image).convert("RGBA")
            output = BytesIO()
            image.save(output, format="PNG")
            return output.getvalue()
    except (OSError, Image.DecompressionBombError) as exc:
        raise ValueError("截图损坏或无法读取。") from exc


def _read_rates(values: dict) -> Rates:
    rates = {}
    for key, label in RATE_LABELS.items():
        rate = number(str(values[key]), label, min_exponent=-34)
        if rate is None or not Decimal(0) <= rate <= Decimal(1):
            raise ValueError(f"{label}的保存值无效。")
        rates[key] = rate
    return Rates(**rates)


def _list_of_strings(values: object) -> tuple[str, ...]:
    if not isinstance(values, list) or any(not isinstance(value, str) for value in values):
        raise ValueError("应为文本数组。")
    return tuple(values)


class Storage:
    def __init__(self, root: Path):
        self.root = root
        self.csv_path = root / "trades.csv"
        self.settings_path = root / "settings.json"
        self.backups = root / "backups"
        self.screenshots = root / "screenshots"
        self._trade_cache = None
        with _lock:
            self.backups.mkdir(parents=True, exist_ok=True)
            self.screenshots.mkdir(parents=True, exist_ok=True)
            if not self.csv_path.exists():
                self._write_trades([])
            else:
                with self.csv_path.open(encoding="utf-8-sig", newline="") as stream:
                    header = tuple(next(csv.reader(stream), ()))
                if header in OLD_HEADERS:
                    self._migrate_reviews()
            if not self.settings_path.exists():
                self._write_settings(Settings())

    def _migrate_reviews(self) -> None:
        # The new CSV header is the commit marker. Never replay old text after a user clears it.
        trades = self.list_trades()
        backup = self.backups / f"before-review-{uuid4().hex}"
        backup.mkdir()
        atomic_write(backup / "trades.csv", self.csv_path.read_bytes())
        reviews = self.root / "review-v2.json"
        if reviews.exists():
            atomic_write(backup / reviews.name, reviews.read_bytes())
        self._write_trades(trades)

    def read_settings(self) -> Settings:
        try:
            raw = json.loads(self.settings_path.read_text(encoding="utf-8"))
            settings = Settings(
                rates=_read_rates(raw["rates"]), default_symbol=raw["default_symbol"],
                time_zone=raw["time_zone"], currency=raw["currency"],
                used_symbols=_list_of_strings(raw.get("used_symbols", [])),
                default_after=raw.get("default_after", ""),
            )
            check_settings(settings)
            return settings
        except (OSError, KeyError, TypeError, ValueError, AttributeError) as exc:
            raise ValueError(f"无法读取 settings.json（{exc}）") from exc

    def _write_settings(self, settings: Settings) -> None:
        raw = asdict(settings)
        raw["rates"] = {key: str(value) for key, value in raw["rates"].items()}
        payload = json.dumps(raw, ensure_ascii=False, indent=2) + "\n"
        atomic_write(self.settings_path, payload.encode("utf-8"))

    def save_settings(self, settings: Settings) -> None:
        check_settings(settings)
        with _lock:
            self._write_settings(replace(settings, used_symbols=self.read_settings().used_symbols))

    def list_trades(self) -> list[Trade]:
        # Callers edit the list. The parsed trades and their fields are immutable.
        trades, _ = self._order_snapshot()
        return list(trades)

    def linked_screenshot(self, uid: str, name: str) -> Path:
        rel = uid + "/" + name
        _, linked = self._order_snapshot()
        if rel not in linked:
            raise ValueError("图片未关联")
        return self.screenshot_path(uid, rel)

    def _order_snapshot(self) -> tuple[tuple[Trade, ...], frozenset[str]]:
        with _lock:
            try:
                version = file_version(self.csv_path)
                if self._trade_cache and self._trade_cache[0] == version:
                    return self._trade_cache[1]
                self._trade_cache = None
                trades, current_format = self._read_trades()
                if version != file_version(self.csv_path):
                    raise ValueError("读取期间 trades.csv 已更新，请重试。")
            except OSError as exc:
                raise ValueError(f"无法读取 trades.csv（{exc}）") from exc
            snapshot = tuple(trades), frozenset(name for trade in trades for name in trade.screenshots)
            # Legacy rows also depend on review-v2.json until migration commits.
            if current_format:
                self._trade_cache = version, snapshot
            return snapshot

    def _read_trades(self) -> tuple[list[Trade], bool]:
        trades = []
        seen = set()
        line = 1
        try:
            with self.csv_path.open(encoding="utf-8-sig", newline="") as stream:
                reader = csv.DictReader(stream, strict=True)
                header = tuple(reader.fieldnames or ())
                if header != CSV_KEYS and header not in OLD_HEADERS:
                    raise ValueError("CSV 表头不匹配。")
                legacy = self.root / "review-v2.json"
                reviews = {}
                if header in OLD_HEADERS and legacy.exists():
                    reviews = json.loads(legacy.read_text("utf-8-sig"))
                    if not isinstance(reviews, dict):
                        raise ValueError("review-v2.json 格式无效。")
                for row in reader:
                    line = reader.line_num
                    if None in row or None in row.values():
                        raise ValueError("字段数量不匹配。")
                    trade_id = row["id"]
                    if str(UUID(trade_id)) != trade_id or trade_id in seen:
                        raise ValueError("订单 UUID 重复或无效。")
                    if not all(parse_time(row[key]) for key in ("created_at", "updated_at")):
                        raise ValueError("订单创建或更新时间为空。")
                    names = _list_of_strings(json.loads(row["screenshots"]))
                    for name in names:
                        self.screenshot_path(trade_id, name)
                    if row.get("entry_status") == "挂单未进场":
                        row["entry_status"] = PENDING_ENTRY
                    row["tags"] = _list_of_strings(json.loads(row.get("tags") or "[]"))
                    if "notes" in row:
                        item = reviews.get(trade_id, {})
                        if not isinstance(item, dict) or any(not isinstance(item.get(k, ""), str)
                                                            for k in ("note", "next", "grade", "mistake")):
                            raise ValueError("旧复盘记录格式无效。")
                        parts = (row.pop("notes"), item.get("note", ""), item.get("next", ""))
                        row["note"] = "\n\n".join(dict.fromkeys(p for p in parts if p.strip()))
                        row["grade"] = item.get("grade", "")
                        row["mistake"] = item.get("mistake", "")
                    trades.append(Trade(
                        trade_id, Inputs(**{key: row[key] for key in INPUT_KEYS if key in row}), _read_rates(row),
                        row["created_at"], row["updated_at"], names,
                    ))
                    seen.add(trade_id)
        except (OSError, ValueError, csv.Error) as exc:
            raise ValueError(f"无法读取 trades.csv，第 {line} 行（{exc}）") from exc
        return trades, header == CSV_KEYS

    def _write_trades(self, trades: list[Trade]) -> None:
        stream = StringIO(newline="")
        writer = csv.DictWriter(stream, CSV_KEYS)
        writer.writeheader()
        for trade in trades:
            writer.writerow({
                "id": trade.id, **asdict(trade.inputs), **asdict(trade.rates),
                "tags": json.dumps(trade.inputs.tags, ensure_ascii=False),
                "created_at": trade.created_at, "updated_at": trade.updated_at,
                "screenshots": json.dumps(trade.screenshots, ensure_ascii=False),
            })
        atomic_write(self.csv_path, stream.getvalue().encode("utf-8-sig"))
        self._trade_cache = None

    def _backup(self, now: datetime) -> None:
        name = f"trades-{now:%Y%m%dT%H%M%S%f}-{uuid4().hex}.csv"
        atomic_write(self.backups / name, self.csv_path.read_bytes())
        backups = sorted(self.backups.glob("trades-*.csv"), reverse=True)
        for old in backups[10:]:
            old.unlink()

    def screenshot_path(self, trade_id: str, name: str) -> Path:
        parts = PurePosixPath(name).parts
        if (
            len(parts) != 2 or parts[0] != trade_id or "\\" in name
            or len(parts[1]) != 36 or not parts[1].endswith(".png")
            or any(char not in "0123456789abcdef" for char in parts[1][:-4])
        ):
            raise ValueError("截图路径无效。")
        return self.screenshots.joinpath(*parts)

    @staticmethod
    def _find(trades: list[Trade], trade_id: str, revision: str) -> int:
        for index, trade in enumerate(trades):
            if trade.id == trade_id:
                if trade.updated_at != revision:
                    raise ValueError("订单已在另一页面更新，请返回详情后重试。")
                return index
        raise ValueError("订单已被删除。")

    def _remember_symbol(self, symbol: str, settings: Settings) -> None:
        if symbol and symbol not in settings.used_symbols:
            self._write_settings(replace(settings, used_symbols=(*settings.used_symbols, symbol)))

    def save_trade(
        self, data: Inputs, *, original: Trade | None = None, removed: tuple[str, ...] = (),
        images: tuple[bytes, ...] = (), before_create: Callable[[str], None] | None = None,
    ) -> Trade:
        _, errors = parse_inputs(data)
        if errors:
            raise ValueError(" ".join(errors))
        prepared = [screenshot_png(contents) for contents in images]
        with _lock:
            trades, settings = self.list_trades(), self.read_settings()
            now = datetime.now(timezone.utc)
            stamp = now.isoformat()
            if original:
                index = self._find(trades, original.id, original.updated_at)
                previous = trades[index]
                kept = tuple(name for name in previous.screenshots if name not in removed)
                trade = replace(previous, inputs=data, updated_at=stamp, screenshots=kept)
                if previous.inputs.symbol != data.symbol:
                    self._remember_symbol(previous.inputs.symbol, settings)
            else:
                index = len(trades)
                trade = Trade(str(uuid4()), data, settings.rates, stamp, stamp)

            self._backup(now)
            new_files = []
            try:
                for contents in prepared:
                    name = f"{trade.id}/{uuid4().hex}.png"
                    path = self.screenshot_path(trade.id, name)
                    path.parent.mkdir(exist_ok=True)
                    atomic_write(path, contents)
                    new_files.append(name)
                trade = replace(trade, screenshots=trade.screenshots + tuple(new_files))
                if original:
                    trades[index] = trade
                else:
                    trades.append(trade)
                    if before_create:
                        before_create(trade.id)
                self._write_trades(trades)
            except OSError:
                for name in new_files:
                    with suppress(OSError):
                        self.screenshot_path(trade.id, name).unlink()
                raise
            return trade

    def delete_trade(self, trade: Trade) -> None:
        with _lock:
            trades = self.list_trades()
            previous = trades.pop(self._find(trades, trade.id, trade.updated_at))
            self._remember_symbol(previous.inputs.symbol, self.read_settings())
            self._backup(datetime.now(timezone.utc))
            self._write_trades(trades)
