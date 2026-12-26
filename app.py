"""Trading Lab desktop-browser workspace."""

import base64
import binascii
from calendar import Calendar
from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP, localcontext
from io import BytesIO
from html import escape
import os
from pathlib import Path

import pandas as pd
from PIL import Image
import streamlit as st
from streamlit import runtime

from modules.calculations import calculate
from modules.review import render_review
from modules.orders import (
    DIRECTIONS, ENTRIES, EXITS, OUTCOMES, PENDING_ENTRY, PRICE_LABELS, RATE_LABELS,
    Inputs, Rates, Settings, number, parse_time, zone,
)
from modules.statistics import Filters, filter_rows, group_by_close_day, summarize
from modules.storage import IMAGE_LIMIT, Storage, screenshot_png

ROOT = Path(__file__).resolve().parent
VERSION = (ROOT / "VERSION").read_text(encoding="ascii").strip()
DAY_MIN, DAY_MAX = date(1900, 1, 1), date(2200, 12, 31)
GRADES = ("A · 按计划", "B · 有偏差", "C · 未执行")
MISTAKES = ("过早离场", "追价", "忽视止损", "重复交易", "偏离计划")
st.set_page_config(page_title=f"Trading Lab v{VERSION}", layout="wide")

paste_control = st.components.v2.component(
    "trading_lab_clipboard",
    html=(
        '<input type="text" aria-label="截图粘贴区" placeholder="点击此处后按 Ctrl+V 粘贴截图" '
        'autocomplete="off" inputmode="none">'
        '<div role="status" aria-live="polite"></div>'
    ),
    css="""
    input { box-sizing:border-box; width:100%; padding:.55rem .75rem;
            border:1px dashed var(--st-border-color); border-radius:.45rem;
            background:var(--st-secondary-background-color); color:var(--st-text-color); }
    input:focus { outline:2px solid var(--st-primary-color); }
    [role=status] { color:var(--st-text-color); font-size:.9rem; }
    """,
    js=(ROOT / "components" / "clipboard.js").read_text(encoding="utf-8"),
)


order_table = st.components.v2.component(
    "trading_lab_order_table",
    html=('<div class="scroll" tabindex="0" role="region" aria-label="订单列表">'
          '<table aria-label="订单列表"><thead></thead><tbody></tbody></table></div>'),
    css=(ROOT / "components" / "orders.css").read_text(encoding="utf-8"),
    js=(ROOT / "components" / "orders.js").read_text(encoding="utf-8"),
)


calendar_grid = st.components.v2.component(
    "trading_lab_calendar",
    html='<div class="scroll"><div class="month" role="group" aria-label="平仓盈亏月历"></div></div>',
    css=(ROOT / "components" / "calendar.css").read_text(encoding="utf-8"),
    js=(ROOT / "components" / "calendar.js").read_text(encoding="utf-8"),
)


screenshot_viewer = st.components.v2.component(
    "trading_lab_screenshot_viewer",
    html=('<div class="tools"><label><input type="checkbox"> 原始尺寸</label>'
          '<span class="scale"></span></div>'
          '<div class="viewport" tabindex="0" role="region" aria-label="截图预览，拖动平移，滚轮缩放">'
          '<img draggable="false" alt="订单截图"></div>'),
    css="""
        .tools { display:flex; align-items:center; justify-content:space-between; margin-bottom:.5rem; }
        label { cursor:pointer; } input { accent-color:var(--st-primary-color); }
        .scale { font-variant-numeric:tabular-nums; }
        .viewport { width:100%; max-height:62vh; overflow:auto; cursor:grab; touch-action:none;
                    overscroll-behavior:contain; border-radius:.4rem; background:var(--st-secondary-background-color); }
        .viewport.dragging { cursor:grabbing; }
        img { display:block; max-width:none; height:auto; user-select:none; }
    """,
    js=(ROOT / "components" / "screenshot.js").read_text(encoding="utf-8"),
)


def digits(value):
    if value is None:
        return "—"
    if value == Decimal("Infinity"):
        return "∞"
    return f"{value:z,.2f}".rstrip("0").rstrip(".")


