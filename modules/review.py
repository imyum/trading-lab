"""Read-only review workspace. All views share the same filtered orders."""
from decimal import Decimal
from hashlib import sha256
from html import escape

import pandas as pd
import streamlit as st

from .charts import equity_figures, group_bars, outcome_figure, risk_chart, session_map
from .statistics import DIMENSIONS, WEEK, group_rows, summarize


def fmt(value):
    if value is None:
        return "—"
    if value == Decimal("Infinity"):
        return "∞"
    return f"{value:z,.2f}"


def pct(value):
    return "—" if value is None else f"{value:.1%}"


def signed(value):
    return "—" if value is None else f"{value:+z,.2f}"


def cards(items, hero=False):
    tiles = []
    for name, value, hint in items:
        tiles.append(f"<div><small>{escape(name)}</small><strong>{escape(value)}</strong>"
                     f"<span>{escape(hint)}</span></div>")
    st.html(f'<div class="review-tiles {"main" if hero else ""}">{"".join(tiles)}</div>')


def selection(table, key, identifiers):
    # Invalidate row indices when a filter or sort changes what they refer to.
    signature = sha256(repr(identifiers).encode()).hexdigest()[:16]
    event = st.dataframe(pd.DataFrame(table), hide_index=True, width="stretch",
                         key=f"review-{key}-{signature}", on_select="rerun",
                         selection_mode="single-row", height=min(390, 38 + 35 * len(table)),
                         column_config={name: st.column_config.NumberColumn(format="%.2f")
                                        for name in table[0]
                                        if any(isinstance(row[name], float) for row in table)})
    return next(iter(event.selection.rows), None)


def orders(rows, tz, image_dialog, key="detail"):
    if not rows:
        st.caption("此组暂无有效交易。")
        return
    st.subheader(f"逐笔核对 · {len(rows)} 笔")
    st.caption("点击表头排序，选中一行展开成交价、复盘记录与截图。时间按当前时区显示。")
    rows = sorted(rows, key=lambda row: (row[1].exit_time is not None, row[1].exit_time), reverse=True)
    records = [{
        "开仓": r.entry_time.astimezone(tz).strftime("%Y-%m-%d %H:%M") if r.entry_time else "—",
        "标的": t.inputs.symbol, "方向": t.inputs.direction, "净 R": float(r.net_r),
        "成本 R": float((r.fees + r.slippage) / r.risk),
        "计划盈亏比": float(r.planned_rr) if r.planned_rr is not None else None,
        "净收益": float(r.net), "入场": t.inputs.entry_method, "出场": r.exit_reason,
        "持仓分钟": r.duration.total_seconds()/60 if r.duration is not None else None,
        "平仓": r.exit_time.astimezone(tz).strftime("%Y-%m-%d %H:%M") if r.exit_time else "—",
        "标签": " · ".join(t.inputs.tags), "订单": t.id[:8],
    } for t, r in rows]
    index = selection(records, key+"-orders", [t.id for t, _ in rows])
    if index is None:
        return
    trade, r = rows[index]
    d = trade.inputs
    with st.container(border=True):
        st.text(f"{trade.id[:8]}   {d.symbol} · {d.direction}   {signed(r.net_r)} R   |   "
                f"入场 {d.entry_price}   止损 {d.stop_loss}   止盈 {d.take_profit or '—'}   平仓 {d.exit_price}")
        st.text(f"初始风险 {fmt(r.risk)}   手续费 {fmt(r.fees)}   滑点 {fmt(r.slippage)}   "
                f"标签 {' · '.join(d.tags) or '无'}")
        st.text(f"执行评级　{d.grade or '未评'}　　失误类型　{d.mistake or '—'}")
        st.text(d.note or "暂无复盘笔记")
        if trade.screenshots and st.button(f"查看截图（{len(trade.screenshots)}）", icon=":material/photo_library:", key=key+"-images"):
            image_dialog(st.session_state.store, trade, trade.screenshots)


