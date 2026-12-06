"""Trading Lab V1.0 desktop-browser workspace."""

import base64
import binascii
from datetime import date, datetime, time
from decimal import Decimal, localcontext
from io import BytesIO
import os
from pathlib import Path
import re

import pandas as pd
from PIL import Image
import streamlit as st

from modules.calculations import calculate
from modules.charts import GREEN, GRAY, RED, equity_figures, outcome_figure
from modules.orders import (
    DIRECTIONS, ENTRIES, EXITS, OUTCOMES, PRICE_LABELS, RATE_LABELS,
    Inputs, Rates, Settings, number, parse_time, zone,
)
from modules.statistics import Filters, GROUPS, classify, filter_rows, summarize
from modules.storage import IMAGE_LIMIT, Storage, screenshot_png

ROOT = Path(__file__).resolve().parent
DAY_MIN, DAY_MAX = date(1900, 1, 1), date(2200, 12, 31)
STATUS_COLOR = {"盈利": GREEN, "亏损": RED}
st.set_page_config(page_title="Trading Lab V1.0", layout="wide")

paste_control = st.components.v2.component(
    "trading_lab_clipboard",
    html=(
        '<input type="text" aria-label="截图粘贴区" placeholder="点击此处后按 Ctrl+V 粘贴截图" '
        'autocomplete="off" inputmode="none">'
        '<div role="status" aria-live="polite"></div>'
    ),
    css="""
    input { width:100%; padding:.55rem .75rem; border:1px dashed #65738d;
            border-radius:.45rem; background:#1b2230; color:#e5eaf4; }
    input:focus { outline:2px solid #568bff; }
    [role=status] { color:#e5eaf4; font-size:.9rem; }
    """,
    js=(ROOT / "components" / "clipboard.js").read_text(encoding="utf-8"),
)


def digits(value, places=6):
    if value is None:
        return "—"
    if value == Decimal("Infinity"):
        return "∞"
    if value and abs(value) < Decimal(1).scaleb(-places):
        return f"{value:.3E}"
    return f"{value:,.{places}f}".rstrip("0").rstrip(".")


def percent(value):
    return "—" if value is None else f"{digits(value * 100, 2)}%"


def duration_text(seconds):
    if seconds is None:
        return "—"
    days, remaining = divmod(round(seconds), 86400)
    hours, remaining = divmod(remaining, 3600)
    minutes, seconds = divmod(remaining, 60)
    return (f"{days} 天 " if days else "") + f"{hours:02}:{minutes:02}:{seconds:02}"


def display_time(value, tz):
    return value.astimezone(tz).strftime("%Y-%m-%d %H:%M:%S") if value else "—"


def open_screen(screen, trade=None):
    st.session_state.screen = screen
    st.session_state.order_id = trade.id if trade else None
    if screen in ("new", "edit"):
        st.session_state.form_version = st.session_state.get("form_version", 0) + 1
        st.session_state.original = trade
        st.session_state.pasted = {}
        st.session_state.clipboard_event = None


def go(screen, trade=None, notice=None):
    open_screen(screen, trade)
    if notice:
        st.session_state.notice = notice
    st.rerun()


@st.dialog("全局设置")
def settings_dialog(store, settings):
    with st.form("settings"):
        first, second = st.columns(2)
        rates = {}
        for index, (key, label) in enumerate(RATE_LABELS.items()):
            with localcontext() as ctx:
                ctx.prec = 40
                raw = getattr(settings.rates, key).scaleb(2)
            rates[key] = (first if index % 2 == 0 else second).text_input(
                f"{label}（%）", format(raw, "f"),
            )
        symbol = st.text_input("默认交易标的", settings.default_symbol)
        tz = st.text_input("默认时区", settings.time_zone, help="例如 UTC+8 或 UTC+05:30")
        currency = st.text_input("收益计价单位", settings.currency, help="仅修改显示单位。")
        if st.form_submit_button("保存设置", type="primary"):
            try:
                with localcontext() as ctx:
                    ctx.prec = 40
                    parsed = {}
                    for key, value in rates.items():
                        rate = number(value, RATE_LABELS[key])
                        if rate is None or not Decimal(0) <= rate <= Decimal(100):
                            raise ValueError(f"{RATE_LABELS[key]}须在 0% 至 100% 之间。")
                        parsed[key] = rate.scaleb(-2)
                store.save_settings(Settings(Rates(**parsed), symbol.strip(), tz.strip().upper(), currency.strip()))
            except (OSError, ValueError) as exc:
                st.error(str(exc))
            else:
                st.session_state.notice = "全局设置已保存。"
                st.rerun()


