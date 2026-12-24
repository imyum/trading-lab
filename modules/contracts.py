"""Local OKX USDT perpetual watchlist. No network access on startup."""
from http.client import HTTPException
import json
import re
from urllib.request import Request, urlopen

from .storage import atomic_write

GROUPS = {
    "加密": "BTC ETH SOL BNB ARB SUI",
    "大宗": "XAU XAG",
    "美股": "SPY QQQ",
    "其他": "",
}
DEFAULT = {code: group for group, codes in GROUPS.items() for code in codes.split()}


def watchlist_url(list_id):
    if not re.fullmatch(r"[1-9][0-9]{0,18}", str(list_id)):
        raise ValueError("自选表编号无效")
    return f"https://cn.tradingview.com/watchlists/{list_id}/"


def watchlist_id(url):
    # Rebuild the actual request on a fixed host. Never fetch a user-provided URL.
    pattern = (r"https://(?:(?:www|[a-z]{2}(?:-[a-z]{2})?)\.)?tradingview\.com/"
               r"watchlists/([1-9][0-9]{0,18})/?(?:[?#][^\s]*)?")
    match = re.fullmatch(pattern, url.strip(), re.I | re.ASCII) if isinstance(url, str) else None
    if not match:
        raise ValueError("请粘贴 TradingView 自选表分享链接，路径应为 /watchlists/编号/")
    return int(match[1])


def valid_group(group):
    return (isinstance(group, str) and 0 < len(group) <= 120 and group != "全部"
            and group == group.strip() and not re.search(r"[\x00-\x1f\x7f\ud800-\udfff]", group))


def base_code(symbol):
    match = re.fullmatch(r"(?:OKX:)?([A-Z0-9]{1,32})(?:USDT\.P|-USDT-SWAP)", symbol.strip().upper())
    return match[1] if match else None


def protected_codes(trades):
    # Old manually entered shorthand should protect a contract without linking spot prices.
    codes = {"BTC"}
    for trade in trades:
        symbol = trade.inputs.symbol.strip().upper().removeprefix("OKX:")
        codes.add(base_code(symbol) or symbol.removesuffix("USDT"))
    return codes


def instrument(symbol, contracts):
    base = base_code(symbol)
    return f"{base}-USDT-SWAP" if base in contracts else None


def registry(root):
    path = root / "contracts.json"
    if not path.exists():
        return DEFAULT.copy(), set(), None
    data = json.loads(path.read_text("utf-8"))
    if not isinstance(data, dict):
        raise ValueError("合约列表格式异常，请检查 contracts.json")
    list_id = data.get("watchlistId")
    if list_id is not None:
        watchlist_url(list_id)
        list_id = int(list_id)
    if "contracts" in data:
        manual = data.get("manual")
        data = data["contracts"]
        if (not isinstance(manual, list) or not isinstance(data, dict)
                or not all(isinstance(k, str) and k in data for k in manual)):
            raise ValueError("本地合约来源记录异常")
        manual = set(manual)
    else:
        # Original flat files held the initial list plus the user's additions.
        manual = data.keys() - DEFAULT.keys()
    if ("BTC" not in data or
            any(not re.fullmatch("[A-Z0-9]{1,32}", k) or not valid_group(v) for k, v in data.items())):
        raise ValueError("合约列表格式异常，请检查 contracts.json")
    return data, manual, list_id


def read_contracts(root):
    return registry(root)[0]


def _save(root, data, manual, list_id):
    payload = dict(contracts=data, manual=sorted(manual), watchlistId=list_id)
    atomic_write(root / "contracts.json", json.dumps(payload, ensure_ascii=False, indent=2).encode())


def change_contracts(root, body, trades, default_symbol):
    data, manual, list_id = registry(root)
    code = body["code"].strip().upper()
    code = base_code(code) or code
    if not re.fullmatch("[A-Z0-9]{1,32}", code):
        raise ValueError("请输入 OKX 标的简称、USDT.P 代码或永续合约 ID")
    if body.get("remove") is True:
        if code in protected_codes(trades) or code == base_code(default_symbol):
            raise ValueError("默认标的或已有订单的合约不能移除")
        data.pop(code, None)
        manual.discard(code)
    else:
        if not valid_group(body["group"]):
            raise ValueError("无效分组")
        if code not in data:
            manual.add(code)
        data[code] = body["group"]
    _save(root, data, manual, list_id)
    return data


def parse_watchlist(page, list_id):
    """Only accept the embedded JSON for this exact shared list, never arbitrary page tickers."""
    for match in re.finditer(r'"list"\s*:\s*(?=\{)', page):
        try:
            obj, _ = json.JSONDecoder().raw_decode(page, match.end())
        except (ValueError, RecursionError):
            continue
        if str(obj.get("id")) != str(list_id) or obj.get("shared") is not True:
            continue
        symbols = obj.get("symbols")
        if not isinstance(symbols, list) or not all(isinstance(s, str) for s in symbols):
            break
        group, incoming, skipped = None, {}, 0
        for item in symbols:
            item = item.strip()
            if item.startswith("###"):
                name = item[3:].strip()
                if name == "全部":
                    name = "全部（分区）"
                if name and not valid_group(name):
                    raise ValueError("自选表分区名称无效，已保留本地列表")
                group = name or None
                continue
            code = base_code(item) if item.upper().startswith("OKX:") else None
            if not code:
                skipped += 1
                continue
            incoming.setdefault(code, group)
        if not incoming:
            raise ValueError("自选表为空或没有 OKX USDT 永续合约，已保留本地列表")
        return incoming, skipped
    raise ValueError("无法读取指定的 TradingView 自选表，请检查分享状态。已保留本地列表")


def fetch_watchlist(list_id):
    request = Request(watchlist_url(list_id), headers={"User-Agent": "TradingLab/2.6.0",
                                              "Accept": "text/html", "Cache-Control": "no-cache"})
    try:
        with urlopen(request, timeout=15) as response:
            content = response.read(4_000_001)
        if len(content) > 4_000_000:
            raise ValueError("自选表页面过大，已保留本地列表")
        return parse_watchlist(content.decode("utf-8"), list_id)
    except (HTTPException, OSError, UnicodeError) as exc:
        raise ValueError("TradingView 连接失败，已保留本地列表。请检查网络和分享状态后重试") from exc


def merge_watchlist(root, trades, incoming, skipped, list_id, default_symbol):
    current, manual, previous_id = registry(root)
    protected = protected_codes(trades) | manual | {base_code(default_symbol)}
    merged = {}
    for code, group in incoming.items():
        # Keep manual classifications and use known groups for unsectioned symbols.
        merged[code] = current[code] if code in manual else group or current.get(code, DEFAULT.get(code, "其他"))
    kept, removed = [], []
    for code, group in current.items():
        if code in merged:
            continue
        if code in protected:
            merged[code] = group
            kept.append(code)
        else:
            removed.append(code)
    added = [k for k in merged if k not in current]
    moved = [k for k in merged if k in current and current[k] != merged[k]]
    if previous_id != list_id or list(merged.items()) != list(current.items()):
        _save(root, merged, manual, list_id)
    return dict(added=added, removed=removed, kept=kept, moved=moved, skipped=skipped, count=len(merged))
