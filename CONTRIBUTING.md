# 参与 Trading Lab

从 `main` 创建分支。每次提交聚焦一个问题，附复现步骤、预期和测试结果。请用虚构数据，勿提交个人档案、账户信息、自选表、日志或发行包。

## 从源码运行

在 Windows x64 安装 Python 3.13 和 Edge WebView2，在项目根目录打开 PowerShell。

```powershell
python -m venv .venv
$py = ".\.venv\Scripts\python.exe"
& $py -m pip install -r requirements.txt
& $py desktop.py --data-dir .\journals\demo
```

客户端通过 pywebview 访问仅监听本机回环地址的 Python 服务。前端位于 `studio/`，随包分发，无需 Node.js 即可运行。档案目录优先使用 `--data-dir`，其次是 `TRADING_LAB_DATA_DIR`，最后使用[默认目录](docs/guide.md#数据与备份)。

## 运行测试

```powershell
$py = ".\.venv\Scripts\python.exe"
& $py -m unittest discover -s tests
node --test (Get-ChildItem .\tests\*.test.js).FullName
Get-ChildItem .\tests\*_fixture.py | ForEach-Object {
    & $py $_.FullName
    if ($LASTEXITCODE) { throw $_.Name }
}
```

算法测试使用 Node.js 20+。界面测试另需 Edge 和可由 Node.js 加载的 `playwright`，默认使用临时档案和合成行情。改计算时提供带预期值的样例。改存储时验证旧档案副本的迁移、重启及失败恢复。

### 在本机核对历史截图

可选运行 `& $py tests/check_trade_images.py --data .\data --limit 250`。报告 `build/ocr/report.json` 含本机订单标识与图片路径，请勿上传。见[识别规则与验证](docs/trade-image.md)。

## 构建与发布（维护者）

1. 在仓库中运行一次 `git config core.hooksPath .githooks`。发布版本须高于远端 `main`。更新 [VERSION](VERSION) 和 [CHANGELOG.md](CHANGELOG.md) 的 `## X.Y.Z` 条目，已发布版本和标签不得重用。
2. 关闭客户端，运行 `.\build-desktop.ps1`。脚本更新 `dist/TradingLab`、Windows x64 压缩包和指向项目 `data/` 的快捷方式。用临时目录测试解压、启动与退出，检查版本、文件清单和隐私数据。
3. 将已审核的发布提交合入 `main`。在该提交上创建标签并原子推送，确认远端分支和标签指向同一提交。

```powershell
$tag = "v" + (Get-Content -Raw VERSION).Trim()
git tag $tag HEAD
git push --atomic origin main "refs/tags/$tag"
```

4. 在 GitHub Release 草稿中附上 ZIP 和 `SHA256SUMS.txt`，核对下载件及校验值后发布，检查 README 下载入口。
