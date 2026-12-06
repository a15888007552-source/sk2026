"""Identify live text gaps using prior scan detections as evidence to inspect."""
import collections
import json
import pathlib
import re
import unicodedata

base = pathlib.Path("live/data/books/sgn")
scan_result = pathlib.Path("first-scan")
ink = re.compile(r"[\u3400-\u9fff\U00020000-\U000323af0-9〇○]")
def read(p, key):
    return json.JSONDecoder().raw_decode(p.read_text(encoding="utf-8").split(key, 1)[1])[0]
def norm(t):
    return "".join(ink.findall(unicodedata.normalize("NFKC", t))).replace("○","〇")
def grams(t):
    return {t[i:i+2] for i in range(len(t)-1)}
def compare(line, target, g):
    if line in target:
        return 1.0
    source = grams(line)
    return len(source & g) / max(1,len(source))

catalog = read(base / "catalog.js", '["sgn"] = ')
docs = {d["id"]: d for d in catalog["docs"]}
volmeta = {v["vol"]: v for v in catalog["volumes"]}
for volume in range(1, 15):
    entries = read(base / f"text/v{volume:02d}.js", f'["sgn:{volume}"] = ')
    blocks = collections.defaultdict(list)
    for entry in entries:
        raw = entry["t"].encode("utf-16-le")
        markers = entry["p"]
        for i, (page, offset) in enumerate(markers):
            end = 2*markers[i+1][1] if i+1 < len(markers) else len(raw)
            blocks[page].append([entry["id"], raw[2*offset:end].decode("utf-16-le")])
    candidates = []
    path = scan_result / f"full-v{volume}" / "full.jsonl"
    audited = set()
    for record in map(json.loads, path.open(encoding="utf-8")):
        scan = record["page"]
        audited.add(scan)
        current = norm("".join(item[1] for item in blocks[scan]))
        index = grams(current)
        missing = []
        for row in record.get("missing", []):
            raw, confidence = row[4:6]
            line = norm(raw)
            if len(line) >= 8 and confidence >= .81:
                ratio = compare(line,current,index)
                if ratio < .7:
                    missing.append([round(ratio, 2), confidence, raw])
        score = sum(min(26, len(e[-1])) for e in missing)
        if score:
            printed = scan - volmeta[volume]["offset"]
            sample = sorted(missing, key=lambda e:(e[0],-e[1]))[:6]
            candidates.append((score, scan, printed, record.get("documents", []), sample, len(current)))
    candidates.sort(key=lambda row:(-row[0], row[1]))
    print("VOLUME", volume, "audited", len(audited), "edition scans", volmeta[volume]["pdf_pages"], "priority", len(candidates))
    for score, scan, printed, ids, samples, length in candidates[:6]:
        data = dict(vol=volume, scan=scan, printed=printed, score=score, textLength=length,
                    docs={i: docs.get(i,{}).get("title","") for i in ids},
                    samples=samples, published=blocks[scan][:3])
        print("CANDIDATE " + json.dumps(data, ensure_ascii=False))