def position_size_text(result):
    if result.quantity is None:
        return "—"
    with localcontext() as ctx:
        ctx.prec = 10
        value = result.quantity.normalize()
    text = format(value, "f" if -8 <= value.adjusted() < 14 else "E")
    return f"{text}（计划）" if result.status == PENDING_ENTRY else text


def position_value(trade, result):
    if result.status == PENDING_ENTRY and result.quantity is not None:
        with localcontext() as ctx:
            ctx.prec = 160
            return Decimal(trade.inputs.entry_price) * result.quantity
    return result.entry_value


def position_value_text(trade, result):
    value = position_value(trade, result)
    if value is None:
        return "—"
    with localcontext() as ctx:
        ctx.rounding = ROUND_HALF_UP
        text = f"{value:,.2f}"
    return f"{text}（计划）" if result.status == PENDING_ENTRY else text


def percent(value):
    return "—" if value is None else f"{digits(value * 100)}%"


def display_input(raw, label):
    try:
        return digits(number(raw, label))
    except ValueError:
        return raw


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
    with st.form("settings", border=False):
        st.subheader("手续费与滑点")
        first, second = st.columns(2)
        rates = {}
        for index, (key, label) in enumerate(RATE_LABELS.items()):
            with localcontext() as ctx:
                ctx.prec = 40
                raw = getattr(settings.rates, key).scaleb(2)
            rates[key] = (first if index % 2 == 0 else second).text_input(
                f"{label}（%）", format(raw, "f"),
            )
        st.subheader("交易偏好")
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


def filters_panel(symbols, tz, prefix, container, rows):
    with container:
        first, second, third, fourth = st.columns(4)
        basis = fourth.selectbox("日期依据", ["开仓时间", "平仓时间"], key=f"{prefix}-basis")
        start = first.date_input("起始日期", None, DAY_MIN, DAY_MAX, key=f"{prefix}-start")
        end = second.date_input("结束日期", None, DAY_MIN, DAY_MAX, key=f"{prefix}-end")
        symbol = third.multiselect("交易标的", symbols, key=f"{prefix}-symbol")
        direction = fourth.multiselect("交易方向", DIRECTIONS, key=f"{prefix}-direction")
        entry = first.multiselect("入场方式", ENTRIES, key=f"{prefix}-entry")
        reason = second.multiselect("出场原因", EXITS, key=f"{prefix}-exit")
        status = third.multiselect("订单状态", OUTCOMES, key=f"{prefix}-status")
        left, right = st.columns(2)
        grades = left.multiselect("执行评级", list(dict.fromkeys(["", *GRADES, *(t.inputs.grade.strip() for t, _ in rows)])),
                                  format_func=lambda v: v or "未填写", key=f"{prefix}-grade")
        mistakes = right.multiselect("失误类型", list(dict.fromkeys(["", *MISTAKES, *(t.inputs.mistake.strip() for t, _ in rows)])),
                                     format_func=lambda v: v or "未填写", key=f"{prefix}-mistake")
        tags = sorted({tag for t, _ in rows for tag in t.inputs.tags})
        with st.container(horizontal=True, vertical_alignment="bottom"):
            query = st.text_input("搜索", placeholder="复盘、订单 ID 或标签", key=f"{prefix}-query")
            untagged = st.checkbox("仅无标签", key=f"{prefix}-untagged")
            chosen = st.multiselect("标签（任一匹配）", tags, key=f"{prefix}-tags", disabled=untagged)
        st.caption(f"日期按{basis}筛选（{tz}），包含起止当天。")
        if start and end and end < start:
            st.error("结束日期不得早于起始日期。")
            return None
    return Filters(start, end, tuple(symbol), tuple(direction), tuple(entry), tuple(reason), tuple(status),
                   basis == "平仓时间", () if untagged else tuple(chosen), query.strip(), untagged,
                   grade=tuple(grades), mistake=tuple(mistakes))


