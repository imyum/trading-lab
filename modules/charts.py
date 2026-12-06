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
