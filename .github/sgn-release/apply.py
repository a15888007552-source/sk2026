"""Apply image-verified edits while preserving UTF-16 reader offsets."""
import collections
import json
import pathlib
import re
import subprocess
import sys


ROOT = pathlib.Path("data/books/sgn")
RELEASE = pathlib.Path(".github/sgn-release/edits.json")
REVISION = "20261206proofx27"
INDEX_VERSION = 52


def assignment(source, marker):
    prefix, after = source.split(marker, 1)
    payload, end = json.JSONDecoder().raw_decode(after)
    return payload, prefix + marker, after[end:]


def read_assignment(path, marker):
    return assignment(path.read_text(encoding="utf-8"), marker)


def utf16_length(text):
    return len(text.encode("utf-16-le")) // 2


def blocks(entry):
    raw = entry["t"].encode("utf-16-le")
    marks = entry["p"]
    assert marks and marks[0][1] == 0, entry["id"]
    assert all(marks[i-1][1] <= marks[i][1] and marks[i-1][0] < marks[i][0]
               for i in range(1, len(marks))), entry["id"]
    assert marks[-1][1] <= len(raw) // 2, entry["id"]
    return {page: raw[2*start:2*marks[i+1][1] if i+1 < len(marks) else len(raw)].decode("utf-16-le")
            for i, (page, start) in enumerate(marks)}


def update(entry, proposed):
    old = blocks(entry)
    new = {}
    for page, body in old.items():
        item = proposed.pop(page, None)
        if item:
            assert item["old"] == body, ("published page has changed", entry["id"], page)
            if item.get("delete"):
                assert not item["text"], (entry["id"], page)
                print(f"VALIDATED removed {entry['id']} scan={page}, belongs to a different document")
                continue
            assert item["search"] in item["text"] and item["old"] != item["text"], (entry["id"], page)
            new[page] = item["text"]
            print(f"VALIDATED {entry['id']} scan={page} query={item['search']}")
        else:
            new[page] = body
    for page, item in proposed.items():
        assert item.get("add") and not item["old"] and not item.get("delete"), (entry["id"], page)
        assert item["text"] and item["search"] in item["text"], (entry["id"], page)
        new[page] = item["text"]
        print(f"VALIDATED added {entry['id']} scan={page} query={item['search']}")
    new = dict(sorted(new.items()))
    offset = 0
    assert new, (entry["id"], "document would have no scans")
    entry["p"] = []
    for page, text in new.items():
        entry["p"].append([page, offset])
        offset += utf16_length(text)
    entry["t"] = "".join(new.values())
    assert blocks(entry) == new, entry["id"]


def main(base):
    request = json.loads(RELEASE.read_text(encoding="utf-8"))
    assert request["base"] == base, ("main changed, rebase required", base)
    assert subprocess.check_output(["git", "rev-parse", "FETCH_HEAD"], text=True).strip() == base
    catalog_path = ROOT / "catalog.js"
    catalog_marker = '["sgn"] = '
    catalog, catalog_prefix, catalog_suffix = read_assignment(catalog_path, catalog_marker)
    catalog_by_id = {d["id"]: d for d in catalog["docs"]}
    by_vol = collections.defaultdict(lambda: collections.defaultdict(dict))
    changed_spans = request.get("catalogEdits", [])
    changed_spans_by_id = {span["document"]: span for span in changed_spans}
    for item in request["edits"]:
        doc, page = item["document"], item["scan"]
        metadata = catalog_by_id[doc]
        vol = metadata["vol"]
        end = changed_spans_by_id[doc]["end"] if item.get("add") else metadata["pdf_end"]
        assert metadata["pdf_start"] <= page <= end, (doc, page)
        assert page not in by_vol[vol][doc], (doc, page, "duplicate")
        assert item["proof"], (doc, page, "missing source note")
        by_vol[vol][doc][page] = item
    for update_span in changed_spans:
        metadata = catalog_by_id[update_span["document"]]
        assert metadata["pdf_end"] == update_span["oldEnd"], update_span
        assert metadata["id"] in by_vol[metadata["vol"]], update_span
        assert metadata["pdf_start"] <= update_span["end"], update_span
        metadata["pdf_end"] = update_span["end"]
        sequence = update_span.get("sequence")
        if sequence:
            assert sequence == sorted(set(sequence)), sequence
            assert sequence[0] == metadata["pdf_start"] and sequence[-1] == metadata["pdf_end"], metadata["id"]
            metadata["pdf_sequence"] = sequence
        print(f"VALIDATED catalog {metadata['id']} ends at scan {metadata['pdf_end']}")
    if changed_spans:
        catalog_text = catalog_prefix + json.dumps(catalog, ensure_ascii=False, separators=(",", ":")) + catalog_suffix
        assert assignment(catalog_text, catalog_marker)[0] == catalog
        catalog_path.write_text(catalog_text, encoding="utf-8")
    for volume, want in by_vol.items():
        path = ROOT / "text" / f"v{volume:02d}.js"
        entries, prefix, suffix = read_assignment(path, f'["sgn:{volume}"] = ')
        for entry in entries:
            proposed = want.pop(entry["id"], None)
            if proposed:
                update(entry, proposed)
                limits = catalog_by_id[entry["id"]]
                assert all(limits["pdf_start"] <= page <= limits["pdf_end"] for page, _ in entry["p"]), entry["id"]
                if any(span["document"] == entry["id"] for span in changed_spans):
                    assert (entry["p"][0][0], entry["p"][-1][0]) == (limits["pdf_start"], limits["pdf_end"]), entry["id"]
                if "pdf_sequence" in limits:
                    assert [page for page, _ in entry["p"]] == limits["pdf_sequence"], entry["id"]
        assert not want, ("missing documents", volume, list(want))
        result = prefix + json.dumps(entries, ensure_ascii=False, separators=(",", ":")) + suffix
        assert assignment(result, f'["sgn:{volume}"] = ')[0] == entries
        path.write_text(result, encoding="utf-8")

    versions = pathlib.Path("data/library.js")
    data = versions.read_text(encoding="utf-8")
    start = data.index("textRevisions:")
    end = data.index("}", start)
    table = data[start:end]
    for volume in by_vol:
        table, count = re.subn(rf"\b{volume}:\s*\"[A-Za-z0-9]+\"", f'{volume}: "{REVISION}"', table)
        assert count == 1, volume
    data = data[:start] + table + data[end:]
    if changed_spans:
        data, count = re.subn(r"(data/books/sgn/catalog\.js\?v=)[A-Za-z0-9]+", rf"\g<1>{REVISION}", data)
        assert count == 1
    versions.write_text(data, encoding="utf-8")

    reader = pathlib.Path(".github/sgn-release/reader.js")
    if reader.exists():
        pathlib.Path("app.js").write_bytes(reader.read_bytes())
    index = pathlib.Path("index.html")
    html, count = re.subn(r"(data/library\.js\?v=)\d+", rf"\g<1>{INDEX_VERSION}", index.read_text(encoding="utf-8"))
    assert count == 1
    if reader.exists():
        html, count = re.subn(r"(app\.js\?v=)17\b", r"\g<1>18", html)
        assert count == 1
    index.write_text(html, encoding="utf-8")
    print(f"Validated {len(request['edits'])} source-checked blocks across {len(by_vol)} volumes.")


if __name__ == "__main__":
    main(sys.argv[1])
