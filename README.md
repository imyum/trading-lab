<div align="center">

# Trading Lab

**手动回测与交易复盘工作台**

从一段回撤找到当时的订单，回放入场和离场，再对照自己的执行记录。

[下载 Windows 版](https://github.com/imyum/trading-lab/releases/latest)　·　[使用手册](docs/guide.md)　·　[更新记录](CHANGELOG.md)　·　[反馈问题](https://github.com/imyum/trading-lab/issues/new/choose)

</div>

![Trading Lab 复盘总览，展示累计收益、回撤与手续费和滑点](docs/images/overview.png)

> 截图中的 84 笔订单、行情与资金均为虚构数据，仅用于演示。每笔交易的初始风险记为 1R。

## 一笔盈利的交易，也能看出执行偏差吗？

示例中的多单在 92,400 入场，计划在 94,400 止盈。价格回落时，交易者在 93,200 提前离场。扣掉手续费与滑点后，模拟账户赚了 2.15 USDT，执行评级仍是 **B · 有偏差**。

![订单与成交明细，右侧是同一笔订单的标签、评级、失误和复盘笔记](docs/images/review.png)

在「筛选」中同时勾选 **B、C** 和 **过早离场、追价**，就能集中回看这两类偏离计划的订单。只想补齐记录时，勾选对应的「未填写」。[查看筛选示例](docs/guide.md#按复盘记录筛选)

| 想弄清的问题 | 打开这里 |
| --- | --- |
| 哪几笔交易造成了这段回撤？ | 在复盘总览点击收益曲线，或从回撤与成本查看峰谷区间 |
| 离场之前，价格曾走到哪里？ | 在行情回放中逐分钟查看，核对浮盈、浮亏和离场位置 |
| 同一套入场规则，做多和做空有何差异？ | 在分组对照中选择入场方式与交易方向 |
| 如果每天只做三笔，哪些订单会被过滤？ | 在规则实验中设置上限，对照原始记录与模拟结果 |

## 开始使用

1. 在 [Releases](https://github.com/imyum/trading-lab/releases) 下载 Windows x64 压缩包，完整解压后运行 `TradingLab.exe`。需要 Microsoft Edge WebView2。
2. 在「偏好设置」确认时区、手续费、滑点和模拟期初余额。在「新增订单」手填计划，或粘贴 TradingView 截图并核对识别结果。
3. 记录平仓后，打开「截图复盘」补充标签、评级和笔记。也可以在新增订单时一次填完。

**数据保存在本机。** 桌面版默认目录为 `%LOCALAPPDATA%\TradingLab\data`。升级前请关闭程序并备份整个档案。旧订单库首次打开时会自动合并复盘字段，旧版程序无法读取新格式。[迁移与备份说明](docs/guide.md#数据与备份)

Trading Lab 面向 USDT 本位线性合约的手动模拟，不连接交易账户，不执行实盘下单。按需联网获取 OKX 公开行情或同步自行配置的 TradingView 公开自选表。

[从源码运行与参与开发](CONTRIBUTING.md)　·　[经典浏览器版](docs/guide.md#使用经典浏览器版)　·　[计算口径](docs/guide.md#统计口径)
