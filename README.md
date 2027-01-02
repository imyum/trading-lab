<p align="center">
  <img src="studio/brand.svg" width="64" height="64" alt="">
</p>
<h1 align="center">Trading Lab</h1>
<p align="center">在 Windows 上记录交易、回放行情，回到挂单前重新做一次选择。</p>
<p align="center">
  <a href="https://github.com/imyum/trading-lab/releases/latest"><strong>下载 Windows x64 版</strong></a>
  · <a href="docs/guide.md">使用手册</a>
  · <a href="docs/design.md">产品设计</a>
  · <a href="CHANGELOG.md">更新记录</a>
  · <a href="LICENSE">MIT 许可</a>
</p>

![Trading Lab 新标签页，顶部是交易概览，下方是常用工具。画面使用虚构档案。](docs/images/workbench.png)

Trading Lab 是一款本地交易日志与决策训练工具，面向手动回测 USDT 本位线性合约的用户。你可以从一次亏损回到原始订单，核对成交与成本，再隐藏结果，检验自己能否在相同条件下做出一致的选择。无需交易所账户，钱包和成交均为模拟记录，应用不会向交易所下单。

## 第一次使用

1. 在 [GitHub Releases](https://github.com/imyum/trading-lab/releases/latest) 下载 `TradingLab-Setup-<版本>-x64.exe` 并安装。安装包已包含运行环境，无需另装 Python 或 Node.js。
2. 从右上角 **… → 偏好设置** 核对时区、手续费和滑点。按 <kbd>Ctrl</kbd> + <kbd>K</kbd> 搜索 **钱包记录**，进入 **风险阶梯** 确认初始余额。保存第一笔订单或资金流水后，初始余额会锁定。
3. 打开 **订单管理 → 新增订单**。手填一笔订单，或[粘贴 TradingView 截图](docs/guide.md#从-tradingview-截图补录订单)并核对识别结果。打开已保存的订单即可回放行情、写复盘笔记。

> [!IMPORTANT]
> 升级或换机前，请退出应用并[备份整个档案](docs/guide.md#数据与备份)。默认目录为 `%LOCALAPPDATA%\TradingLab\data`。分析 CSV 不包含截图、钱包、日记和训练记录。

## 一笔交易可以怎样复盘

| 想弄清的问题 | 从这里开始 |
| --- | --- |
| 这次回撤由哪些交易造成？ | 在 [回撤&成本](docs/guide.md#统计口径) 选中峰谷区间，逐笔核对净收益、手续费、滑点与余额。 |
| 提前认亏少亏了多少，哪些订单后来先到止盈？ | 在 [入场研究](docs/guide.md#入场研究) 对照原计划，把离场结果与挂单前特征分开看。冻结候选后，在后段行情检验。 |
| 同一风险档位反复进入了几次？ | 在 [阶梯履历](docs/guide.md#阶梯履历) 点选轨迹，展开该段结算，核对触发升降的订单和当时的规则。 |
| 价格先向有利方向走了多少，为什么最后没盈利？ | 从 [行情回放](docs/guide.md#行情覆盖与估算限制) 筛出达到浮盈门槛的订单，在四周期图上逐分钟回看。 |
| 看到相似的盘面，我还会做同样的选择吗？ | 用 [八次选择](docs/training.md#八次选择) 隐去日期、价格和原单结果，锁定答案后再对照笔记。 |
| 一条限制交易次数的规则，换一段行情还有效吗？ | 先用 **规则实验** 筛选旧订单，再去 [策略研究](docs/training.md#策略研究) 冻结条件，在后续行情独立检验。 |

<details>
<summary>查看示例 · 两笔走势相近、挂单方向相反的模拟订单</summary>

![同一相对价格刻度下的两段合成行情，左侧挂空、右侧挂多](docs/images/decision-compare.png)

两张图都停在挂单前。先找出当时就能看到的差异，再展开原笔记和结果。图中使用虚构订单和合成行情。

</details>

## 本地数据与更新

订单、钱包、截图、日记和研究记录保存在本机，档案未经加密。断网时仍可录单、查看统计和回放已缓存的行情。应用按需从 OKX 获取公开行情，手动同步自选表时访问 TradingView。详见[数据与联网范围](docs/design.md#数据与联网范围)。

安装版默认每次启动检查一次 GitHub Releases。发现新版本后在后台下载，点击 **重启更新** 才会安装。可在 **偏好设置 → 软件更新** 关闭自动检查，或[手动检查与安装](docs/guide.md#安装与更新)。

## 文档与参与

| 读者 | 推荐阅读 |
| --- | --- |
| 初次使用 | [使用手册](docs/guide.md) · [新标签页和快捷键](docs/guide.md#新标签页) · [备份与换机](docs/guide.md#数据与备份) |
| 复盘与研究 | [统计口径](docs/guide.md#统计口径) · [决策训练与策略研究](docs/training.md) · [截图识别与验证](docs/trade-image.md) |
| 开发与维护 | [产品设计](docs/design.md) · [从源码运行、测试与贡献](CONTRIBUTING.md) · [更新记录](CHANGELOG.md) |

欢迎[报告问题或提出建议](https://github.com/imyum/trading-lab/issues/new/choose)。请使用虚构样例，避免在公开讨论中附上个人档案或真实订单截图。

本项目采用 [MIT 许可证](LICENSE)。随项目分发的组件保留各自的许可与版权声明，详见[第三方声明](THIRD_PARTY.md)。
