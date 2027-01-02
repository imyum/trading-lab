"""Small transactional sidecar for private experiments, separate from the order journal."""
from contextlib import closing, contextmanager
from datetime import datetime, timezone
import json
import sqlite3
from uuid import uuid4
import zlib


def packed(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"), default=str, allow_nan=False)


def summary(kind, data):
    common = {k: data[k] for k in ("inst", "zone", "title", "order", "time") if k in data}
    if kind == "entry-report":
        return dict(**common, start=data["start"], end=data["end"], n=data["main"]["n"],
                    netR=data["main"]["netR"], repeated=data["repeated"], fingerprint=data["fingerprint"])
    if kind == "practice":
        return dict(**common, done=len(data["answers"]), size=len(data["cards"]), closed=data["closed"])
    if kind == "shadow":
        return dict(**common, day=data["day"], closed=data["closed"], done=len(data["observations"]), cursor=data["cursor"],
                    started=data.get("started"), budget=data.get("budget",6))
    if kind == "report":
        main = data["main"]
        return dict(**common, n=main["n"], total=main["total"], start=data["start"], end=data["end"],
                    rule=data["rule"], verdict=data["verdict"], repeated=data["repeated"])
    return data


class ResearchStore:
    def __init__(self, root):
        self.path = root / "research.sqlite3"

    @contextmanager
    def connect(self):
        try:
            with closing(sqlite3.connect(self.path, timeout=4)) as conn, conn:
                conn.execute("PRAGMA foreign_keys=ON")
                version = conn.execute("PRAGMA user_version").fetchone()[0]
                if version == 0:
                    conn.execute("""CREATE TABLE IF NOT EXISTS studies(
                        id TEXT PRIMARY KEY, kind TEXT NOT NULL, rev INTEGER NOT NULL, updated INTEGER NOT NULL,
                        payload TEXT NOT NULL, summary TEXT NOT NULL)""")
                    conn.execute("PRAGMA user_version=1")
                elif version != 1:
                    raise ValueError("研究档案由其他版本创建，请使用兼容的客户端。")
                # Advancing a replay should never rewrite the frozen day and training set.
                conn.execute("""CREATE TABLE IF NOT EXISTS frozen(
                    id TEXT PRIMARY KEY REFERENCES studies(id) ON DELETE CASCADE, payload TEXT NOT NULL)""")
                yield conn
        except (sqlite3.Error, json.JSONDecodeError, zlib.error) as exc:
            raise ValueError("研究档案暂时无法读写，请检查 research.sqlite3 和磁盘状态。原订单不受影响。") from exc

    @staticmethod
    def unpack(row):
        uid, kind, rev, updated, payload = row
        return dict(**json.loads(payload), id=uid, kind=kind, rev=rev, updated=updated)

    def index(self, kind=None):
        if not self.path.exists():
            return []
        sql = "SELECT id,kind,rev,updated,summary FROM studies WHERE kind = ?" if kind else (
              "SELECT id,kind,rev,updated,summary FROM studies WHERE kind != 'marks'")
        with self.connect() as db:
            return [self.unpack(row) for row in db.execute(sql + " ORDER BY updated DESC, rowid DESC", (kind,) if kind else ())]

    def read(self, uid, kind=None, *, optional=False):
        if not isinstance(uid, str) or not uid:
            raise ValueError("缺少研究记录编号。")
        if not self.path.exists():
            row = None
        else:
            with self.connect() as db:
                row = db.execute("SELECT id,kind,rev,updated,payload FROM studies WHERE id=?", (uid,)).fetchone()
                if row is not None and (not kind or kind == row[1]):
                    item = self.unpack(row)
                    if item.pop("_sealed", False):
                        frozen = db.execute("SELECT payload FROM frozen WHERE id=?", (uid,)).fetchone()
                        if frozen is None:
                            raise ValueError("缺少本轮封存的原始记录，请从备份恢复研究档案。")
                        raw = frozen[0]
                        item.update(json.loads(zlib.decompress(raw) if isinstance(raw,bytes) else raw))
                    return item
        if row is None and optional:
            return None
        raise ValueError("研究记录不存在，请刷新。")

    def put(self, kind, data, uid=None, rev=0):
        uid = uid or uuid4().hex
        stamp = int(datetime.now(timezone.utc).timestamp() * 1000)
        payload = {k: v for k, v in data.items() if k not in ("id", "kind", "rev", "updated")}
        mutable = dict(payload)
        keys = {"practice": ("cards",), "shadow": ("bank", "bars"), "report": ("trace",),
                "entry-report": ("trace", "evidence", "main")}.get(kind, ())
        frozen = {k: mutable.pop(k) for k in keys if k in mutable}
        if frozen:
            mutable["_sealed"] = True
        values = (rev + 1, stamp, packed(mutable), packed(summary(kind, payload)), uid, kind)
        with self.connect() as db:
            if rev:
                ok = db.execute("UPDATE studies SET rev=?,updated=?,payload=?,summary=? WHERE id=? AND kind=? AND rev=?",
                                (*values, rev)).rowcount
            else:
                ok = db.execute("INSERT OR IGNORE INTO studies(rev,updated,payload,summary,id,kind) VALUES(?,?,?,?,?,?)",
                                values).rowcount
            if not ok:
                raise ValueError("记录已被更新，请重新打开后再保存。")
            if frozen:
                if not rev or not db.execute("SELECT 1 FROM frozen WHERE id=?", (uid,)).fetchone():
                    db.execute("INSERT INTO frozen(id,payload) VALUES(?,?)", (uid, zlib.compress(packed(frozen).encode(), 3)))
        return dict(**payload, id=uid, rev=rev + 1, updated=stamp, kind=kind)

    def remove(self, uid, rev):
        with self.connect() as db:
            ok = db.execute("DELETE FROM studies WHERE id=? AND rev=? AND kind IN ('decision','practice','shadow')",
                            (uid, rev)).rowcount
            if not ok:
                raise ValueError("记录已变化或属于不可删除的实验版本。请刷新后再试。")
        return dict(removed=True)
