"""Read selected scan regions with an independent OCR engine and report agreements."""
import argparse
import collections
import csv
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import urllib.request

from PIL import Image, ImageOps

from page_proof import cover, grams, normalize, read_volume
from remaining import download, request, REPO, RUN


BASE = "https://raw.githubusercontent.com/" + REPO
SCAN_REV = "5e9c1a2e5b3646802fedc78f4a0544888de77b97"
OUT = Path("second-proof")
W, H = 1200, 88
SHEET_ROWS = 22
CAPS = {"body": 20, "footnote": 12, "table": 30, "date": 15}
MARKERS = ("红色档案", "延安时期文献档案汇编", "文件选编")
NUMBER = re.compile(r"[0-9一二三四五六七八九十百千万〇零元角分厘斤石驮]+")


def actual_grid(grid, row):
    left, top, right, bottom = row["box"]
    cx, cy = (left + right) / 2, (top + bottom) / 2
    hs = [y for x0, y, x1 in grid["horizontal"] if x0 <= cx <= x1 and .12 < y < .88]
    vs = [x for y0, x, y1 in grid["vertical"] if y0 <= cy <= y1 and .16 < x < .84]
    return len(hs) >= 2 and len(vs) >= 2 and min(hs) < cy < max(hs)


def evident_number(text):
    return bool(text and NUMBER.fullmatch(text) and (len(text) >= 2 or text.isdecimal()))


def select(evidence, source):
    if not source:
        return {}
    pagetext = normalize(source)
    index = grams(pagetext)
    is_table = any("表" in row["text"] and row["confidence"] >= .74 and
                   any(marker in row["text"] for marker in ("分配", "标准", "调查", "编制", "统计", "名额", "数目", "资费", "一览"))
                   for row in evidence["ocr"])
    kinds = {}
    for kind in CAPS:
        accepted = []
        for row in evidence["discrepancies"].get(kind, ()):
            text = normalize(row["text"])
            x0, y0, x1, y1 = row["box"]
            if not text or row["confidence"] < .68 or not .10 <= y0 <= .93:
                continue
            if x0 < .095 or x1 > .86 or any(word in text for word in MARKERS):
                continue
            if cover(text, pagetext, index) >= .95:
                continue
            if kind == "table" and not (actual_grid(evidence["grid"], row) or is_table and evident_number(text)):
                continue
            if kind == "footnote" and not row.get("marker") and y0 < .79:
                continue
            if kind == "body" and (len(text) < 9 or y1-y0 > .04 or row.get("neighborMatch")):
                continue
            row = {**row, "textClean": text}
            row["score"] = int(row["confidence"] * 10) + min(12, len(text))
            if kind == "table" and evident_number(text):
                row["score"] += 7
            if kind == "footnote" and row.get("marker"):
                row["score"] += 10
            accepted.append(row)
        if accepted:
            kinds[kind] = sorted(accepted, key=lambda row: (-row["score"], row["box"][1]))[:3]
    return kinds


def crop(volume, page, checksum, cache):
    if page not in cache:
        url = f"{BASE}/{SCAN_REV}/pages/sgn/v{volume:02}/{page:04}.webp"
        for attempt in range(3):
            try:
                with urllib.request.urlopen(url, timeout=16) as response:
                    raw = response.read()
                if hashlib.sha256(raw).hexdigest() != checksum:
                    raise ValueError(("source scan hash differs", volume, page))
                cache[page] = Image.open(io.BytesIO(raw)).convert("L")
                break
            except OSError:
                if attempt == 2:
                    raise
    return cache[page]


def crop_tile(picture, box):
    width, height = picture.size
    x0, y0, x1, y1 = box
    image = picture.crop((
        max(0, round(x0 * width) - 4), max(0, round(y0 * height) - 4),
        min(width, round(x1 * width) + 4), min(height, round(y1 * height) + 4)))
    scale = min(3, (W - 55) / image.width, 58 / image.height)
    image = image.resize((max(1, round(image.width * scale)), max(1, round(image.height * scale))),
                         Image.Resampling.LANCZOS)
    return ImageOps.autocontrast(image, cutoff=0.3)


