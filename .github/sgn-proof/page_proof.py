import collections
import json
import pathlib
import re
import unicodedata
BASE = pathlib.Path("data/books/sgn")
INK = re.compile(r"[\u3400-\u9fff\U00020000-\U000323af0-9〇○□]")

def data(path, marker):
    after = path.read_text(encoding="utf-8").split(marker, 1)[1]
    return json.JSONDecoder().raw_decode(after.lstrip())[0]


def normalize(raw):
    return "".join(INK.findall(unicodedata.normalize("NFKC", raw))).replace("○", "〇")


def grams(raw):
    return {raw[start:start + 2] for start in range(len(raw) - 1)}


def cover(line, current, current_grams):
    if line in current:
        return 1.0
    small = grams(line)
    return len(small & current_grams) / max(1, len(small))


def read_volume(volume):
    catalog = data(BASE / "catalog.js", '["sgn"] = ')
    documents = {doc["id"]: doc for doc in catalog["docs"] if doc["vol"] == volume}
    entries = data(BASE / f"text/v{volume:02d}.js", f'["sgn:{volume}"] = ')
    owners = collections.defaultdict(list)
    text = collections.defaultdict(list)
    for doc in documents.values():
        for page in range(doc["pdf_start"], doc["pdf_end"] + 1):
            owners[page].append(doc["id"])
    for entry in entries:
        raw = entry["t"].encode("utf-16-le")
        marks = entry["p"]
        for i, (page, offset) in enumerate(marks):
            finish = 2 * marks[i + 1][1] if i + 1 < len(marks) else len(raw)
            text[int(page)].append({
                "doc": entry["id"],
                "body": raw[2 * offset:finish].decode("utf-16-le").strip()
            })
    return documents, owners, text


def ranking(report):
    if report.get("error"):
        return {}
    gaps = report["discrepancies"]
    existing = report["currentChars"]
    clear = report["clearOcrChars"]
    missing = sum(len(normalize(row["text"])) for row in gaps["body"])
    note = sum(10 if row["marker"] else 3 for row in gaps["footnote"])
    caps = min(30, max(0, clear // 12 - existing // 12))
    return {
        "body": min(90, missing) + caps if report["owners"] and missing >= 16 else 0,
        "footnote": min(45, note) if report["owners"] else 0,
        "table": min(55, len(gaps["table"]) * 4) if report["owners"] else 0,
        "unmapped": min(105, clear) if not report["owners"] and clear > 32 else 0,
    }


