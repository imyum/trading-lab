# 参与 Trading Lab

[项目首页](README.md) · [产品设计](docs/design.md) · [运行测试](#运行测试) · [构建与发布](#构建与发布维护者)

欢迎改进使用手册、提交可复现的错误、补充测试或贡献代码。第一次接触项目，建议先读[功能地图](docs/design.md#功能地图)，找到问题所在的页面以及它依赖的数据。

## 报告问题

在 [Issues](https://github.com/imyum/trading-lab/issues) 搜索已有讨论，再用[问题反馈或功能建议模板](https://github.com/imyum/trading-lab/issues/new/choose)提交。说明版本、操作步骤、预期和实际结果。遇到计算差异时，一笔带时区、初始风险和费率的虚构订单通常最有帮助。

**请使用虚构数据。** 公开仓库中的附件和评论也会对外可见。请勿上传个人档案、交易截图、钱包、日记、公开自选表链接、访问令牌或含用户名和本机路径的日志。

## 从源码运行

在 Windows x64 准备 Git、Python 3.13、Node.js 22.12 或更高版本。界面回归还需要 Microsoft Edge。用 PowerShell 克隆仓库，计划发起拉取请求时可将克隆地址换成自己的分支仓库。

```powershell
git clone https://github.com/imyum/trading-lab.git
Set-Location trading-lab
python -m venv .venv
$py = ".\.venv\Scripts\python.exe"
& $py -m pip install -r requirements.txt
npm.cmd ci
.\node_modules\.bin\install-electron.cmd
```

第一次运行使用独立的演示档案。以下命令在仓库同级创建 `TradingLab-Temp`，可根据磁盘位置改用其他专用目录。

```powershell
$demo = Join-Path (Split-Path -Parent (Get-Location).Path) "TradingLab-Temp\demo\data"
npm.cmd start -- --data-dir "$demo"
```

启动后应先看到开屏，再进入新标签页。切勿省略演示路径来测试迁移或删除操作，未指定路径时源码版也可能打开默认档案。行情缓存位于档案的同级目录，隔离演示数据时请一并隔离其父目录。

## 项目结构

Electron 管理窗口和应用生命周期，Python 服务处理订单、计算和本机存储。桌面端启动服务时为当前档案取得互斥锁，在随机回环端口装载页面。退出时先检查未保存的工作，再关闭服务。无需自行启动常驻服务器。

| 关注点 | 代码入口 |
| --- | --- |
| 窗口、服务启动、预加载桥 | [desktop/main.cjs](desktop/main.cjs) · [desktop/service.cjs](desktop/service.cjs) · [desktop/preload.cjs](desktop/preload.cjs) |
| 标签会话、安装版更新 | [desktop/session.cjs](desktop/session.cjs) · [desktop/updates.cjs](desktop/updates.cjs) |
| 档案互斥、HTTP 路由与资源白名单 | [service.py](service.py) · [modules/server.py](modules/server.py) |
| 订单、费用、持久化、模拟钱包 | [orders.py](modules/orders.py) · [calculations.py](modules/calculations.py) · [storage.py](modules/storage.py) · [wallet.py](modules/wallet.py) |
| 分钟线、开屏小时线和合约列表 | [market.py](modules/market.py) · [splash_market.py](modules/splash_market.py) · [contracts.py](modules/contracts.py) |
| 页面入口、订单和复盘 | [index.html](studio/index.html) · [app.js](studio/app.js) · [charts.js](studio/charts.js) |
| 桌面标签、首页和偏好设置 | [desktop.js](studio/desktop.js) · [launcher.js](studio/launcher.js) · [layout.js](studio/layout.js) · [overview.js](studio/overview.js) · [preferences.js](studio/preferences.js) |
| 共用控件、表格和弹窗 | [controls.js](studio/controls.js) · [workspace.js](studio/workspace.js) · [dialogs.js](studio/dialogs.js) |
| 统计、训练与策略检验 | [analytics.js](studio/analytics.js) · [optimizer.js](studio/optimizer.js) · [research.js](studio/research.js) · [research.py](modules/research.py) · [strategies.py](modules/strategies.py) |
| 首触、离场归因与独立检验 | [entry_study.py](modules/entry_study.py) · [entry_path.py](modules/entry_path.py) · [entry_features.py](modules/entry_features.py) · [entry_fit.py](modules/entry_fit.py) · [entry.js](studio/entry.js) · [entry-report.js](studio/entry-report.js) |
| 风险档位履历 | [ladder.py](modules/ladder.py) · [ladder.js](studio/ladder.js) |

新增前端资源时同步更新服务端白名单。窗口功能通过预加载桥提供有限能力，保留渲染进程隔离。新联网功能需在[数据与联网范围](docs/design.md#数据与联网范围)写清服务、请求内容和失败行为。

## 运行测试

小改动只运行相关用例。同一批改动合并检查一次，在项目根目录按范围选一条命令。默认不启动 Electron，也不生成截图。

| 范围 | PowerShell 命令 |
| --- | --- |
| 基础检查（Node.js 和 Python） | `npm.cmd run verify` |
| 基础检查与指定页面的无头 Edge 回归 | `npm.cmd run verify -- --web research wallet ui` |
| 基础检查与全部六组无头 Edge 回归 | `npm.cmd run verify -- --web` |

可选页面组为 `contracts`、`optimizer`、`research`、`wallet`、`entry`、`ui`。`entry` 包括入场研究、阶梯履历和新增概览卡。以上命令在仓库同级的 `TradingLab-Temp` 建立独立临时目录，使用虚构档案，结束后清理。可用 `TL_TEMP_DIR` 指定其他父目录。

以下单项命令用于开发和排查。仅在需要验证桌面窗口、启动或会话恢复时运行 `smoke`，准备打包时留到解包版验证。

| 范围 | PowerShell 命令 |
| --- | --- |
| 全部 Node.js 单元测试 | `npm.cmd test` |
| 文档相对链接、图片与章节锚点 | `node --test tests/docs.test.js` |
| 单独验证桌面更新 | `node --test tests/updates.test.js` |
| 全部 Python 单元测试 | `& .\.venv\Scripts\python.exe -m unittest discover -s tests` |
| 单独验证小时线缓存 | `& .\.venv\Scripts\python.exe -m unittest discover -s tests -p test_splash_market.py` |
| 训练页面和合成行情 | `& .\.venv\Scripts\python.exe tests/research_fixture.py` |
| Electron 启动、交互与重启 | `npm.cmd run smoke` |

直接运行单项测试时可先把当前 PowerShell 的 `TEMP`、`TMP` 和 `TMPDIR` 设为已有的专用临时目录。Electron 冒烟测试可使用下列环境变量，验证后从当前会话中移除覆盖值。

| 变量 | 用途 |
| --- | --- |
| `TL_EXE` | 指定已打包的客户端可执行文件，缺省从源码启动 |
| `TL_SHOTS` | 指定截图输出目录。设置后默认只保留更新、下跌开屏和失败现场的截图 |
| `TL_CAPTURE` | 配合 `TL_SHOTS` 指定截图名称，多个名称用逗号分开，如 `updates,splash-falling` |
| `TL_LIVE=1` | 额外要求首次开屏在自动进入前取得实际的 OKX 行情。常规回归允许离线回退 |

### 在本机核对历史截图

可选工具 [check_trade_images.py](tests/check_trade_images.py) 只读原始图片与订单，输出含订单标识和图片路径的本机报告。请显式指定测试档案和仓库外的报告位置，切勿提交报告。评估方法见[识别规则与验证](docs/trade-image.md)。

```powershell
& .\.venv\Scripts\python.exe tests/check_trade_images.py --data "$demo" --limit 250 --report (Join-Path (Split-Path -Parent $demo) "ocr-report.json")
```

## 提交拉取请求

从最新的 `main` 创建工作分支。每个拉取请求聚焦一个问题，写明改动目的、复现方式和执行过的测试。普通贡献无需修改发布版本号。

- 修改计算时对照[统计口径](docs/guide.md#统计口径)，补一组带明确预期值的案例。逐笔金额用 `Decimal`，复现历史订单时取订单保存的费率。
- 修改训练或策略时检查时间边界。用于判断的行情必须在当时可见。说明缺线、未成交和同分钟触及多个价位时的处理。
- 修改存储时使用独立副本验证迁移、重启、写入失败与恢复。不要把测试档案放进程序安装目录。
- 按[新标签页的功能接入规则](docs/design.md#新标签页的功能接入规则)核对新增功能页在菜单设置中可选、在抽屉和搜索中可打开。检查新旧功能中适合概览的指标是否都有可选卡片，并验证原有布局得以保留。
- 修改界面时检查深浅主题、常用及窄窗口尺寸和键盘操作。仅在需要说明变化时附虚构数据的局部截图。
- 提交前运行 `git diff --cached --check` 和 `git diff --cached --stat`，逐项检查待提交文件，确认没有带入个人数据、临时目录或构建产物。

## 构建与发布（维护者）

### 版本策略

每次完成一批更新，统一升一次版本。提交到 GitHub 和发布正式版分开处理。

| 维护者指令 | 版本示例 | GitHub 操作 |
| --- | --- | --- |
| 日常更新，包括新增功能、修复和界面调整 | `3.1.0 → 3.1.1 → 3.1.2` | 每批交付后提交并推送 `main`，不打版本标签，不创建 Release |
| 明确要求发布正式版或创建 GitHub Release | `3.1.2 → 3.2.0` | 次版本加一，补丁归零。推送 `main` 和同提交的新标签，上传附件并发布 |

“提交”“推送”“上传代码”均按日常更新处理。即使新增独立功能，也等到明确要求发布时才升次版本。只有明确指定升主版本时才进入下一代（如 `4.0.0`）。讨论、未完成的中间修改和本地试打包无需单独升版。已安装的应用继续通过 GitHub 正式版检查更新。

首次在仓库中运行 `git config core.hooksPath .githooks`，启用[推送检查](.githooks/pre-push)。每次交付同步 [VERSION](VERSION)、[package.json](package.json) 和[锁文件](package-lock.json) 顶层与根包的版本，在 [CHANGELOG.md](CHANGELOG.md) 添加相应的 `## X.Y.Z` 条目。按范围完成一次[测试](#运行测试)和提交清单检查。版本须高于远端 `main`。

### 日常推送

审核暂存内容，执行 `git commit` 和 `git push origin main`，确认推送成功即完成。需要本机安装时仍可独立打包。若远端有新提交，先整合并重新核对版本。推送失败应保留本地提交，修复后重试，勿强推或重复升版。

### 正式发布

1. 汇总上次正式版以来的改动，确认新版本标签未被使用。若上一次发布中断，先核对已有提交、标签和草稿，在同一版本上续传，勿覆盖已发布的标签。
2. 已通过的同批检查无需重复。运行 `npm.cmd run dist`，在 `release/<版本号>/` 生成解包客户端、NSIS 安装程序和更新元数据。仅需解包客户端时可运行 `npm.cmd run pack`。两条命令都不会上传文件。
3. 用 `TL_EXE` 指向解包目录中的 `TradingLab.exe`，在独立档案中运行一次 `npm.cmd run smoke`（首次启动和一次重启）。核对程序版本、资源清单和隐私数据。检查代码签名状态，如未签名需在发布说明中注明。确认 `latest.yml` 中的版本、文件名、大小和 SHA-512 与安装包一致。本机安装后只核对版本、档案路径与启动入口，不重复运行桌面测试。
4. 在已审核的发布提交上创建标签并原子推送。以下命令在本地 `main` 分支执行。

   ```powershell
   $tag = "v" + (Get-Content -Raw VERSION).Trim()
   git tag $tag main
   git push --atomic origin main "refs/tags/$tag"
   ```

5. 确认远端分支和标签指向同一提交。在相应的 GitHub Release 草稿中上传同一次构建的安装程序、`.exe.blockmap`、`latest.yml` 和为这些文件生成的 `SHA256SUMS.txt`。根据上传结果确认四个附件均已成功上传，发布为正式版本。上传后不再下载附件复验。
6. 清理本次的临时档案、构建中间文件和重复截图。保留仍在使用的客户端、档案、历史行情和备份。
