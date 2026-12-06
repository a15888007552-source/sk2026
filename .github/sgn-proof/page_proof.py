"""Find scan-grounded transcription discrepancies for visual review."""
import collections
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import pathlib
import re
import subprocess
import sys
import time
import unicodedata

import cv2
import numpy as np
from rapidocr_onnxruntime import RapidOCR
import requests


BASE = pathlib.Path("data/books/sgn")
OUT = pathlib.Path("proof")
REPO = "https://raw.githubusercontent.com/a15888007552-source/sk2026"
SITE = "https://a15888007552-source.github.io/sk2026/pages/sgn"
INK = re.compile(r"[\u3400-\u9fff\U00020000-\U000323af0-9〇○□]")
NOTES = re.compile(r"^[①②③④⑤⑥⑦⑧⑨⑩⑪⑫]|^[〔［【]\d+[〕］】]|^[*＊※]|^(?:编者|原编者|本书编者)注")
DATE = re.compile(r"[一二三四五六七八九十〇○零0-9]{0,6}年.{0,9}月|[+＋]\s*[一二三四五六七八九]?\s*[月日曰]|月.{0,3}[+＋]")
cv2.setNumThreads(1)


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


def read_scans(revision, volume):
    directory = f"pages/sgn/v{volume:02d}"
    listing = subprocess.check_output(["git", "ls-tree", "-r", "--name-only", revision, "--", directory], text=True)
    return {int(pathlib.PurePosixPath(line).stem): line for line in listing.splitlines()
            if re.fullmatch(r"\d+\.webp", pathlib.PurePosixPath(line).name)}


def fetch(scan):
    number, path, revision = scan
    last = None
    for attempt in range(4):
        try:
            response = requests.get(f"{REPO}/{revision}/{path}", timeout=(8, 20))
            response.raise_for_status()
            raw = response.content
            image = cv2.imdecode(np.frombuffer(raw, dtype=np.uint8), cv2.IMREAD_COLOR)
            if image is None:
                raise ValueError("could not decode scan")
            return number, image, hashlib.sha256(raw).hexdigest(), None
        except (requests.RequestException, ValueError) as error:
            last = str(error)
            if attempt < 3:
                time.sleep(attempt + 1)
    return number, None, None, last