def filters_panel(symbols, tz, prefix):
    with st.expander("筛选"):
        first, second, third, fourth = st.columns(4)
        start = first.date_input("入场起始日期", None, DAY_MIN, DAY_MAX, key=f"{prefix}-start")
        end = second.date_input("入场结束日期", None, DAY_MIN, DAY_MAX, key=f"{prefix}-end")
        symbol = third.multiselect("交易标的", symbols, key=f"{prefix}-symbol")
        direction = fourth.multiselect("交易方向", DIRECTIONS, key=f"{prefix}-direction")
        entry = first.multiselect("入场方式", ENTRIES, key=f"{prefix}-entry")
        reason = second.multiselect("出场原因", EXITS, key=f"{prefix}-exit")
        status = third.multiselect("盈亏结果", OUTCOMES, key=f"{prefix}-status")
        st.caption(f"日期按入场时间和当前时区筛选（{tz}），包含起止当天。")
        if start and end and end < start:
            st.error("结束日期不得早于起始日期。")
            return None
    return Filters(start, end, tuple(symbol), tuple(direction), tuple(entry), tuple(reason), tuple(status))


def orders_page(rows, symbols, settings, tz):
    header, action = st.columns([5, 1])
    header.header("订单管理")
    action.button("新增订单", type="primary", width="stretch", on_click=open_screen, args=("new",))
    filters = filters_panel(symbols, settings.time_zone, "orders")
    if filters is None:
        return
    rows = filter_rows(rows, filters, tz)
    if not rows:
        st.info("暂无符合条件的订单。" if filters != Filters() else "还没有订单，点击「新增订单」开始记录。")
        return

    # Sort raw values before formatting the visible table.
    sorters = {
        "入场时间": lambda trade, r: r.entry_time,
        "出场时间": lambda trade, r: r.exit_time,
        "交易标的": lambda trade, r: trade.inputs.symbol or None,
        "交易方向": lambda trade, r: trade.inputs.direction or None,
        "入场方式": lambda trade, r: trade.inputs.entry_method or None,
        "出场原因": lambda trade, r: r.exit_reason,
        "状态": lambda trade, r: r.status,
        "净收益": lambda trade, r: r.net,
        "风险金额": lambda trade, r: r.risk,
        "计划盈亏比": lambda trade, r: r.planned_rr,
        "持仓时长": lambda trade, r: r.duration,
    }
    left, right, _ = st.columns([2, 2, 5])
    sort_field = left.selectbox("排序字段", tuple(sorters))
    descending = right.selectbox("排列顺序", ("倒序", "正序")) == "倒序"
    sorter = sorters[sort_field]
    # Place missing sort values last in either direction.
    present = [row for row in rows if sorter(*row) is not None]
    missing = [row for row in rows if sorter(*row) is None]
    ordered = sorted(present, key=lambda row: sorter(*row), reverse=descending) + missing[::-1]
    currency = settings.currency
    frame = pd.DataFrame([
        {
            "入场时间": display_time(r.entry_time, tz), "出场时间": display_time(r.exit_time, tz),
            "交易标的": t.inputs.symbol or "—", "交易方向": t.inputs.direction or "—",
            "入场方式": t.inputs.entry_method or "—", "出场原因": r.exit_reason or "—",
            f"风险金额 ({currency})": digits(r.risk), "计划盈亏比": digits(r.planned_rr, 4),
            "持仓时长": duration_text(r.duration.total_seconds() if r.duration is not None else None),
            f"净收益 ({currency})": digits(r.net), "状态": r.status, "订单 ID": t.id[:8],
        }
        for t, r in ordered
    ])
    net_column = f"净收益 ({currency})"
    styled = frame.style.apply(
        lambda values: [f"color: {STATUS_COLOR.get(status, GRAY)};" for status in frame["状态"]],
        subset=[net_column, "状态"],
    )
    # A changed filter or sort cannot leave a prior selection pointing at a different order.
    row_ids = tuple(t.id for t, _ in ordered)
    if row_ids != st.session_state.get("table_ids"):
        st.session_state.table_ids = row_ids
        st.session_state.table_version = st.session_state.get("table_version", 0) + 1
    selection = st.dataframe(
        styled, hide_index=True, width="stretch", key=f"orders-{st.session_state.table_version}",
        on_select="rerun", selection_mode="single-row",
    ).selection.rows
    st.caption(f"{len(ordered)} 笔订单。选中一行后可查看详情、编辑或删除。")
    detail, edit, delete, _ = st.columns([1, 1, 1, 4])
    target = ordered[selection[0]][0] if selection else None
    detail.button("查看详情", disabled=target is None, on_click=open_screen, args=("detail", target))
    edit.button("编辑", disabled=target is None, on_click=open_screen, args=("edit", target))
    if delete.button("删除", disabled=target is None):
        delete_dialog(st.session_state.store, target)


