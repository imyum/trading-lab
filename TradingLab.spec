from PyInstaller.utils.hooks import collect_data_files, copy_metadata

assets = [
    ("app.py", "."),
    ("components", "components"),
    (".streamlit/config.toml", ".streamlit"),
]
assets += collect_data_files("streamlit") + copy_metadata("streamlit", recursive=True)

a = Analysis(
    ["desktop.py"], datas=assets,
    hiddenimports=["modules.calculations", "modules.charts", "modules.orders",
                   "modules.statistics", "modules.storage", "pandas", "jinja2",
                   "streamlit.runtime.scriptrunner.magic_funcs"],
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="TradingLab",
          console=False, upx=False, icon="components/trading-lab.ico")
coll = COLLECT(exe, a.binaries, a.datas, name="TradingLab", upx=False)
