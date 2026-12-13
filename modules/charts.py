"""Plotly figures. Decimal values are converted only at the chart boundary."""

import plotly.graph_objects as go

GREEN = "#26a69a"
RED = "#f05b65"
GRAY = "#919bad"
BLUE = "#568bff"


def _layout(fig, title, axis=None):
    return fig.update_layout(
        title=title, yaxis_title=axis, yaxis_tickformat=",.2~f", height=330,
        margin=dict(l=16, r=16, t=56, b=20),
        legend=dict(orientation="h", y=1.02, x=1, xanchor="right", yanchor="bottom"),
    )


def equity_figures(curve: list[dict], tz, currency: str) -> list:
    xs = [item["time"].astimezone(tz).replace(tzinfo=None) for item in curve]
    timeline = [xs[0], *xs]

    def series(key, label, color, area=False):
        return go.Scatter(
            x=timeline, y=[0, *(float(item[key]) for item in curve)], name=label,
            mode="lines+markers", line=dict(color=color, width=2), marker=dict(size=4),
            fill="tozeroy" if area else None,
            hovertemplate=f"%{{x|%Y-%m-%d %H:%M:%S}}<br>%{{y:,.2~f}} {currency}<extra>{label}</extra>",
        )

    net = go.Figure(series("cumulative_net", "累计净收益", GREEN, area=True))
    comparison = go.Figure([
        series("cumulative_gross", "累计毛收益", BLUE),
        series("cumulative_net", "累计净收益", GREEN),
    ])
    drawdown = go.Figure(series("drawdown", "回撤", RED, area=True))
    bars = go.Figure(go.Bar(
        x=list(range(1, len(curve) + 1)),
        y=[float(item["net"]) for item in curve],
        marker_color=[GREEN if item["net"] > 0 else RED if item["net"] < 0 else GRAY for item in curve],
        customdata=[
            (item["id"][:8], item["symbol"] or "未填写", timestamp.strftime("%Y-%m-%d %H:%M:%S"))
            for item, timestamp in zip(curve, xs)
        ],
        hovertemplate=(
            "%{customdata[1]} · %{customdata[0]}<br>%{customdata[2]}"
            f"<br>%{{y:,.2~f}} {currency}<extra></extra>"
        ),
    ))
    bars.update_xaxes(title="按平仓时间排列", dtick=1 if len(curve) <= 20 else None)
    return [
        _layout(net, "累计净收益", currency), _layout(comparison, "累计毛收益与净收益", currency),
        _layout(drawdown, "收益回撤", currency), _layout(bars, "单笔交易盈亏", currency),
    ]


def outcome_figure(summary: dict):
    return _layout(go.Figure(go.Pie(
        labels=["盈利", "亏损", "保本"],
        values=[summary["wins"], summary["losses"], summary["flat"]],
        marker=dict(colors=[GREEN, RED, GRAY]), hole=0.58, sort=False,
        texttemplate="%{label}<br>%{percent:.2~%}", hovertemplate="%{label} %{value} 笔<extra></extra>",
    )), "盈利、亏损与保本")


def risk_chart(curve, tz, mode, window=20):
    labels = [f"{p['time'].astimezone(tz):%m-%d %H:%M} · {p['id'][:8]}" for p in curve]
    values = [float(p["net_r"]) for p in curve]
    hover = "第 %{x} 笔 · %{customdata}<br>%{y:+.3f} R<extra></extra>"
    if mode == "逐笔净 R":
        trace = go.Bar(y=values, x=list(range(1, len(values) + 1)), customdata=labels,
                       marker_color=[GREEN if v > 0 else RED if v < 0 else GRAY for v in values],
                       hovertemplate=hover)
    else:
        if mode == "滚动期望":
            y = [sum(values[i-window:i]) / window for i in range(window, len(values)+1)]
            x = list(range(window, len(values)+1))
            labels = labels[window-1:]
        else:
            down = mode == "回撤"
            y = [0, *[float(-p["drawdown_r"] if down else p["cumulative_r"]) for p in curve]]
            x = list(range(len(y)))
            labels.insert(0, "起点")
        trace = go.Scatter(x=x, y=y, customdata=labels, mode="lines+markers",
                           line=dict(color=RED if mode == "回撤" else GREEN, width=2.5),
                           marker=dict(size=4), fill="tozeroy", hovertemplate=hover)
    return go.Figure(trace).update_layout(
        height=310, margin=dict(l=12, r=16, t=10, b=10), yaxis_title="R",
        xaxis_title="成交序号 · 按平仓时间排序", hovermode="x unified",
        yaxis_zerolinecolor=GRAY, yaxis_tickformat=".2~f",
    )


def group_bars(names, values, counts, label):
    fig = go.Figure(go.Bar(
        x=values, y=names, orientation="h", customdata=counts,
        marker_color=[GREEN if v >= 0 else RED for v in values],
        text=[f"{v:+.2f}" for v in values], textposition="outside", cliponaxis=False,
        hovertemplate="%{y} · %{customdata} 笔<br>" + label + " %{x:+.3f}<extra></extra>",
    ))
    fig.update_yaxes(type="category", autorange="reversed", automargin=True)
    return fig.update_layout(height=max(180, 38 * len(names) + 50), xaxis_title=label,
                             margin=dict(l=60, r=60, t=8, b=8), xaxis_zerolinecolor=GRAY)


def session_map(cells, weekdays, step):
    hours = [f"{h:02}:00" for h in range(0, 24, step)]
    grid = [[cells.get((day, h), (None, 0)) for h in range(0, 24, step)] for day in weekdays]
    scale = max((abs(val) for val, _ in cells.values()), default=0) or 1
    fig = go.Figure(go.Heatmap(
        x=hours, y=weekdays, z=[[val for val, _ in row] for row in grid],
        customdata=[[n for _, n in row] for row in grid],
        text=[[f"{val:+.2f}" if n else "" for val, n in row] for row in grid],
        texttemplate="%{text}" if step >= 2 else None,
        colorscale=[[0, "#c74354"], [.5, "#e4ebe9"], [1, "#088778"]],
        zmin=-scale, zmax=scale, showscale=False, hoverongaps=False, xgap=4, ygap=4,
        hovertemplate="%{y} · %{x} 起 · %{customdata} 笔<br>平均 %{z:+.3f} R<extra></extra>",
    ))
    fig.update_yaxes(autorange="reversed")
    return fig.update_layout(height=315, margin=dict(l=12, r=12, t=8, b=5), xaxis_type="category")
