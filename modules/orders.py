"""Order inputs, settings and validation."""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
import re

DIRECTIONS = ("做多", "做空")
ENTRIES = ("回调挂单", "趋势追单")
EXITS = ("初始止盈", "初始止损", "其他出场")
PENDING_ENTRY = "挂单未成交"
OUTCOMES = ("盈利", "亏损", "保本", PENDING_ENTRY, "数据不完整", "数据无效")
RATE_LABELS = {
    "maker_fee": "Maker 手续费",
    "taker_fee": "Taker 手续费",
    "maker_slippage": "Maker 滑点",
    "taker_slippage": "Taker 滑点",
}
PRICE_LABELS = {
    "entry_price": "入场价格",
    "exit_price": "出场价格",
    "stop_loss": "初始止损",
    "take_profit": "初始止盈",
    "risk": "风险金额",
}


@dataclass(frozen=True)
class Rates:
    maker_fee: Decimal = Decimal("0.0002")
    taker_fee: Decimal = Decimal("0.0005")
    maker_slippage: Decimal = Decimal("0")
    taker_slippage: Decimal = Decimal("0.0002")


@dataclass(frozen=True)
class Settings:
    rates: Rates = Rates()
    default_symbol: str = "BTCUSDT.P"
    time_zone: str = "UTC+8"
    currency: str = "USDT"
    used_symbols: tuple[str, ...] = ()
    default_after: str = ""


@dataclass(frozen=True)
class Inputs:
    symbol: str = ""
    direction: str = ""
    entry_method: str = ""
    entry_time: str = ""
    exit_time: str = ""
    entry_price: str = ""
    exit_price: str = ""
    stop_loss: str = ""
    take_profit: str = ""
    risk: str = ""
    note: str = ""
    entry_status: str = ""
    tags: tuple[str, ...] = ()
    grade: str = ""
    mistake: str = ""

    @property
    def notes(self) -> str:
        """Read-only compatibility for existing analysis scripts. Never serialized."""
        return self.note


@dataclass(frozen=True)
class Trade:
    id: str
    inputs: Inputs
    rates: Rates
    created_at: str
    updated_at: str
    screenshots: tuple[str, ...] = ()


def number(value: str, label: str, *, min_exponent: int = -32) -> Decimal | None:
    value = value.strip()
    if not value:
        return None
    try:
        parsed = Decimal(value)
    except InvalidOperation as exc:
        raise ValueError(f"{label}必须是数字。") from exc
    if not parsed.is_finite():
        raise ValueError(f"{label}必须是有限数字。")
    if len(parsed.as_tuple().digits) > 32 or not min_exponent <= parsed.adjusted() <= 32:
        raise ValueError(f"{label}超出输入范围，最多支持 32 位有效数字。")
    return parsed


def parse_time(value: str) -> datetime | None:
    if not value.strip():
        return None
    timestamp = datetime.fromisoformat(value)
    if timestamp.utcoffset() is None:
        raise ValueError("缺少时区。")
    return timestamp


def zone(value: str) -> timezone:
    value = value.strip().upper()
    if value == "UTC":
        return timezone.utc
    match = re.fullmatch(r"UTC([+-])(\d{1,2})(?::([0-5]\d))?", value)
    if match:
        sign, hour, minute = match.groups()
        offset = int(hour) * 60 + int(minute or 0)
        if offset <= 14 * 60:
            return timezone(timedelta(minutes=offset if sign == "+" else -offset))
    raise ValueError("时区请填写 UTC 或 UTC 偏移，例如 UTC+8、UTC+05:30。")


def check_settings(settings: Settings) -> None:
    zone(settings.time_zone)
    if not settings.default_symbol.strip() or not settings.currency.strip():
        raise ValueError("默认交易标的和收益计价单位不能为空。")
    for field, label in RATE_LABELS.items():
        rate = number(str(getattr(settings.rates, field)), label, min_exponent=-34)
        if rate is None or not Decimal(0) <= rate <= Decimal(1):
            raise ValueError(f"{label}须在 0% 至 100% 之间。")


def parse_inputs(data: Inputs) -> tuple[dict, list[str]]:
    parsed = {}
    errors = []
    if data.entry_status not in ("", PENDING_ENTRY):
        errors.append("进场状态无效。")
    for key, label in PRICE_LABELS.items():
        try:
            value = number(getattr(data, key), label)
            if value is not None and value <= 0:
                raise ValueError(f"{label}必须大于零。")
            parsed[key] = value
        except ValueError as exc:
            errors.append(str(exc))
            parsed[key] = None
    for key, label in (("entry_time", "开仓时间"), ("exit_time", "平仓时间")):
        try:
            parsed[key] = parse_time(getattr(data, key))
        except ValueError:
            errors.append(f"{label}格式无效。")
            parsed[key] = None

    if data.direction and data.direction not in DIRECTIONS:
        errors.append("交易方向无效。")
    if data.entry_method and data.entry_method not in ENTRIES:
        errors.append("入场方式无效。")
    entry, stop, take = (parsed[key] for key in ("entry_price", "stop_loss", "take_profit"))
    if entry is not None and stop is not None:
        if stop == entry:
            errors.append("初始止损不能等于入场价格。")
        elif (data.direction == "做多" and stop > entry) or (data.direction == "做空" and stop < entry):
            errors.append("多单初始止损须低于入场价，空单初始止损须高于入场价。")
    if entry is not None and take is not None:
        if (data.direction == "做多" and take <= entry) or (data.direction == "做空" and take >= entry):
            errors.append("多单初始止盈须高于入场价，空单初始止盈须低于入场价。")
    start, end = parsed["entry_time"], parsed["exit_time"]
    if start is not None and end is not None and end < start:
        errors.append("平仓时间不得早于开仓时间。")
    return parsed, errors
