"""Read-only historical screenshot evaluation. Reports contain private local data."""
import argparse
import csv
import json
from decimal import Decimal
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
KEYS = ["symbol", "direction", "entry_price", "stop_loss", "take_profit", "exit_price"]


def compare(row, result):
    actual = {**result["fields"], "exit_price": result.get("exitCandidate")}
    keys = KEYS[:-1] if row["entry_status"] == "挂单未成交" else KEYS
    return {k: bool(actual.get(k)) and (actual[k] == row[k] if k in KEYS[:2] else
                                      bool(row[k]) and Decimal(actual[k]) == Decimal(row[k]))
            for k in keys}


def summarize(items):
    seen = [item["checks"] for item in items if item["checks"]]
    good = sum(all(checks.values()) for checks in seen)
    print(f"{len(items)} rows, {len(seen)} images, {good} exact ({good/max(1,len(seen)):.2%})")
    for key in KEYS:
        print(key, sum(c.get(key, False) for c in seen), "/", sum(key in c for c in seen))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT / "data")
    parser.add_argument("--script", type=Path, default=ROOT / "studio/trade-image.js")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--report", type=Path, default=ROOT / "build/ocr/report.json")
    args = parser.parse_args()
    with (args.data / "trades.csv").open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))[:args.limit]
    contracts = json.loads((args.data / "contracts.json").read_text("utf-8"))["contracts"]
    settings = json.loads((args.data / "settings.json").read_text("utf-8"))
    symbols = sorted({code + "USDT.P" for code in contracts} | set(settings["used_symbols"])
                     | {settings["default_symbol"]} | {row["symbol"] for row in rows})
    folder = (args.data / "screenshots").resolve()
    files = []
    for row in rows:
        photos = json.loads(row["screenshots"] or "[]")
        file = (folder / photos[0]).resolve() if photos else None
        files.append(str(file) if file and file.is_relative_to(folder) and file.is_file() else None)
    process = subprocess.run(["node", str(Path(__file__).with_name("trade_image_batch.cjs")), str(args.script)],
                             input=json.dumps(dict(files=files, symbols=symbols)), encoding="utf8",
                             stdout=subprocess.PIPE, check=True)
    items = []
    for i, (row, file, line) in enumerate(zip(rows, files, process.stdout.splitlines(), strict=True), 1):
        result = json.loads(line)
        items.append(dict(index=i, id=row["id"], file=file, expected={k: row[k] for k in KEYS},
                          result=result, checks=compare(row, result) if result else None))
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf8")
    summarize(items[:250])
    if len(items) > 250:
        summarize(items[250:])
        summarize(items)


if __name__ == "__main__":
    main()