def column_picker(headers, currency):
    hidden = st.session_state.get("hidden_order_columns", set())
    if "持仓量" in hidden:
        hidden = hidden | {"持仓量.币", "持仓量.U"}

    def restore_all():
        for name in headers:
            st.session_state[f"show-column-{name}"] = True

    cols = st.columns(2)
    hidden_now = set()
    for index, name in enumerate(headers):
        label = f"{name} ({currency})" if name in ("风险金额", "净收益") else name
        if not cols[index % 2].checkbox(label, value=name not in hidden, key=f"show-column-{name}"):
            hidden_now.add(name)
    st.button("显示全部列", on_click=restore_all, disabled=not hidden_now)
    st.session_state.hidden_order_columns = hidden_now
    return [index for index, name in enumerate(headers) if name in hidden_now]


def orders_page(rows, symbols, settings, tz):
    with st.container(horizontal=True, horizontal_alignment="distribute", vertical_alignment="center"):
        st.header("订单管理", width="content")
        st.button("新增订单", type="primary", icon=":material/add:", on_click=open_screen, args=("new",))
    summary_panel = st.container(key="ledger_summary")
    ledger = st.container(border=True, key="ledger")
    currency = settings.currency
    columns = [
        "交易标的", "状态", "净 R", "净收益", "开仓时间", "平仓时间", "交易方向", "入场方式",
        "出场原因", "风险金额", "持仓量.币", "持仓量.U", "计划盈亏比", "持仓时长", "订单 ID", "标签", "执行评级", "失误类型", "操作",
    ]
    with ledger.container(horizontal=True, horizontal_alignment="distribute", vertical_alignment="center"):
        st.subheader("订单列表", width="content")
        with st.popover("显示列", icon=":material/view_column:"):
            hidden = column_picker(columns, currency)
    filters = filters_panel(symbols, settings.time_zone, "orders", ledger, rows)
    if filters is None:
        return
    rows = filter_rows(rows, filters, tz)
    summary = summarize(rows)
    with summary_panel:
        total, pending, completed, win_rate, multiple, net = st.columns(6)
        total.metric("订单总数", summary["total"], border=True)
        pending.metric(PENDING_ENTRY, summary["pending_entry"], border=True)
        completed.metric("有效交易", summary["valid"], border=True)
        win_rate.metric("胜率", percent(summary["win_rate"]), border=True)
        multiple.metric("累计净 R", digits(summary["net_r"]) if summary["valid"] else "—", border=True)
        net.metric(f"累计净收益 ({settings.currency})", digits(summary["net"]), border=True)
    if not rows:
        ledger.info("暂无符合条件的订单。" if filters != Filters() else "还没有订单，点击「新增订单」开始记录。")
        return
    if len(hidden) == len(columns):
        ledger.info("当前所有列均已隐藏。点击「显示列」选择要查看的列。")
        return

    # Sort raw values before formatting the visible table.
    sorters = {
        "开仓时间": lambda trade, r: r.entry_time,
        "平仓时间": lambda trade, r: r.exit_time,
        "交易标的": lambda trade, r: trade.inputs.symbol or None,
        "交易方向": lambda trade, r: trade.inputs.direction or None,
        "入场方式": lambda trade, r: trade.inputs.entry_method or None,
        "出场原因": lambda trade, r: r.exit_reason,
        "状态": lambda trade, r: r.status,
        "净 R": lambda trade, r: r.net_r,
        f"净收益 ({currency})": lambda trade, r: r.net,
        f"风险金额 ({currency})": lambda trade, r: r.risk,
        "持仓量.币": lambda trade, r: r.quantity,
        "持仓量.U": position_value,
        "计划盈亏比": lambda trade, r: r.planned_rr,
        "持仓时长": lambda trade, r: r.duration,
        "订单 ID": lambda trade, r: trade.id,
        "执行评级": lambda trade, r: trade.inputs.grade or None,
        "失误类型": lambda trade, r: trade.inputs.mistake or None,
        "标签": lambda trade, r: trade.inputs.tags or None,
    }
    sort_field, descending = st.session_state.get("ledger_sort", ("开仓时间", True))
    if sort_field not in sorters:
        sort_field, descending = "开仓时间", True
    sorter = sorters[sort_field]
    # Place missing sort values last in either direction.
    present = [row for row in rows if sorter(*row) is not None]
    missing = [row for row in rows if sorter(*row) is None]
    ordered = sorted(present, key=lambda row: sorter(*row), reverse=descending) + missing[::-1]
    headers = [f"{name} ({currency})" if name in ("风险金额", "净收益") else name for name in columns]
    table_rows = [
        {"id": trade.id, "hasImages": any(
            st.session_state.store.screenshot_path(trade.id, name).is_file() for name in trade.screenshots
        ), "cells": [
            trade.inputs.symbol or "—", result.status, digits(result.net_r), digits(result.net), display_time(result.entry_time, tz),
            display_time(result.exit_time, tz), trade.inputs.direction or "—", trade.inputs.entry_method or "—",
            result.exit_reason or "—", digits(result.risk), position_size_text(result), position_value_text(trade, result),
            digits(result.planned_rr),
            duration_text(result.duration.total_seconds() if result.duration is not None else None), trade.id[:8],
            trade.inputs.tags, trade.inputs.grade, trade.inputs.mistake,
        ]}
        for trade, result in ordered
    ]
    with ledger:
        action = order_table(
            key="order-list", data={"headers": headers, "hidden": hidden, "rows": table_rows,
                                    "sort": sort_field, "descending": descending},
            on_action_change=lambda: None,
        ).action
    if action:
        if action["kind"] == "sort":
            field = action["field"]
            if field in sorters:
                st.session_state.ledger_sort = (field, field == sort_field and not descending)
                st.rerun()
            return
        target = next((trade for trade, _ in ordered if trade.id == action["id"]), None)
        if target and action["kind"] in ("detail", "edit"):
            go(action["kind"], target)
        elif target and action["kind"] == "delete":
            delete_dialog(st.session_state.store, target)
        elif target and action["kind"] == "images" and target.screenshots:
            image_dialog(st.session_state.store, target, target.screenshots)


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
    clock = clock_col.time_input(
        f"{name}时间", value.time().replace(second=0, microsecond=0) if value else None,
        step=60, key=f"{key}-time",
    )
    return day, clock, value, raw


