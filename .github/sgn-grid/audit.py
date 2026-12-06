"""Locate ruled grids on the source facsimiles and flag sparse reader text."""
import collections
import json
import pathlib
import re
import sys

import cv2
import numpy as np


def assignment(path, marker):
    text = pathlib.Path(path).read_text(encoding="utf-8")
    return json.JSONDecoder().raw_decode(text.split(marker, 1)[1])[0]


def blocks(volume):
    number = int(volume)
    docs = assignment(f"data/books/sgn/text/v{volume}.js", f'["sgn:{number}"] = ')
    result = collections.defaultdict(list)
    for document in docs:
        text = document["t"].encode("utf-16-le")
        marks = document["p"]
        for index, (page, offset) in enumerate(marks):
            end = 2 * marks[index + 1][1] if index + 1 < len(marks) else len(text)
            result[page].append((document["id"], text[2 * offset:end].decode("utf-16-le")))
    return result


def stroke_coverage(ink, box, horizontal):
    left, top, right, bottom = box
    axis = 0 if horizontal else 1
    if horizontal:
        center = (top + bottom) // 2
        strip = ink[max(0, center - 2):center + 3, left:right]
    else:
        center = (left + right) // 2
        strip = ink[top:bottom, max(0, center - 2):center + 3]
    return np.any(strip, axis=axis).mean()


def bands(mask, ink, min_length, horizontal):
    _, _, data, _ = cv2.connectedComponentsWithStats(mask)
    result = []
    for x, y, width, height, _ in data[1:]:
        length, thickness = (width, height) if horizontal else (height, width)
        if length < min_length or thickness > 9:
            continue
        box = (int(x), int(y), int(x + width), int(y + height))
        if stroke_coverage(ink, box, horizontal) >= .79:
            result.append(box)
    return result


def groups(values, tolerance=5):
    groups = []
    for v in sorted(values):
        if not groups or v - groups[-1][-1] > tolerance:
            groups.append([])
        groups[-1].append(v)
    return groups


def grid(image):
    height, width = image.shape
    scale = 900 / max(height, width)
    page = cv2.resize(image, (round(width * scale), round(height * scale)),
                      interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR)
    height, width = page.shape
    page = page[round(.09 * height):round(.91 * height), round(.13 * width):round(.87 * width)]
    height, width = page.shape
    _, bw = cv2.threshold(page, 175, 255, cv2.THRESH_BINARY_INV)
    hor = cv2.morphologyEx(bw, cv2.MORPH_CLOSE, np.ones((1, 11), np.uint8))
    ver = cv2.morphologyEx(bw, cv2.MORPH_CLOSE, np.ones((9, 1), np.uint8))
    hor = cv2.morphologyEx(hor, cv2.MORPH_OPEN, np.ones((1, max(30, width // 7)), np.uint8))
    ver = cv2.morphologyEx(ver, cv2.MORPH_OPEN, np.ones((max(23, height // 19), 1), np.uint8))
    horizontals = bands(hor, bw, width // 7, True)
    verticals = bands(ver, bw, height // 19, False)
    rows = collections.defaultdict(set)
    cols = collections.defaultdict(set)
    for left, top, right, bottom in horizontals:
        y = (top + bottom) // 2
        for x1, y1, x2, y2 in verticals:
            x = (x1 + x2) // 2
            if left - 6 <= x <= right + 6 and y1 - 6 <= y <= y2 + 6:
                rows[y].add(x)
                cols[x].add(y)
    good_columns = {x for x, ys in cols.items() if len(groups(ys)) >= 3}
    good_rows = {y for y, xs in rows.items() if len(groups(xs & good_columns)) >= 2}
    good_columns = {x for x in good_columns if len(groups(cols[x] & good_rows)) >= 3}
    row_count, col_count = len(groups(good_rows)), len(groups(good_columns))
    return row_count, col_count


def main(volume, expected):
    cv2.setNumThreads(1)
    mapped = blocks(volume)
    skip = json.loads(pathlib.Path(".github/sgn-grid/current-release.json").read_text(encoding="utf-8"))
    excluded = {scan for vol, scan in skip if vol == int(volume)}
    scans = sorted(pathlib.Path(f"pages/sgn/v{volume}").glob("*.webp"))
    assert len(scans) == expected, (volume, len(scans), expected)
    all_rows = []
    for path in scans:
        scan = int(path.stem)
        src = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
        assert src is not None, path
        rows, columns = grid(src)
        if rows < 4 or columns < 2:
            continue
        segments = mapped.get(scan, [])
        body = "\n".join(text for _, text in segments)
        pipe_rows = sum(line.count("｜") >= 1 for line in body.splitlines())
        glyphs = len(re.sub(r"\s", "", body))
        if scan in excluded:
            disposition = "latest-patch"
        elif not body.strip():
            disposition = "unmapped"
        elif pipe_rows < max(3, rows // 3):
            disposition = "sparse-layout"
        else:
            disposition = "structured"
        all_rows.append({"scan":scan, "rows":rows, "columns":columns, "textRows":pipe_rows,
                         "glyphs":glyphs, "docs":[id for id, _ in segments], "status":disposition})
    output = pathlib.Path(f"grids-v{volume}.json")
    output.write_text(json.dumps(all_rows, ensure_ascii=False, indent=2), encoding="utf-8")
    counts = collections.Counter(record["status"] for record in all_rows)
    print(f"GRID-CENSUS v{volume} scans={len(scans)} grids={len(all_rows)} {dict(counts)}")
    target = [rec for rec in all_rows if rec["status"] in ("sparse-layout", "unmapped")]
    target.sort(key=lambda row: (row["status"] == "unmapped", row["rows"] * min(row["columns"], 10)
                                - 5 * row["textRows"]), reverse=True)
    for record in target[:55]:
        print("GRID-CANDIDATE", volume, json.dumps(record, ensure_ascii=False, separators=(",", ":")))


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]))
