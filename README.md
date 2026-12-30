# Trading Lab

Windows 本地交易复盘工作台。记录 USDT 本位线性合约的手动回测，回到挂单前的 K 线重新做选择，再用后续行情检验规则。所有资金均为模拟数据，无需交易所账户，不执行实盘下单。

[下载 Windows x64](https://github.com/imyum/trading-lab/releases/latest) · [使用手册](docs/guide.md) · [决策训练](docs/training.md) · [更新记录](CHANGELOG.md)

![两笔虚构订单的挂单前走势，同一相对价格刻度下左侧挂空、右侧挂多](docs/images/decision-compare.png)

图中两笔模拟订单走势相近，挂单方向相反。在「找相似」里可以先比较盘面，再展开原笔记和结果。

## 开始使用

1. 完整解压发行包，保留 `_internal` 文件夹，运行 `TradingLab.exe`。需要 Microsoft Edge WebView2。
2. 在「偏好设置」核对时区、费率和期初余额。第一次保存订单或出入金后，期初余额锁定。
3. 手填一笔订单，或[粘贴 TradingView 截图](docs/guide.md#从-tradingview-截图补录订单)并核对识别结果。平仓后打开订单详情，回放行情、记录执行偏差。

**升级前请备份整个档案。** 默认目录为 `%LOCALAPPDATA%\TradingLab\data`。使用过项目快捷方式或经典版的用户，请先确认原来的 `data` 目录，按[迁移说明](docs/guide.md#数据与备份)打开。档案未加密。

行情按需从 OKX 获取，也可同步 TradingView 公开自选表。订单、截图和训练记录保存在本机。

[源码运行与测试](CONTRIBUTING.md) · [统计口径](docs/guide.md#统计口径) · [反馈问题](https://github.com/imyum/trading-lab/issues/new/choose)