def overview(s, valid, tz, image_dialog):
    curve = s["curve"]
    if curve:
        with st.container(border=True):
            modes = ["累计净 R", "回撤", "逐笔净 R"]
            if len(curve) >= 2:
                modes.append("滚动期望")
            with st.container(horizontal=True, vertical_alignment="center", horizontal_alignment="distribute"):
                st.subheader("收益轨迹", width="content")
                mode = st.segmented_control("图表", modes, default=modes[0], required=True,
                                            label_visibility="collapsed")
            window = 20
            if mode == "滚动期望":
                window = st.number_input("窗口笔数", min_value=2, max_value=len(curve),
                                         value=min(len(curve), 20), step=1, width=180)
                st.caption("每个点是截至该笔的完整窗口平均净 R。")
            st.plotly_chart(risk_chart(curve, tz, mode, window))
    cards([
        ("净 R 中位数", signed(s["median_r"]), f"最佳 {signed(s['best_r'])} · 最差 {signed(s['worst_r'])}"),
        ("毛收益 R", signed(s["gross_r"]), f"成本共 {fmt(s['cost_r'])} R"),
        ("盈利因子", fmt(s["profit_factor"]), "盈利金额合计 ÷ 亏损金额绝对值"),
        ("最长连亏", f"{s['longest_loss']} 笔" if curve else "—",
         f"最长连盈 {s['longest_win']} 笔" if curve else "无平仓时间"),
    ])
    if len(valid) > 3:
        top = sum(sorted((r.net_r for _, r in valid), reverse=True)[:3])
        st.caption(f"净 R 最高的 3 笔合计 {signed(top)} R，去掉这 3 笔后剩余 {signed(s['net_r']-top)} R。")
    group = st.selectbox("核对范围", ["全部有效交易", "净亏损超过 1R", "毛利为正但净收益不为正",
                                       "最大回撤区间", "净盈利至少 2R"])
    if group == "最大回撤区间":
        start, end = s["dd_range"]
        ids = {p["id"] for p in curve[start:end]}
        chosen = [(t, r) for t, r in valid if t.id in ids]
    else:
        test = {"全部有效交易": lambda r: True, "净亏损超过 1R": lambda r: r.net_r < -1,
                "毛利为正但净收益不为正": lambda r: r.gross > 0 and r.net <= 0,
                "净盈利至少 2R": lambda r: r.net_r >= 2}[group]
        chosen = [(t, r) for t, r in valid if test(r)]
    orders(chosen, tz, image_dialog)


def breakdown(valid, tz, image_dialog, default, key):
    a, b, c, d = st.columns([1.2, 1.2, 1, 1.2])
    first = a.selectbox("分组维度", DIMENSIONS, index=DIMENSIONS.index(default), key=key+"-first")
    second = b.selectbox("交叉维度", ["不拆分", *(v for v in DIMENSIONS if v != first)],
                         key=key+"-second-"+first)
    minimum = c.number_input("最少笔数", min_value=1, value=1, step=1, key=key+"-min")
    metric = d.selectbox("排序与图表", ["平均净 R", "累计净 R", "胜率 (%)", "平均成本 R", "净收益", "笔数"],
                         key=key+"-metric")
    dims = (first,) if second == "不拆分" else (first, second)
    buckets = group_rows(valid, dims, tz)
    if "标签" in dims:
        st.caption("多标签订单在相关组各计一次，不能跨组相加。总览按订单去重。")
    st.caption("区间含下限、不含上限。带 ◇ 的组少于 5 笔。下方选择表格行可核对该组订单，分组条件不改变顶部总览。")
    table = []
    for values, sample in buckets.items():
        if len(sample) < minimum:
            continue
        s = summarize(sample)
        plans = [r.planned_rr for _, r in sample if r.planned_rr is not None]
        name = " / ".join(str(v) if v is not None else "（缺失）" for v in values)
        table.append((values, {
            "分组": name + (" ◇" if len(sample) < 5 else ""), "笔数": len(sample),
            "平均净 R": float(s["avg_r"]), "累计净 R": float(s["net_r"]),
            "胜率 (%)": float(s["win_rate"]*100), "平均成本 R": float(s["cost_r"]/len(sample)),
            "净 R 中位数": float(s["median_r"]), "最大回撤 R": float(s["max_dd_r"]) if s["curve"] else None,
            "平均计划盈亏比": float(sum(plans)/len(plans)) if plans else None,
            "止盈率 (%)": 100 * sum(r.exit_reason == "初始止盈" for _, r in sample)/len(sample),
            "净收益": float(s["net"]), "平均净收益": float(s["avg_net"]), "总成本": float(s["fees"]+s["slippage"]),
        }))
    if not table:
        st.info("没有满足最少笔数的分组。")
        return
    table.sort(key=lambda item: item[1][metric], reverse=True)
    keys, records = zip(*table)
    shown = records if len(records) <= 12 else records[:6] + records[-6:]
    if len(records) > 12:
        st.caption(f"共 {len(records)} 组，图中仅显示前后各 6 组，完整结果见表格。")
    st.plotly_chart(group_bars([r["分组"] for r in shown], [r[metric] for r in shown],
                               [r["笔数"] for r in shown], metric))
    index = selection(records, key, (dims, keys))
    if index is not None:
        st.text("已选分组  " + records[index]["分组"])
        orders(buckets[keys[index]], tz, image_dialog)


