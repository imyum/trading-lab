"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {mkdirSync, mkdtempSync, rmSync, writeFileSync} = require("node:fs");
const path = require("node:path");
const {tmpdir} = require("node:os");
const {journalPath} = require("../desktop/service.cjs");

test("installed restarts find the existing journal, without silently creating an empty one", t => {
    const root = mkdtempSync(path.join(tmpdir(), "trading-lab-config-"));
    t.after(() => rmSync(root, {recursive:true, force:true}));
    const env = {LOCALAPPDATA:root};
    const config = path.join(root, "TradingLab", "journal.json");
    const dataDir = path.join(root, "复盘 data");
    mkdirSync(path.dirname(config));
    assert.equal(journalPath([], env, true), undefined);
    writeFileSync(config, "{");
    assert.throws(() => journalPath([], env, true), /无法读取/);
    writeFileSync(config, "\uFEFF" + JSON.stringify({dataDir}));
    assert.throws(() => journalPath([], env, true), /找不到指定档案/);
    mkdirSync(dataDir);
    writeFileSync(path.join(dataDir, "trades.csv"), "");
    assert.equal(journalPath([], env, true), dataDir);
    assert.equal(journalPath([], env, false), undefined);
    env.TRADING_LAB_DATA_DIR = "env";
    assert.equal(journalPath([], env, true), "env");
    assert.equal(journalPath(["--data-dir","manual"], env, true), "manual");
    assert.throws(() => journalPath(["--data-dir"], env, true), /缺少档案目录/);
});
