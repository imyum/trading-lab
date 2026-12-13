"""Independent rich-text journal. Only Quill document inserts are persisted."""
import base64
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import re
from uuid import UUID, uuid4

from .storage import atomic_write, screenshot_png


FORMATS = {
    "bold": (True,), "italic": (True,), "underline": (True,), "strike": (True,),
    "blockquote": (True,), "header": (1, 2, 3, 4, 5, 6),
    "list": ("bullet", "ordered", "checked", "unchecked"),
    "align": ("center", "right", "justify"), "indent": tuple(range(1, 9)),
}


def timestamp(value):
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if not dt.tzinfo:
        raise ValueError("日记时间缺少时区")
    return dt.astimezone(timezone.utc).isoformat(timespec="milliseconds")


def preview(entry):
    text = "".join(op["insert"] if isinstance(op["insert"], str) else " [图片] "
                   for op in entry["body"])
    return {key: value for key, value in entry.items() if key != "body"} | {"text": text}


class Diary:
    def __init__(self, root: Path):
        self.root = root

    def path(self, uid):
        if not isinstance(uid, str) or str(UUID(uid)) != uid:
            raise ValueError("日记编号无效")
        return self.root / (uid + ".json")

    def image_path(self, src):
        if not re.fullmatch(r"diary-image/[a-f0-9]{64}\.png", src):
            raise ValueError("日记图片路径无效")
        return self.root / "images" / src.split("/")[1]

    def photo(self, encoded):
        png = screenshot_png(base64.b64decode(encoded, validate=True))
        src = "diary-image/" + sha256(png).hexdigest() + ".png"
        path = self.image_path(src)
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            atomic_write(path, png)
        return {"src": src}

    def validate(self, body):
        if not isinstance(body, list) or not body:
            raise ValueError("正文无效")
        for op in body:
            if not isinstance(op, dict) or op.keys() - {"insert", "attributes"}:
                raise ValueError("正文格式无效")
            insert = op["insert"]
            if not isinstance(insert, str):
                if not isinstance(insert, dict) or set(insert) != {"image"}:
                    raise ValueError("正文仅支持文字和本地图片")
                if not self.image_path(insert["image"]).is_file():
                    raise ValueError("日记图片不存在")
            attrs = op.get("attributes", {})
            if not isinstance(attrs, dict) or any(
                not any(type(v) is type(x) and v == x for x in FORMATS.get(k, ()))
                for k, v in attrs.items()
            ):
                raise ValueError("不支持的文字样式")

    def read(self, uid):
        raw = self.path(uid).read_bytes()
        entry = json.loads(raw)
        if entry["id"] != uid:
            raise ValueError("日记编号与文件名不符")
        self.validate(entry["body"])
        return entry | {"revision": sha256(raw).hexdigest()}

    def index(self):
        items, errors = [], []
        for path in self.root.glob("*.json"):
            try:
                items.append(preview(self.read(path.stem)))
            except (OSError, ValueError, KeyError, TypeError):
                errors.append(path.name)
        items.sort(key=lambda item: item["updated_at"], reverse=True)
        return {"items": items, "errors": errors}

    def update(self, action, data):
        if action == "diary-photo":
            return self.photo(data["image"])
        uid = data["id"]
        path = self.path(uid)
        prev = self.read(uid) if path.exists() else None
        if data.get("revision") != (prev and prev["revision"]):
            raise ValueError("日记已在其他地方改动，请先复制当前内容再重新打开")
        if action == "diary-trash":
            if not prev:
                raise ValueError("日记不存在")
            trash = self.root / "trash"
            trash.mkdir(exist_ok=True)
            path.rename(trash / f"{uid}-{uuid4().hex}.json")
            return {}
        title, body = data["title"], data["body"]
        if not isinstance(title, str):
            raise ValueError("标题无效")
        self.validate(body)
        if prev and prev["title"] == title and prev["body"] == body:
            return preview(prev)
        created = prev["created_at"] if prev else timestamp(data["created_at"])
        updated = timestamp(data["updated_at"])
        entry = dict(id=uid, title=title, body=body, created_at=created,
                     updated_at=max(created, updated, prev["updated_at"] if prev else created))
        raw = json.dumps(entry, ensure_ascii=False, indent=2).encode()
        self.root.mkdir(parents=True, exist_ok=True)
        atomic_write(path, raw)
        return preview(entry | {"revision": sha256(raw).hexdigest()})