def collect_time(day, clock, previous, raw, tz, label):
    if day is None and clock is None:
        return ""
    if day is None or clock is None:
        raise ValueError(f"{label}请选择日期和时间（HH:MM），或同时留空。")
    if previous and day == previous.date() and clock == previous.time().replace(second=0, microsecond=0):
        return raw
    return datetime.combine(day, clock, tz).isoformat()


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


def order_editor(store, settings, symbols, tz, original, trades):
    known_tags = {tag for t in trades for tag in t.inputs.tags}
    key = f"editor-{st.session_state.form_version}"
    base = original.inputs if original else Inputs(symbol=settings.default_symbol)
    st.header("编辑订单" if original else "新增订单")
    st.caption(f"字段可留空，之后可补录。时间按 {settings.time_zone} 输入。")
    setup = st.container(border=True)
    setup.subheader("交易信息")
    pending = setup.checkbox(
        PENDING_ENTRY, value=base.entry_status == PENDING_ENTRY, key=f"{key}-pending",
        help="仅记录挂单计划。成交后可编辑此订单，取消勾选并补录成交信息。",
    )
    first, second, third = setup.columns(3)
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
    timing = st.container(border=True)
    timing.subheader("开仓与平仓")
    entry_col, exit_col = timing.columns(2)
    entry_time = date_widgets(entry_col, "开仓", base.entry_time, tz, f"{key}-entry")
    exit_time = date_widgets(exit_col, "平仓", base.exit_time, tz, f"{key}-exit")
    pricing = st.container(border=True)
    pricing.subheader("价格与风险")
    price_cols = pricing.columns(5)
    raw = {
        name: col.text_input(
            f"{label} ({settings.currency})" if name == "risk" else label,
            getattr(base, name), key=f"{key}-{name}", max_chars=80,
        ).strip()
        for col, (name, label) in zip(price_cols, PRICE_LABELS.items())
    }
    with st.container(border=True):
        tags = st.multiselect(
            "标签", sorted(set(known_tags).union(base.tags)), default=base.tags,
            accept_new_options=True, placeholder="选择已有标签，或输入后按 Enter", key=f"{key}-tags",
        )
        left, right = st.columns(2)
        grades = list(dict.fromkeys(["", *GRADES, base.grade]))
        grade = left.selectbox("执行评级", grades, index=grades.index(base.grade),
                               format_func=lambda v: v or "未评", key=f"{key}-grade")
        mistakes = list(dict.fromkeys([*MISTAKES,
                                       *(t.inputs.mistake for t in trades if t.inputs.mistake)]))
        mistake = right.selectbox("失误类型", mistakes, index=mistakes.index(base.mistake) if base.mistake in mistakes else None,
                                  accept_new_options=True, placeholder="选择或输入失误类型", key=f"{key}-mistake")
        note = st.text_area("复盘笔记", base.note, key=f"{key}-note")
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
                entry_time=collect_time(*entry_time, tz, "开仓"),
                entry_status=PENDING_ENTRY if pending else "",
                exit_time=collect_time(*exit_time, tz, "平仓"), note=note, grade=grade, mistake=(mistake or "").strip(), **raw,
                tags=tuple(dict.fromkeys(tag.strip() for tag in tags if tag.strip())),
            )
            saved = store.save_trade(data, original=original, removed=removed, images=images)
        except (OSError, ValueError) as exc:
            st.error(f"保存失败。{exc}")
        else:
            go("detail", saved, "订单已保存。")


