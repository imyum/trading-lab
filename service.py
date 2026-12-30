"""Private Trading Lab service. Electron owns the lifetime of the stdin pipe."""

import argparse
from contextlib import contextmanager, ExitStack
import ctypes
from ctypes import wintypes
from hashlib import sha256
import json
import os
from pathlib import Path
import sys

from modules.server import light_theme, local_server


@contextmanager
def journal_lock(data):
    # Match the 2.12 desktop client before Storage can create or migrate files.
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateMutexW.argtypes = [wintypes.LPVOID, wintypes.BOOL, wintypes.LPCWSTR]
    kernel.CreateMutexW.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    key = sha256(os.path.normcase(str(data)).encode()).hexdigest()
    handle = kernel.CreateMutexW(None, False, "Local\\TradingLab-" + key)
    if not handle:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        if ctypes.get_last_error() == 183:  # ERROR_ALREADY_EXISTS
            raise RuntimeError("此订单库已在桌面版中打开。请先关闭原窗口，再试一次。")
        yield
    finally:
        kernel.CloseHandle(handle)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", default=os.environ.get("TRADING_LAB_DATA_DIR"))
    args = parser.parse_args()
    with ExitStack() as stack:
        try:
            root = Path(args.data_dir) if args.data_dir else Path(os.environ["LOCALAPPDATA"]) / "TradingLab" / "data"
            data = root.resolve()
            stack.enter_context(journal_lock(data))
            url = stack.enter_context(local_server(data))
            light = light_theme(data)
        except Exception as error:
            print(json.dumps({"error": str(error)}), flush=True)
            return 1

        print(json.dumps({"url": url, "light": light}), flush=True)
        # Both a normal window close and an unexpected parent exit produce EOF.
        while sys.stdin.buffer.read(4096):
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
