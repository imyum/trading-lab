from pathlib import Path
from PyInstaller.utils.hooks import collect_data_files, copy_metadata
from PyInstaller.utils.win32.versioninfo import (
    FixedFileInfo, StringFileInfo, StringStruct, StringTable, VarFileInfo, VarStruct, VSVersionInfo,
)

version = (Path(SPECPATH) / "VERSION").read_text(encoding="ascii").strip()
parts = tuple(map(int, version.split("."))) + (0,)
windows_version = VSVersionInfo(
    ffi=FixedFileInfo(filevers=parts, prodvers=parts, fileType=1),
    kids=[
        StringFileInfo([StringTable("040904B0", [
            StringStruct("ProductName", "Trading Lab"),
            StringStruct("FileDescription", "Trading Lab"),
            StringStruct("FileVersion", version),
            StringStruct("ProductVersion", version),
        ])]),
        VarFileInfo([VarStruct("Translation", [0x0409, 1200])]),
    ],
)

assets = [
    ("VERSION", "."),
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
          console=False, upx=False, icon="components/trading-lab.ico", version=windows_version)
coll = COLLECT(exe, a.binaries, a.datas, name="TradingLab", upx=False)