def date_widgets(container, name, raw, tz, key):
    try:
        value = parse_time(raw)
        value = value.astimezone(tz) if value else None
    except (ValueError, OverflowError):
        value = None
    day_col, clock_col = container.columns([3, 2])
    day = day_col.date_input(
        f"{name}日期", value.date() if value else None,
        min(DAY_MIN, value.date()) if value else DAY_MIN,
        max(DAY_MAX, value.date()) if value else DAY_MAX, key=f"{key}-date",
    )
    clock = clock_col.text_input(
        f"{name}时间", value.strftime("%H:%M:%S") if value else "",
        placeholder="HH:MM:SS", key=f"{key}-time",
    )
    return day, clock.strip(), value, raw


def collect_time(day, clock, previous, raw, tz, label):
    if day is None and not clock:
        return ""
    if day is None or not re.fullmatch(r"\d{2}:\d{2}:\d{2}", clock):
        raise ValueError(f"{label}须填写日期和时间（HH:MM:SS），或同时留空。")
    try:
        parsed = time.fromisoformat(clock)
    except ValueError as exc:
        raise ValueError(f"{label}时间无效（HH:MM:SS）。") from exc
    if previous and day == previous.date() and clock == previous.strftime("%H:%M:%S"):
        return raw
    return datetime.combine(day, parsed, tz).isoformat()


def attachments_editor(trade, key):
    st.subheader("截图")
    removed = ()
    if trade and trade.screenshots:
        removed = tuple(st.multiselect(
            "移除已保存截图", trade.screenshots,
            format_func=lambda name: f"截图 {trade.screenshots.index(name) + 1}",
            key=f"{key}-removed",
        ))
    uploaded = st.file_uploader(
        "上传截图", type=["png", "jpg", "jpeg", "webp", "gif", "bmp"],
        accept_multiple_files=True, key=f"{key}-uploads",
    )
    event = paste_control(
        key=f"{key}-paste", data={"limit": IMAGE_LIMIT}, on_images_change=lambda: None,
    ).images
    pending = st.session_state.pasted
    if event and st.session_state.clipboard_event != event["id"]:
        st.session_state.clipboard_event = event["id"]
        try:
            images = [base64.b64decode(payload, validate=True) for payload in event["images"]]
            if sum(map(len, images)) > IMAGE_LIMIT:
                raise ValueError("每次粘贴合计最多 10 MB。")
            for index, contents in enumerate(images):
                # Verify the clipboard payload before adding it to the draft.
                screenshot_png(contents)
                pending[f'{event["id"]}-{index}'] = contents
        except (ValueError, binascii.Error) as exc:
            st.error(str(exc))
    if pending:
        st.caption(f"已粘贴 {len(pending)} 张截图，保存订单后写入本地。")
        for index, (image_id, contents) in enumerate(tuple(pending.items()), start=1):
            thumb, remove, _ = st.columns([1, 2, 5], vertical_alignment="center")
            thumb.image(contents, width=105)
            if remove.button(f"移除粘贴截图 {index}", key=f"drop-{image_id}"):
                del pending[image_id]
                st.rerun()
    return removed, (*[item.getvalue() for item in uploaded], *pending.values())


