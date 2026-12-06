"""Print the published reader blocks for selected physical scans."""
import json
import pathlib
import re

root = pathlib.Path("data/books/sgn")
selection = json.loads(pathlib.Path(".github/sgn-selected/scans.json").read_text(encoding="utf-8"))
def assigned(path, marker):
    return json.JSONDecoder().raw_decode(path.read_text(encoding="utf-8").split(marker, 1)[1].lstrip())[0]
cat = assigned(root / "catalog.js", '["sgn"] = ')
volumes = {v["vol"]: v for v in cat["volumes"]}
print("MAP " + json.dumps([{k: v.get(k) for k in ("vol", "offset", "pdf_pages")} for v in cat["volumes"]]))
for volume, pages in selection.items():
    number = int(volume)
    volume_files = assigned(root / f"text/v{number:02d}.js", f'["sgn:{number}"] = ')
    docs = {d["id"]: d for d in cat["docs"] if d["vol"] == number}
    for scan in pages:
        print(f"SCAN v{number:02d}/{scan:04d} printed {scan-volumes[number]['offset']}")
        for entry in volume_files:
            document = docs.get(entry["id"])
            marks = entry["p"]
            for i, (page, offset) in enumerate(marks):
                if int(page) != scan:
                    continue
                raw = entry["t"].encode("utf-16-le")
                end = 2 * marks[i+1][1] if i+1 < len(marks) else len(raw)
                print("TRANSCRIPTION " + json.dumps({
                    "scan": scan, "volume": number, "document": entry["id"],
                    "catalog": document, "separator": raw[max(0,end-12):end].decode("utf-16-le",errors="replace"),
                    "keys": sorted(entry),
                    "body": raw[2*offset:end].decode("utf-16-le"),
                }, ensure_ascii=False))
for path in ("data/library.js", "index.html", "app.js"):
    for line in pathlib.Path(path).read_text(encoding="utf-8").splitlines():
        if re.search(r"20261206audit|indexVersion|textRev|textVersion|search_index|index-version", line) and len(line)<2200:
            print("REV", path, line.strip())