def line_coordinates(image):
    height, width = image.shape[:2]
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    ink = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 19, 10)
    kernels = ((max(24, width // 8), 1), (1, max(24, height // 7)))
    coordinates = []
    for axis, (kw, kh) in enumerate(kernels):
        mask = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((kh, kw), np.uint8))
        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        found = []
        for contour in contours:
            x, y, w, h = cv2.boundingRect(contour)
            if x < .025 * width or x + w > .975 * width or y < .025 * height or y + h > .98 * height:
                continue
            if axis == 0 and w >= width * .16 and h <= height * .015:
                found.append([x / width, (y + h / 2) / height, (x + w) / width])
            if axis == 1 and h >= height * .15 and w <= width * .015:
                found.append([y / height, (x + w / 2) / width, (y + h) / height])
        coordinates.append(sorted(([round(a, 3) for a in row] for row in found), key=lambda line: line[1]))
    return coordinates


def recognize(engine, image):
    height, width = image.shape[:2]
    recognized, _ = engine(image, use_cls=False)
    rows = []
    for box, text, confidence in recognized or ():
        x, y = zip(*box)
        rect = [min(x) / width, min(y) / height, max(x) / width, max(y) / height]
        rows.append({"box": [round(f, 4) for f in rect], "text": text, "confidence": round(float(confidence), 3)})
    return sorted(rows, key=lambda row: (row["box"][1], row["box"][0]))


def proof_scan(number, image, source_hash, owners, chunks, pages, engine, url):
    rows = recognize(engine, image)
    horizontal, vertical = line_coordinates(image)
    current = normalize("".join(part["body"] for part in chunks))
    index = grams(current)
    body_gaps, notes, cells, dates = [], [], [], []
    has_grid = (len(horizontal) >= 3 and len(vertical) >= 2) or len(horizontal) >= 6
    long_count = 0
    for row in rows:
        raw = row["text"]
        normalized = normalize(raw)
        if not normalized:
            continue
        x0, y0, x1, y1 = row["box"]
        match = cover(normalized, current, index)
        confidence = row["confidence"]
        row["localMatch"] = round(match, 3)
        if len(normalized) >= 8 and confidence >= .74:
            long_count += len(normalized)
            if match < .70:
                near = [p for p in (number-1, number+1) if normalized in pages.get(p, "")]
                body_gaps.append({**row, "neighborMatch": near})
        note_marker = NOTES.search(raw.strip())
        if (note_marker or (y0 >= .78 and y1-y0 <= .034 and len(normalized) >= 6)) and confidence >= .55:
            if match < .82:
                notes.append({**row, "marker": bool(note_marker)})
        if has_grid and match < .88 and confidence >= .59:
            cy, cx = (y0 + y1) / 2, (x0 + x1) / 2
            h_before = any(left <= cx <= right and y < cy for left, y, right in horizontal)
            h_after = any(left <= cx <= right and y > cy for left, y, right in horizontal)
            if h_before and h_after and len(normalized) <= 32:
                cells.append(row)
        if DATE.search(raw) and match < .91 and confidence >= .62:
            dates.append(row)
    table_words = any(
        "统计表" in row["text"] or "一览表" in row["text"] or "统计" in row["text"] or
        "合计" in row["text"] or "总计" in row["text"] for row in rows
    )
    printed_markers = [row for row in rows
                       if re.fullmatch(r"[-—–\s]*\d{1,3}[-—–\s]*", row["text"]) and
                       (row["box"][3] < .09 or row["box"][1] > .89)]
    report = {
        "scan": number, "url": url, "sha256": source_hash,
        "owners": owners, "textBlocks": [part["doc"] for part in chunks],
        "printedPageCandidates": printed_markers,
        "currentChars": len(current), "clearOcrChars": long_count,
        "grid": {"horizontal": horizontal, "vertical": vertical},
        "tableCue": bool(has_grid or table_words),
        "discrepancies": {"body": body_gaps, "footnote": notes, "table": cells, "date": dates},
        "visualReview": "pending",
    }
    evidence = {**report, "transcription": chunks, "ocr": rows}
    return report, evidence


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


def main(volume):
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    documents, owners, text = read_volume(volume)
    scans = read_scans(revision, volume)
    if not scans or not documents:
        raise ValueError(f"volume {volume}: missing source mapping")
    OUT.mkdir(exist_ok=True)
    full = OUT / "pages.jsonl"
    details = OUT / "evidence.jsonl"
    priority = {key: [] for key in ("body", "table", "footnote", "unmapped")}
    processed = 0
    failures = []
    engine = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1,
                      det_limit_side_len=1600, rec_batch_num=12, text_score=.49)
    cleaned = {number: normalize("".join(part["body"] for part in chunks))
               for number, chunks in text.items()}
    source_without_scan = sorted((set(owners) | set(text)) - set(scans))
    numbered = [(number, path, revision) for number, path in sorted(scans.items())]
    with full.open("w", encoding="utf-8") as ledger, details.open("w", encoding="utf-8") as proof, ThreadPoolExecutor(4) as pool:
        for start in range(0, len(numbered), 8):
            for number, image, digest, error in pool.map(fetch, numbered[start:start + 8]):
                scan = f"{SITE}/v{volume:02d}/{number:04d}.webp"
                if error:
                    failures.append(number)
                    row = {"scan": number, "url": scan, "error": error, "visualReview": "pending"}
                else:
                    row, evidence = proof_scan(number, image, digest, owners[number], text[number], cleaned, engine, scan)
                    for label, score in ranking(row).items():
                        if score > 0:
                            priority[label].append([score, number])
                    proof.write(json.dumps(evidence, ensure_ascii=False) + "\n")
                ledger.write(json.dumps(row, ensure_ascii=False) + "\n")
                processed += 1
            ledger.flush()
            proof.flush()
            if start % 48 == 0:
                print(f"v{volume:02d}: {processed}/{len(scans)} scans, {len(failures)} fetch failures")
    summary = {
        "revision": revision, "volume": volume, "sourceScanCount": len(scans),
        "fetched": processed - len(failures), "fetchFailures": failures,
        "catalogPagesWithoutSourceFile": source_without_scan,
        "cataloguedPages": sum(bool(owners[p]) for p in scans),
        "pagesWithText": sum(bool(cleaned.get(p)) for p in scans),
        "visualReviewed": 0,
        "priorities": {label: sorted(rows, key=lambda row: (-row[0], row[1])) for label, rows in priority.items()},
    }
    (OUT / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({k: v for k, v in summary.items() if k != "priorities"}, ensure_ascii=False))
    for label, rows in summary["priorities"].items():
        print(f"V{volume:02d} {label}: {len(rows)} candidates; first {rows[:12]}")
    if failures or source_without_scan:
        raise SystemExit("scan inventory is incomplete")


if __name__ == "__main__":
    main(int(sys.argv[1]))