def order_editor(store, settings, symbols, tz, original):
    key = f"editor-{st.session_state.form_version}"
    base = original.inputs if original else Inputs(symbol=settings.default_symbol)
    st.header("编辑订单" if original else "新增订单")
    st.caption(f"字段可留空，之后可补录。时间按 {settings.time_zone} 输入。")
    first, second, third = st.columns(3)
    choices = list(dict.fromkeys(["", settings.default_symbol, *symbols, base.symbol]))
    symbol = first.selectbox(
        "交易标的", choices, index=choices.index(base.symbol),
        accept_new_options=True, format_func=lambda item: item or "留空", key=f"{key}-symbol",
    )
    direction = second.selectbox(
        "交易方向", DIRECTIONS, index=DIRECTIONS.index(base.direction) if base.direction in DIRECTIONS else None,
        key=f"{key}-direction", placeholder="可留空",
    )
    method = third.selectbox(
        "入场方式", ENTRIES, index=ENTRIES.index(base.entry_method) if base.entry_method in ENTRIES else None,
        key=f"{key}-method", placeholder="可留空",
    )
    entry_col, exit_col = st.columns(2)
    entry_time = date_widgets(entry_col, "入场", base.entry_time, tz, f"{key}-entry")
    exit_time = date_widgets(exit_col, "出场", base.exit_time, tz, f"{key}-exit")
    price_cols = st.columns(5)
    raw = {
        name: col.text_input(
            f"{label} ({settings.currency})" if name == "risk" else label,
            getattr(base, name), key=f"{key}-{name}", max_chars=80,
        ).strip()
        for col, (name, label) in zip(price_cols, PRICE_LABELS.items())
    }
    notes = st.text_area("备注", base.notes, key=f"{key}-notes", max_chars=30000)
    removed, images = attachments_editor(original, key)
    save, cancel, _ = st.columns([1, 1, 5])
    cancel.button(
        "取消", on_click=open_screen, args=("detail" if original else "list", original),
        width="stretch",
    )
    if save.button("保存订单", type="primary", width="stretch"):
        try:
            data = Inputs(
                symbol=(symbol or "").strip(), direction=direction or "", entry_method=method or "",
                entry_time=collect_time(*entry_time, tz, "入场"),
                exit_time=collect_time(*exit_time, tz, "出场"), notes=notes, **raw,
            )
            saved = store.save_trade(data, original=original, removed=removed, images=images)
        except (OSError, ValueError) as exc:
            st.error(f"保存失败。{exc}")
        else:
            go("detail", saved, "订单已保存。")


@st.dialog("确认删除订单")
def delete_dialog(store, trade):
    st.write(f"删除 {trade.inputs.symbol or '未填写标的'} · {trade.id[:8]}？截图文件会保留。")
    keep, delete = st.columns(2)
    if keep.button("取消删除", width="stretch"):
        st.rerun()
    if delete.button("确认删除", type="primary", width="stretch"):
        try:
            store.delete_trade(trade)
        except (OSError, ValueError) as exc:
            st.error(f"删除失败。{exc}")
        else:
            go("list", notice="订单已删除。")


@st.dialog("查看截图", width="large")
def image_dialog(contents):
    st.image(contents, width="stretch")


