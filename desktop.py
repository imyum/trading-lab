"""Windows desktop entry point for the local trading journal."""

import argparse
import ctypes
from hashlib import sha256
import multiprocessing
import os
from pathlib import Path
import sys
import traceback
from threading import Event, Thread
from time import sleep

from modules.server import light_theme, local_server


def guard_diary(window):
    # WebView2 dispatches scripts on the window thread. Return from FormClosing
    # before waiting for the editor to finish writing its last changes.
    checking, ready = Event(), Event()

    def finish():
        try:
            while True:
                state = window.run_js("window.workbenchClose?.() ?? window.diaryClose?.() ?? 'ready'")
                if state != "saving":
                    break
                sleep(.08)
            if state == "failed":
                return
            ready.set()
            window.destroy()
        finally:
            checking.clear()

    def closing():
        if ready.is_set() or not window.events.loaded.is_set():
            return True
        if not checking.is_set():
            checking.set()
            Thread(target=finish, daemon=True).start()
        return False

    window.events.closing += closing


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", default=os.environ.get("TRADING_LAB_DATA_DIR"))
    args = parser.parse_args()
    local = Path(os.environ["LOCALAPPDATA"]) / "TradingLab"
    data = Path(args.data_dir).resolve() if args.data_dir else local / "data"
    os.environ["TRADING_LAB_DATA_DIR"] = str(data)
    local.mkdir(parents=True, exist_ok=True)
    assets = Path(__file__).resolve().parent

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

        webview.settings["ALLOW_DOWNLOADS"] = True
        with local_server(data) as url:
            window = webview.create_window("Trading Lab  ·  交易研究室", url, text_select=True,
                                           width=1520, height=960, min_size=(940, 640),
                                           background_color="#f6f6f6" if light_theme(data) else "#121212")
            guard_diary(window)
            webview.start(gui="edgechromium", private_mode=False,
                          icon=str(assets / "studio" / "trading-lab.ico"),
                          storage_path=str(local / "WebView2"))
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