@st.dialog("确认删除订单")
def delete_dialog(store, trade):
    st.write(f"确定删除订单 {trade.inputs.symbol or '未填写标的'} · {trade.id[:8]} 吗？")
    st.caption("点击「确认删除」后才会移除这笔订单。截图文件会保留。")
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
def image_dialog(store, trade, names):
    available = [name for name in names if store.screenshot_path(trade.id, name).is_file()]
    if not available:
        st.warning("截图文件已不存在。")
        return
    index = 0
    if len(available) > 1:
        index = st.selectbox(
            "选择截图", range(len(available)), format_func=lambda i: f"截图 {i + 1} / {len(available)}",
            key=f"preview-{trade.id}",
        )
    try:
        contents = store.screenshot_path(trade.id, available[index]).read_bytes()
        with Image.open(BytesIO(contents)) as image:
            width, height = image.size
            image.verify()
        url = runtime.get_instance().media_file_mgr.add(contents, "image/png", "order-screenshot-preview")
        screenshot_viewer(key=f"viewer-{available[index]}", data={"url": url, "width": width, "height": height})
    except (OSError, ValueError, Image.DecompressionBombError):
        st.warning("截图缺失或损坏。")


def detail_page(store, trade, result, settings, tz):
    st.header("订单详情")
    with st.container(horizontal=True):
        st.button("返回列表", icon=":material/arrow_back:", on_click=open_screen, args=("list",))
        st.button("编辑订单", type="primary", icon=":material/edit:", on_click=open_screen, args=("edit", trade))
        if st.button("删除订单", icon=":material/delete:"):
            delete_dialog(store, trade)
    for error in result.errors:
        st.error(error)

    currency = settings.currency
    summary = st.container(key="performance_summary").columns(6)
    summary[0].metric("状态", result.status, border=True)
    summary[1].metric(f"净收益 ({currency})", digits(result.net), border=True)
    summary[2].metric("计划盈亏比", digits(result.planned_rr), border=True)
    summary[3].metric("实际收益 R 倍数", digits(result.net_r), border=True)
    summary[4].metric("持仓量.币", position_size_text(result), border=True,
                      help="风险金额 ÷ |开仓价 − 初始止损价|，以标的数量计。挂单未成交时显示计划数量。")
    summary[5].metric("持仓量.U", position_value_text(trade, result), border=True,
                      help="入场价 × 持仓币数。挂单未成交时显示计划金额。")
    data = trade.inputs
    fields = {
        "订单 ID": trade.id, "交易标的": data.symbol, "交易方向": data.direction,
        "入场方式": data.entry_method, "开仓时间": data.entry_time, "平仓时间": data.exit_time,
        **{label: display_input(getattr(data, key), label) for key, label in PRICE_LABELS.items()},
        "创建时间": display_time(parse_time(trade.created_at), tz),
        "更新时间": display_time(parse_time(trade.updated_at), tz),
    }
    results = {
        "初始风险价差": digits(result.price_risk), "初始止损幅度": percent(result.stop_ratio),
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
            col.metric(label, percent(getattr(trade.rates, key)))
    st.subheader("复盘记录")
    st.text(f"执行评级　{data.grade or '未评'}　　 失误类型　{data.mistake or '—'}")
    st.caption("标签")
    if data.tags:
        st.html('<div class="order-tags">' + "".join(f"<span>{escape(tag)}</span>" for tag in data.tags) + "</div>")
    else:
        st.caption("暂无标签。")
    st.caption("复盘笔记")
    st.text(data.note or "—")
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
                    image.thumbnail((640, 420), Image.Resampling.LANCZOS)
                    st.image(image, width="stretch")
                if st.button(f"放大截图 {index + 1}", key=f"image-{index}"):
                    image_dialog(store, trade, [name])
            except (OSError, ValueError, Image.DecompressionBombError):
                st.warning(f"截图 {index + 1} 缺失或损坏。")


def calendar_page(rows, settings, tz):
    st.header("盈亏日历")
    st.caption(f"按平仓时间（{settings.time_zone}）归属日期，主数字与颜色按当日累计净 R，次行为净收益与笔数。金额单位为 {settings.currency}。")
    days, untimed = group_by_close_day(rows, tz)
    if untimed:
        st.info(f"有 {untimed} 笔有效交易缺少平仓时间，补录后即可归入日历。")

    today = datetime.now(tz).date()
    latest = max(days, default=today)
    first_year = min(min(days, default=today).year, today.year)
    last_year = max(latest.year, today.year)
    with st.container(horizontal=True):
        year = st.selectbox("年份", range(first_year, last_year + 1), index=latest.year - first_year,
                            width=140, key="calendar-year")
        month = st.selectbox("月份", range(1, 13), index=latest.month - 1, format_func=lambda m: f"{m} 月",
                             width=120, key="calendar-month")

    weeks = Calendar().monthdayscalendar(year, month)
    month_days = {day.day: trades for day, trades in days.items() if (day.year, day.month) == (year, month)}
    with localcontext() as ctx:
        ctx.prec = 180
        nets = {day: sum(result.net for _, result in trades) for day, trades in month_days.items()}
        multiples = {day: sum(result.net_r for _, result in trades) for day, trades in month_days.items()}
        month_r = sum(multiples.values(), Decimal(0))
        month_net = sum(nets.values(), Decimal(0))
    cols = st.container(key="performance_summary").columns(4)
    cols[0].metric("月度净 R", digits(month_r), border=True)
    cols[1].metric(f"月度净收益 ({settings.currency})", digits(month_net), border=True)
    cols[2].metric("平仓笔数", sum(map(len, month_days.values())), border=True)
    cols[3].metric("有平仓的天数", len(month_days), border=True)

    selected = st.session_state.get("calendar_selection")
    if selected is None or (selected.year, selected.month) != (year, month) or selected.day not in month_days:
        selected = date(year, month, max(month_days)) if month_days else None
    cells = []
    for week in weeks:
        for day in week:
            cell = {"day": day}
            if day in nets:
                net = nets[day]
                cell.update(net=digits(net), multiple=digits(multiples[day]), count=len(month_days[day]),
                            outcome="盈利" if multiples[day] > 0 else "亏损" if multiples[day] < 0 else "保本")
            cells.append(cell)
    clicked = calendar_grid(data={"cells": cells, "selected": selected.day if selected else None},
                            key=f"close-grid-{year}-{month}", on_day_change=lambda: None).day
    if clicked in month_days and clicked != selected.day:
        st.session_state.calendar_selection = date(year, month, clicked)
        st.rerun()
    if selected is None:
        st.caption("本月暂无有效平仓交易。")
        return
    st.subheader(f"{selected.month} 月 {selected.day} 日 · 平仓明细")
    st.dataframe([{
        "平仓时间": display_time(result.exit_time, tz), "交易标的": trade.inputs.symbol,
        "方向": trade.inputs.direction, "净 R": digits(result.net_r), "毛收益": digits(result.gross), "手续费": digits(result.fees),
        "滑点损耗": digits(result.slippage), f"净收益 ({settings.currency})": digits(result.net),
    } for trade, result in month_days[selected.day]], hide_index=True, width="stretch")


def statistics_page(rows, symbols, settings, tz):
    with st.container(horizontal=True, vertical_alignment="center", horizontal_alignment="distribute"):
        st.header("交易复盘", width="content")
        with st.popover("统计口径", icon=":material/info:"):
            st.write("1R 是每笔订单的初始风险金额。单笔净 R = 扣费及滑点后的净收益 ÷ 初始风险。"
                     "累计净 R 逐笔相加，单笔期望为样本均值。")
            st.write("回撤按平仓时间从零起算，表示历史峰值到后续低点的差。R 与金额的峰谷可能不同。"
                     "未成交和无效记录仅计数，保本计入胜率分母。")
    filters = filters_panel(symbols, settings.time_zone, "stats",
                            st.expander("筛选订单", icon=":material/tune:"), rows)
    if filters is None:
        return
    if filters != Filters():
        st.text("筛选已启用 · " + "　".join(str(x) for x in (
            "平仓" if filters.by_close else "开仓", filters.start, filters.end,
            *filters.symbol, *filters.direction, *filters.entry, *filters.reason, *filters.status,
            *(v or "评级未填写" for v in filters.grade), *(v or "失误未填写" for v in filters.mistake),
            *filters.tags, filters.query, "仅无标签" if filters.untagged else "") if x))
    render_review(filter_rows(rows, filters, tz), settings, tz, image_dialog)


def main():
    st.html(ROOT / "components" / "workspace.css")
    with st.container(key="workspace_nav", horizontal=True, vertical_alignment="center"):
        st.html(
            '<div class="lab-brand"><span class="lab-mark" aria-hidden="true"><i></i><i></i><i></i></span>'
            f'Trading Lab <small>v{VERSION}</small></div>', width="content",
        )
        nav = st.segmented_control(
            "导航", ("订单管理", "交易复盘", "盈亏日历"), default="交易复盘", required=True, label_visibility="collapsed",
        )
        show_settings = st.button("全局设置", icon=":material/settings:", key="workspace_settings")
    try:
        store = Storage(Path(os.environ.get("TRADING_LAB_DATA_DIR", ROOT / "data")))
        settings = store.read_settings()
        trades = store.list_trades()
    except (OSError, ValueError) as exc:
        st.error(f"本地数据读取失败。{exc}")
        return
    st.session_state.store = store
    if show_settings:
        settings_dialog(store, settings)
    notice = st.session_state.pop("notice", None)
    if notice:
        st.success(notice)

    symbols = sorted({*settings.used_symbols, *(trade.inputs.symbol for trade in trades)} - {""})
    tz = zone(settings.time_zone)
    rows = [(trade, calculate(trade)) for trade in trades]
    if nav == "盈亏日历":
        calendar_page(rows, settings, tz)
        return
    if nav == "交易复盘":
        statistics_page(rows, symbols, settings, tz)
        return
    screen = st.session_state.get("screen", "list")
    if screen == "list":
        orders_page(rows, symbols, settings, tz)
    elif screen == "new":
        order_editor(store, settings, symbols, tz, None, trades)
    else:
        match = next(((t, r) for t, r in rows if t.id == st.session_state.order_id), None)
        if match is None:
            st.warning("此订单已不存在。")
            st.button("返回列表", on_click=open_screen, args=("list",))
        elif screen == "edit":
            order_editor(store, settings, symbols, tz, st.session_state.original, trades)
        else:
            detail_page(store, *match, settings, tz)


if __name__ == "__main__":
    main()