def detail_page(store, trade, result, settings, tz):
    st.header("订单详情")
    back, edit, delete, _ = st.columns([1.2, 1, 1, 4])
    back.button("返回列表", on_click=open_screen, args=("list",))
    edit.button("编辑订单", type="primary", on_click=open_screen, args=("edit", trade))
    if delete.button("删除订单"):
        delete_dialog(store, trade)
    for error in result.errors:
        st.error(error)

    currency = settings.currency
    summary = st.columns(4)
    summary[0].metric("状态", result.status)
    summary[1].metric(f"净收益 ({currency})", digits(result.net))
    summary[2].metric("计划盈亏比", digits(result.planned_rr, 4))
    summary[3].metric("实际收益 R 倍数", digits(result.net_r, 4))
    data = trade.inputs
    fields = {
        "订单 ID": trade.id, "交易标的": data.symbol, "交易方向": data.direction,
        "入场方式": data.entry_method, "入场时间": data.entry_time, "出场时间": data.exit_time,
        **{label: getattr(data, key) for key, label in PRICE_LABELS.items()},
        "创建时间": display_time(parse_time(trade.created_at), tz),
        "更新时间": display_time(parse_time(trade.updated_at), tz),
    }
    results = {
        "初始风险价差": digits(result.price_risk), "初始止损幅度": percent(result.stop_ratio),
        "模拟持仓数量": digits(result.quantity, 8),
        "开仓名义价值": digits(result.entry_value), "平仓名义价值": digits(result.exit_value),
        "毛收益": digits(result.gross), "入场成交类型": result.entry_type,
        "出场成交类型": result.exit_type, "出场原因": result.exit_reason,
        "入场手续费": digits(result.entry_fee), "出场手续费": digits(result.exit_fee),
        "总手续费": digits(result.fees), "入场滑点损耗": digits(result.entry_slippage),
        "出场滑点损耗": digits(result.exit_slippage), "总滑点损耗": digits(result.slippage),
        "持仓时长": duration_text(result.duration.total_seconds() if result.duration is not None else None),
    }
    for col, title, values in zip(st.columns(2), ("原始订单", "成交与成本"), (fields, results)):
        col.subheader(title)
        col.dataframe(
            pd.DataFrame(((label, value or "—") for label, value in values.items()), columns=["字段", "数值"]),
            hide_index=True, width="stretch", height="content",
        )
    with st.expander("订单费率快照"):
        cols = st.columns(4)
        for col, (key, label) in zip(cols, RATE_LABELS.items()):
            col.metric(label, f"{digits(getattr(trade.rates, key) * 100, 8)}%")
    st.subheader("备注")
    st.text(data.notes or "—")
    st.subheader("截图")
    if not trade.screenshots:
        st.caption("暂无截图。")
        return
    for index, name in enumerate(trade.screenshots):
        if index % 3 == 0:
            tiles = st.columns(3)
        with tiles[index % 3]:
            try:
                contents = store.screenshot_path(trade.id, name).read_bytes()
                with Image.open(BytesIO(contents)) as image:
                    image.thumbnail((640, 420))
                    st.image(image, width="stretch")
                if st.button(f"放大截图 {index + 1}", key=f"image-{index}"):
                    image_dialog(contents)
            except (OSError, ValueError, Image.DecompressionBombError):
                st.warning(f"截图 {index + 1} 缺失或损坏。")


