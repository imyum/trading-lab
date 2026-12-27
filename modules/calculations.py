"""Derive order results without storing or rounding monetary values."""

from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal, localcontext

from .orders import ENTRIES, PENDING_ENTRY, Trade, parse_inputs


@dataclass(frozen=True)
class Result:
    status: str = "数据不完整"
    errors: tuple[str, ...] = ()
    entry_time: datetime | None = None
    exit_time: datetime | None = None
    duration: timedelta | None = None
    exit_reason: str | None = None
    entry_type: str | None = None
    exit_type: str | None = None
    risk: Decimal | None = None
    price_risk: Decimal | None = None
    price_reward: Decimal | None = None
    stop_ratio: Decimal | None = None
    quantity: Decimal | None = None
    entry_value: Decimal | None = None
    exit_value: Decimal | None = None
    planned_rr: Decimal | None = None
    gross: Decimal | None = None
    entry_fee: Decimal | None = None
    exit_fee: Decimal | None = None
    entry_slippage: Decimal | None = None
    exit_slippage: Decimal | None = None
    fees: Decimal | None = None
    slippage: Decimal | None = None
    net: Decimal | None = None
    net_r: Decimal | None = None

    @property
    def counts_as_trade(self) -> bool:
        return self.net is not None and self.status != PENDING_ENTRY


def calculate(trade: Trade) -> Result:
    data, errors = parse_inputs(trade.inputs)
    entry_time, exit_time = data["entry_time"], data["exit_time"]
    if errors:
        return Result("数据无效", tuple(errors), entry_time, exit_time)

    entry = data["entry_price"]
    exit_price = data["exit_price"]
    stop, take, risk = (data[key] for key in ("stop_loss", "take_profit", "risk"))
    duration = exit_time - entry_time if entry_time and exit_time else None

    # Decimal equality classifies both exits and their independent fee rates.
    exit_reason = None
    exit_type = None
    if exit_price is not None:
        if exit_price == take:
            exit_reason, exit_type = "初始止盈", "Maker"
        elif exit_price == stop:
            exit_reason, exit_type = "初始止损", "Taker"
        else:
            exit_reason, exit_type = "其他出场", "Taker"
    entry_type = dict(zip(ENTRIES, ("Maker", "Taker"))).get(trade.inputs.entry_method)
    direction = {"做多": 1, "做空": -1}.get(trade.inputs.direction)
    rates = trade.rates

    with localcontext() as ctx:
        ctx.prec = 160
        price_risk = abs(entry - stop) if entry is not None and stop is not None else None
        price_reward = abs(take - entry) if entry is not None and take is not None else None
        stop_ratio = price_risk / entry if price_risk is not None else None
        planned_rr = price_reward / price_risk if price_reward is not None and price_risk is not None else None
        quantity = risk / price_risk if risk is not None and price_risk is not None else None
        if trade.inputs.entry_status == PENDING_ENTRY:
            return Result(
                status=PENDING_ENTRY, entry_time=entry_time, exit_time=exit_time,
                duration=duration, exit_reason=exit_reason, risk=risk, price_risk=price_risk, price_reward=price_reward,
                stop_ratio=stop_ratio, planned_rr=planned_rr, quantity=quantity, gross=Decimal(0), net=Decimal(0),
            )
        entry_value = entry * quantity if quantity is not None else None
        exit_value = exit_price * quantity if quantity is not None and exit_price is not None else None
        gross = direction * (exit_price - entry) * quantity if exit_value is not None and direction else None

        entry_fee_rate = getattr(rates, f"{entry_type.lower()}_fee") if entry_type else None
        entry_slip_rate = getattr(rates, f"{entry_type.lower()}_slippage") if entry_type else None
        exit_fee_rate = getattr(rates, f"{exit_type.lower()}_fee") if exit_type else None
        exit_slip_rate = getattr(rates, f"{exit_type.lower()}_slippage") if exit_type else None
        entry_fee = entry_value * entry_fee_rate if entry_value is not None and entry_type else None
        entry_slippage = entry_value * entry_slip_rate if entry_value is not None and entry_type else None
        exit_fee = exit_value * exit_fee_rate if exit_value is not None else None
        exit_slippage = exit_value * exit_slip_rate if exit_value is not None else None
        fees = entry_fee + exit_fee if entry_fee is not None and exit_fee is not None else None
        slippage = entry_slippage + exit_slippage if fees is not None else None

        net = net_r = None
        status = "数据不完整"
        if gross is not None and fees is not None:
            # Factor out quantity so exact break-even survives a repeating quantity.
            net_per_unit = (
                direction * (exit_price - entry)
                - entry * (entry_fee_rate + entry_slip_rate)
                - exit_price * (exit_fee_rate + exit_slip_rate)
            )
            net = net_per_unit * risk / price_risk
            net_r = net_per_unit / price_risk
            status = "盈利" if net > 0 else "亏损" if net < 0 else "保本"

    return Result(
        status=status, entry_time=entry_time, exit_time=exit_time, duration=duration,
        exit_reason=exit_reason, entry_type=entry_type, exit_type=exit_type, risk=risk,
        price_risk=price_risk, price_reward=price_reward, stop_ratio=stop_ratio, quantity=quantity, entry_value=entry_value,
        exit_value=exit_value, planned_rr=planned_rr, gross=gross, entry_fee=entry_fee,
        exit_fee=exit_fee, entry_slippage=entry_slippage, exit_slippage=exit_slippage,
        fees=fees, slippage=slippage, net=net, net_r=net_r,
    )