def habits(valid, tz, image_dialog):
    with st.container(border=True):
        with st.container(horizontal=True, horizontal_alignment="distribute", vertical_alignment="center"):
            st.subheader("开仓时段 · 平均净 R", width="content")
            step = st.segmented_control("时段宽度", [1, 2, 4, 6], default=4, required=True,
                                        format_func=lambda v: f"{v} 小时", label_visibility="collapsed")
        sessions = {}
        for (day, hour), sample in group_rows(valid, ("开仓星期", "开仓小时"), tz).items():
            if day is not None:
                sessions.setdefault((day, int(hour[:2]) // step * step), []).extend(sample)
        if sessions:
            cells = {k: (float(summarize(sample)["avg_r"]), len(sample)) for k, sample in sessions.items()}
            st.plotly_chart(session_map(cells, WEEK, step))
            st.caption("横轴为时段起点。绿色为正，红色为负，空白表示无记录。悬停查看笔数，缺开仓时间的订单不入图。")
            choices = {f"{day}  {h:02}:00–{h+step:02}:00": (day, h)
                       for day, h in sorted(sessions, key=lambda k: (WEEK.index(k[0]), k[1]))}
            selected = st.selectbox("查看时段订单", list(choices), index=None,
                                    placeholder="选择星期和时段", key=f"session-{step}")
            if selected in choices:
                orders(sessions[choices[selected]], tz, image_dialog, "session")
        else:
            st.info("暂无有效开仓时间。")
    seconds = summarize(valid)["avg_seconds"]
    if seconds is not None:
        st.caption(f"平均持仓 {seconds/60:,.1f} 分钟 · 缺失时间单独分组")
    st.subheader("持仓与时间分组")
    breakdown(valid, tz, image_dialog, "持仓时长", "hold")


def costs(s, valid, tz, image_dialog):
    flipped = sum(r.gross > 0 and r.net <= 0 for _, r in valid)
    cards([
        ("毛收益 R", signed(s["gross_r"]), f"毛收益 {fmt(s['gross'])}"),
        ("手续费 R", fmt(s["fee_r"]), f"手续费 {fmt(s['fees'])}"),
        ("滑点 R", fmt(s["slip_r"]), f"滑点 {fmt(s['slippage'])}"),
        ("平均成本 R", fmt(s["cost_r"]/len(valid)), f"{flipped} 笔毛利被成本抵消"),
    ])
    st.caption("每笔成本 R =（双边手续费 + 双边滑点）÷ 该笔初始风险。各笔按保存时的费率计算。")
    if s["curve"]:
        start, end = s["dd_range"]
        detail = f"最大回撤从第 {start} 笔后到第 {end} 笔" if start else f"从起点到第 {end} 笔"
        st.write(f"当前回撤 **{fmt(s['curve'][-1]['drawdown_r'])} R**　·　" +
                 (f"{detail}，共 {end-start} 笔。可在综合表现中核对。" if end else "未发生回撤。"))
    st.subheader("风险与执行成本")
    breakdown(valid, tz, image_dialog, "止损幅度", "cost")


def amounts(s, currency, tz):
    cards([
        ("平均净收益", signed(s["avg_net"]), f"累计风险 {fmt(s['risk'])}"),
        ("平均盈利", fmt(s["avg_win"]), f"平均亏损 {fmt(s['avg_loss'])}"),
        ("实际平均盈亏比", fmt(s["avg_rr"]), f"盈利因子 {fmt(s['profit_factor'])}"),
        ("最大回撤金额", fmt(s["max_drawdown"]), f"单位 {currency}"),
    ])
    st.caption(f"毛收益 {fmt(s['gross'])}　·　手续费 {fmt(s['fees'])}　·　滑点 {fmt(s['slippage'])}")
    if s["curve"]:
        for index, figure in enumerate(equity_figures(s["curve"], tz, currency)):
            if index % 2 == 0:
                cols = st.columns(2)
            cols[index % 2].plotly_chart(figure)
    st.plotly_chart(outcome_figure(s))


def render_review(rows, settings, tz, image_dialog):
    s = summarize(rows)
    valid = [(t, r) for t, r in rows if r.counts_as_trade]
    st.caption(f"筛选内 {len(rows)} 笔　·　有效 {len(valid)}　·　挂单未成交 {s['pending_entry']}　·　"
               f"不完整 {s['incomplete']}　·　无效 {s['invalid']}　 |　{settings.time_zone}　·　{settings.currency}")
    if not valid:
        st.info("当前范围内没有可计算收益的交易，请检查筛选或补录成交信息。")
        return
    cards([
        ("累计净 R", signed(s["net_r"]), f"净收益 {signed(s['net'])} {settings.currency}"),
        ("单笔期望 R", signed(s["avg_r"]), f"有效交易 {s['valid']} 笔"),
        ("胜率", pct(s["win_rate"]), f"{s['wins']} 盈 · {s['losses']} 亏 · {s['flat']} 平"),
        ("最大回撤 R", fmt(s["max_dd_r"]), f"回撤金额峰值 {fmt(s['max_drawdown'])}"),
    ], hero=True)
    if s["untimed"]:
        st.info(f"{s['untimed']} 笔缺少平仓时间，计入汇总，未计入曲线、回撤和连续盈亏。")
    views = ("综合表现", "策略与执行", "时段与持仓", "风险与成本", "金额分析")
    view = st.segmented_control("复盘视图", views, default=views[0], required=True, label_visibility="collapsed")
    if view == views[0]:
        overview(s, valid, tz, image_dialog)
    elif view == views[1]:
        breakdown(valid, tz, image_dialog, "入场方式", "strategy")
    elif view == views[2]:
        habits(valid, tz, image_dialog)
    elif view == views[3]:
        costs(s, valid, tz, image_dialog)
    else:
        amounts(s, settings.currency, tz)