def reread(part, volume, sheet_number, cache):
    sheet = Image.new("L", (W, H * len(part)), 255)
    for i, row in enumerate(part):
        picture = crop(volume, row["scan"], row["sha256"], cache)
        tile = crop_tile(picture, row["box"])
        sheet.paste(tile, (24, H*i + (H-tile.height)//2))
    path = OUT / f"v{volume:02}-original-crops-{sheet_number:02}.png"
    sheet.save(path)
    proc = subprocess.run(
        ["tesseract", str(path), "stdout", "-l", "chi_sim", "--psm", "6", "tsv"],
        text=True, encoding="utf-8", stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True, timeout=85)
    groups = collections.defaultdict(list)
    for line in csv.DictReader(io.StringIO(proc.stdout), delimiter="\t"):
        if line["level"] == "5" and line["text"] and float(line["conf"]) >= 35:
            i = (int(line["top"]) + int(line["height"]) // 2) // H
            groups[i].append((int(line["left"]), line["text"], float(line["conf"])))
    for i, row in enumerate(part):
        readings = sorted(groups[i])
        row["secondReading"] = "".join(s for _, s, _ in readings)
        row["secondConfidence"] = round(sum(c for _, _, c in readings)/max(1, len(readings)), 1)
        row["agree"] = bool(normalize(row["secondReading"]) == row["textClean"] and row["secondConfidence"] >= 68)
        row["sheet"] = path.name
        row["region"] = [0, i*H, W, (i+1)*H]


def main(volume):
    OUT.mkdir()
    with request(f"https://api.github.com/repos/{REPO}/actions/runs/{RUN}/artifacts?per_page=50") as response:
        artifacts = {row["name"]: row["id"] for row in json.load(response)["artifacts"] if not row["expired"]}
    _, owners, pages = read_volume(volume)
    archived = json.loads(Path(".github/sgn-proof/published-pages.json").read_text(encoding="utf-8"))
    reviewed = set(archived.get(str(volume), ()))
    candidates = collections.defaultdict(list)
    scanned = 0
    with download(artifacts[f"proof-v{volume}"]) as archive, archive.open("evidence.jsonl") as lines:
        for line in lines:
            image = json.loads(line)
            page = image["scan"]
            scanned += 1
            if page in reviewed or not owners.get(page):
                continue
            page_text = "\n".join(block["body"] for block in pages.get(page, ()))
            for kind, rows in select(image, page_text).items():
                for row in rows:
                    candidates[kind].append({**row, "scan": page, "url": image["url"],
                                             "sha256": image["sha256"], "kind": kind, "owners": owners[page]})
    chosen = {}
    for kind, maximum in CAPS.items():
        for row in sorted(candidates[kind], key=lambda e: (-e["score"], e["scan"]))[:maximum]:
            key = (row["scan"], *row["box"])
            if key in chosen:
                chosen[key]["kind"] += "," + kind
            else:
                chosen[key] = row
    spots = sorted(chosen.values(), key=lambda row: (row["scan"], row["box"][1], row["box"][0]))
    cache = {}
    for start in range(0, len(spots), SHEET_ROWS):
        reread(spots[start:start+SHEET_ROWS], volume, start//SHEET_ROWS+1, cache)
    results = sorted(spots, key=lambda row: (-row["agree"], -row["score"], row["scan"]))
    (OUT / f"v{volume:02}-proof.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"v{volume:02}: {scanned} source pages considered; {len(spots)} regions read with an independent engine; "
          f"{sum(row['agree'] for row in spots)} exact high-confidence OCR agreements", flush=True)
    for row in results:
        if row["agree"]:
            print(f"AGREE v{volume:02}-{row['scan']:04} {row['kind']} {'/'.join(row['owners'])} "
                  f"{row['box']} {row['textClean']}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("volume", type=int)
    main(parser.parse_args().volume)