def statistics_page(rows, symbols, settings, tz):
    st.header("汇总统计")
    filters = filters_panel(symbols, settings.time_zone, "stats")
    if filters is None:
        return
    rows = filter_rows(rows, filters, tz)
    s = summarize(rows)
    currency = settings.currency
    metrics = (
        ("总订单数", s["total"]), ("有效交易笔数", s["valid"]), ("盈利笔数", s["wins"]),
        ("亏损笔数", s["losses"]), ("保本笔数", s["flat"]), ("胜率", percent(s["win_rate"])),
        (f"累计净收益 ({currency})", digits(s["net"])), (f"累计毛收益 ({currency})", digits(s["gross"])),
        (f"累计风险金额 ({currency})", digits(s["risk"])), (f"累计手续费 ({currency})", digits(s["fees"])),
        (f"累计滑点损耗 ({currency})", digits(s["slippage"])),
        (f"最大回撤金额 ({currency})", digits(s["max_drawdown"])),
        (f"平均单笔净收益 ({currency})", digits(s["avg_net"])),
        (f"平均盈利金额 ({currency})", digits(s["avg_win"])),
        (f"平均亏损金额 ({currency})", digits(s["avg_loss"])),
        ("实际平均盈亏比", digits(s["avg_rr"], 4)), ("Profit Factor", digits(s["profit_factor"], 4)),
        ("平均持仓时长", duration_text(s["avg_seconds"])),
        ("最长连续盈利笔数", s["longest_win"]), ("最长连续亏损笔数", s["longest_loss"]),
        ("数据不完整", s["incomplete"]), ("数据无效", s["invalid"]),
    )
    for index in range(0, len(metrics), 6):
        for col, (label, value) in zip(st.columns(6), metrics[index:index + 6]):
            col.metric(label, value, border=True)
    if s["untimed"]:
        st.info(f"{s['untimed']} 笔有效交易缺少出场时间，已计入金额和盈亏比例，未计入时间序列、最大回撤和连盈连亏。")
    if not s["valid"]:
        st.info("当前筛选下暂无有效交易。")
        return
    st.subheader("收益图表")
    if s["curve"]:
        for index, figure in enumerate(equity_figures(s["curve"], tz, currency)):
            if index % 2 == 0:
                cols = st.columns(2)
            cols[index % 2].plotly_chart(figure, theme=None, key=f"curve-{index}")
    st.plotly_chart(outcome_figure(s), theme=None, key="outcome")

    st.subheader("分类统计")
    for tab, group in zip(st.tabs(GROUPS), GROUPS):
        table = pd.DataFrame([
            {
                group: row["name"], "有效交易笔数": row["count"], "胜率": percent(row["win_rate"]),
                f"累计净收益 ({currency})": digits(row["net"]),
                f"平均净收益 ({currency})": digits(row["avg_net"]),
                f"累计交易成本 ({currency})": digits(row["costs"]),
            }
            for row in classify(rows, group)
        ])
        tab.dataframe(table, hide_index=True, width="stretch")


def main():
    title, settings_col = st.columns([6, 1], vertical_alignment="center")
    title.title("Trading Lab V1.0")
    nav = st.radio("导航", ("订单管理", "汇总统计"), horizontal=True, label_visibility="collapsed")
    try:
        store = Storage(Path(os.environ.get("TRADING_LAB_DATA_DIR", ROOT / "data")))
        settings = store.read_settings()
        trades = store.list_trades()
    except (OSError, ValueError) as exc:
        st.error(f"本地数据读取失败。{exc}")
        return
    st.session_state.store = store
    if settings_col.button("全局设置", width="stretch"):
        settings_dialog(store, settings)
    notice = st.session_state.pop("notice", None)
    if notice:
        st.success(notice)

    symbols = sorted({*settings.used_symbols, *(trade.inputs.symbol for trade in trades)} - {""})
    tz = zone(settings.time_zone)
    rows = [(trade, calculate(trade)) for trade in trades]
    if nav == "汇总统计":
        statistics_page(rows, symbols, settings, tz)
        return
    screen = st.session_state.get("screen", "list")
    if screen == "list":
        orders_page(rows, symbols, settings, tz)
    elif screen == "new":
        order_editor(store, settings, symbols, tz, None)
    else:
        match = next(((t, r) for t, r in rows if t.id == st.session_state.order_id), None)
        if match is None:
            st.warning("此订单已不存在。")
            st.button("返回列表", on_click=open_screen, args=("list",))
        elif screen == "edit":
            order_editor(store, settings, symbols, tz, st.session_state.original)
        else:
            detail_page(store, *match, settings, tz)


if __name__ == "__main__":
    main()
