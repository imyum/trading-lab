"""Windows desktop entry point for the local trading journal."""

import argparse
import asyncio
from concurrent.futures import Future
import ctypes
from hashlib import sha256
import multiprocessing
import os
from pathlib import Path
import socket
import sys
from threading import Thread
import traceback


def serve(assets, ready):
    async def run():
        from streamlit.web import bootstrap
        from streamlit.web.server import server
        from launch import WindowsStaticAssets

        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        bootstrap.load_config_options({
            "global.developmentMode": False, "server.headless": True,
            "server.address": "127.0.0.1", "server.port": port,
            "server.fileWatcherType": "none", "server.useStarlette": False,
            "browser.gatherUsageStats": False,
        })
        server.StaticFileHandler = WindowsStaticAssets
        app = server.Server(str(assets / "app.py"), False)
        await app.start()
        ready.set_result((port, asyncio.get_running_loop(), app))
        await app.stopped

    try:
        asyncio.run(run())
    except BaseException as exc:
        if not ready.done():
            ready.set_exception(RuntimeError(str(exc) or type(exc).__name__))
        else:
            raise


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", default=os.environ.get("TRADING_LAB_DATA_DIR"))
    args = parser.parse_args()
    local = Path(os.environ["LOCALAPPDATA"]) / "TradingLab"
    data = Path(args.data_dir).resolve() if args.data_dir else local / "data"
    os.environ["TRADING_LAB_DATA_DIR"] = str(data)
    local.mkdir(parents=True, exist_ok=True)
    assets = Path(__file__).resolve().parent
    os.chdir(assets)  # Streamlit reads the bundled .streamlit/config.toml from cwd.

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateMutexW.restype = ctypes.c_void_p
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    key = sha256(os.path.normcase(str(data)).encode()).hexdigest()
    handle = kernel.CreateMutexW(None, False, "Local\\TradingLab-" + key)
    if not handle:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        if ctypes.get_last_error() == 183:  # ERROR_ALREADY_EXISTS
            ctypes.windll.user32.MessageBoxW(None, "此订单库已在桌面版中打开。", "Trading Lab", 64)
            return
        import webview

        ready = Future()
        worker = Thread(target=serve, args=(assets, ready), daemon=True)
        worker.start()
        port, loop, app = ready.result(timeout=90)
        try:
            webview.create_window("Trading Lab", f"http://127.0.0.1:{port}/",
                                  width=1440, height=900, min_size=(800, 540))
            webview.start(gui="edgechromium", private_mode=False,
                          icon=str(assets / "components" / "trading-lab.ico"),
                          storage_path=str(local / "WebView2"))
        finally:
            loop.call_soon_threadsafe(app.stop)
            worker.join(timeout=15)
    finally:
        kernel.CloseHandle(handle)


if __name__ == "__main__":
    multiprocessing.freeze_support()
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = sys.stdout
    try:
        main()
    except Exception:
        ctypes.windll.user32.MessageBoxW(None, traceback.format_exc(), "Trading Lab 启动失败", 16)
        sys.exit(1)
