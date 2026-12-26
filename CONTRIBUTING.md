# 参与 Trading Lab

使用 [问题反馈](https://github.com/imyum/trading-lab/issues/new/choose) 提交可复现的错误或功能建议。先搜索已有讨论，说明版本、使用入口、操作步骤、预期和实际结果。请用虚构订单复现，移除账户信息、个人路径、真实截图、自选表链接和日记内容。

提交改动时请从 main 新建分支。一次合并请求解决一个问题，附验证步骤和相关测试。涉及金额或时间口径的修改，请给出带预期值的最小样例。涉及存储格式的修改，请测试旧数据、重复启动和失败恢复。界面截图请使用临时订单库。


## 从源码运行

在 Windows x64 上使用 64 位 Python 3.13，在仓库根目录打开 PowerShell。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-desktop.txt
.\.venv\Scripts\python.exe desktop.py --data-dir .\data
```

桌面版通过 pywebview 打开本地工作台，Python 服务仅监听回环地址，关闭窗口后停止。前端资源随仓库提供，运行桌面版无需安装 Node.js。指定 `--data-dir .\data` 会使用项目目录中的档案，省略该参数时默认使用桌面版的数据目录。环境变量 `TRADING_LAB_DATA_DIR` 可为两个入口指定数据位置。

## 代码结构

| 路径 | 职责 |
| --- | --- |
| [desktop.py](desktop.py)、[modules/server.py](modules/server.py) | 桌面窗口、档案互斥、本地 HTTP 服务与数据快照 |
| [modules/orders.py](modules/orders.py)、[modules/calculations.py](modules/calculations.py)、[modules/storage.py](modules/storage.py) | 订单校验、Decimal 盈亏计算、文件持久化与备份 |
| [modules/wallet.py](modules/wallet.py)、[modules/market.py](modules/market.py)、[modules/diary.py](modules/diary.py) | 钱包流水与档位回放、行情缓存、图文日记 |
| [studio/](studio/) | 桌面工作台、SVG 图表、分组统计、规则实验与行情回放 |
| [app.py](app.py)、[components/](components/) | 经典版 Streamlit 页面与浏览器组件 |
| [tests/](tests/) | Python 单元与集成测试、Node.js 测试和 Edge 界面测试 |

## 运行测试

Python 测试使用项目虚拟环境。前端算法测试需要 Node.js，建议使用 Node.js 20 或更高版本。

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
node --test tests/studio.test.js tests/dates.test.js tests/trade_image.test.js tests/optimizer.test.js
```

若已安装 Microsoft Edge 且 Node.js 可以加载 `playwright`，还可运行以下四套界面测试。无参数运行时使用临时生成的订单样本。

```powershell
.\.venv\Scripts\python.exe tests/ui_fixture.py
.\.venv\Scripts\python.exe tests/wallet_fixture.py
.\.venv\Scripts\python.exe tests/contracts_fixture.py
.\.venv\Scripts\python.exe tests/optimizer_fixture.py
```

## 构建与发布（维护者）

[构建脚本](build-desktop.ps1) 会安装依赖并调用 PyInstaller，在 `dist/` 生成程序目录和 ZIP，并在项目根目录生成指向项目 `data/` 的快捷方式。

```powershell
.\build-desktop.ps1
```

版本号由 [VERSION](VERSION) 统一管理。克隆后运行一次 `git config core.hooksPath .githooks` 启用发布检查。每次发布前递增版本号，在 [CHANGELOG.md](CHANGELOG.md) 中添加同名版本小节，完成测试并核对提交清单，排除订单、截图、设置、备份和构建产物。

在 `main` 分支提交后创建新标签，将主分支与指向同一提交的标签原子推送。已发布的版本号和标签不得重用。

```powershell
$tag = "v" + (Get-Content -Raw VERSION).Trim()
git tag $tag HEAD
git push --atomic origin main "refs/tags/$tag"
```
