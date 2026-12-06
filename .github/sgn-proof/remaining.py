"""Recompare all cloud scan evidence to the current text, preserving every page in the ledger."""
import collections
import io
import json
import os
from pathlib import Path
import re
import subprocess
import urllib.request
from zipfile import ZipFile

from page_proof import BASE, cover, grams, normalize, ranking, read_volume


REPO = "a15888007552-source/sk2026"
RUN = 47639622618
HEAD = "698cb1bd82834e8db2c4cdb9b3d6c42ae370c4ab"
OUT = Path("queue")
COUNTS = [520, 596, 344, 466, 389, 545, 556, 517, 475, 337, 341, 408, 538, 500]
IGNORED = ("红色档案", "延安时期文献档案汇编")
HEADERS = {
    "Authorization": f"Bearer {os.environ['GH_TOKEN']}",
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
}


def request(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=50)


def download(artifact):
    # Request the signed archive URL without forwarding repository authorization off GitHub.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None
    from urllib.error import HTTPError
    url = f"https://api.github.com/repos/{REPO}/actions/artifacts/{artifact}/zip"
    try:
        response = urllib.request.build_opener(NoRedirect()).open(
            urllib.request.Request(url, headers=HEADERS), timeout=50)
    except HTTPError as error:
        if error.code not in (301, 302, 303, 307, 308) or not error.headers.get("Location"):
            raise
        location = error.headers["Location"]
        if not location.startswith("https://"):
            raise ValueError("Expected HTTPS archive URL")
        response = urllib.request.urlopen(location, timeout=50)
    with response:
        return ZipFile(io.BytesIO(response.read()))


def footnote_entries(chunks):
    entries = []
    for part in chunks:
        for raw in part["body"].splitlines():
            if raw.startswith("\ue000"):
                entries.append(raw[1:])
    return entries


def rank_page(evidence, chunks, owners, nearby):
    # Keep the source's geometry and re-evaluate discrepancies against the new transcription.
    normalized = normalize("".join(part["body"] for part in chunks))
    indexes = grams(normalized)
    original = evidence["discrepancies"]
    result = {
        "scan": evidence["scan"], "url": evidence["url"], "sha256": evidence["sha256"],
        "owners": owners, "textBlocks": [part["doc"] for part in chunks],
        "currentChars": len(normalized), "clearOcrChars": evidence["clearOcrChars"],
        "tableCue": evidence["tableCue"], "discrepancies": {},
        "visualReview": "pending",
    }
    for kind, candidates in original.items():
        pending = []
        for row in candidates:
            match_text = normalize(row["text"])
            if not match_text or any(banner in match_text for banner in IGNORED):
                continue
            quality = cover(match_text, normalized, indexes)
            if quality >= {"body": .70, "footnote": .82, "table": .88, "date": .91}[kind]:
                continue
            content = {**row, "currentMatch": round(quality, 3)}
            if kind == "body":
                content["neighborMatch"] = [
                    p for p, neighbor in nearby.items() if match_text in neighbor]
            pending.append(content)
        result["discrepancies"][kind] = pending
    note_flags = []
    for line in footnote_entries(chunks):
        ink = normalize(line)[:24]
        if len(ink) < 7:
            continue
        found = [row for row in evidence["ocr"] if row["confidence"] >= .82 and ink in normalize(row["text"])]
        if len(found) == 1 and found[0]["box"][1] < .68 and re.match(r"[①②③④⑤⑥⑦⑧⑨]", line):
            note_flags.append({"line": line[:70], "y": found[0]["box"][1]})
    result["possibleBodyWrittenAsNote"] = note_flags
    result["scores"] = ranking(result)
    if note_flags:
        result["scores"]["footnote"] += min(18, 5 + 4 * len(note_flags))
    result["scores"]["date"] = 5 * len(result["discrepancies"]["date"]) if owners else 0
    return result


def verify_volume(volume, artifact, review):
    _, owners, pages = read_volume(volume)
    decoded = {scan: normalize("".join(c["body"] for c in chunks)) for scan, chunks in pages.items()}
    tracked = set()
    reports = []
    with download(artifact) as archive, archive.open("evidence.jsonl") as lines:
        for line in lines:
            evidence = json.loads(line)
            scan = evidence["scan"]
            assert scan not in tracked, (volume, scan)
            tracked.add(scan)
            if not evidence["sha256"]:
                raise ValueError((volume, scan, "source scan hash is missing"))
            nearby = {p: decoded.get(p, "") for p in range(scan-1, scan+2) if p != scan}
            report = rank_page(evidence, pages.get(scan, ()), owners.get(scan, ()), nearby)
            if scan in review:
                report["visualReview"] = "published-source-check"
            if not owners.get(scan):
                report["reviewCategory"] = "outside-document-catalog"
            reports.append(report)
    assert len(tracked) == COUNTS[volume - 1], (volume, len(tracked))
    with (OUT / f"v{volume:02}.jsonl").open("w", encoding="utf-8") as output:
        for row in reports:
            print(json.dumps(row, ensure_ascii=False, separators=(",", ":")), file=output)
    unchanged = [row for row in reports if row["visualReview"] == "pending"]
    totals = collections.Counter()
    entry = {
        "volume": volume, "scans": len(tracked), "catalogued": sum(bool(row["owners"]) for row in reports),
        "recheckedAfterPublication": len(reports) - len(unchanged),
    }
    for kind in ("body", "table", "footnote", "date", "unmapped"):
        candidates = sorted(
            (row for row in unchanged if row["scores"][kind] > 0),
            key=lambda row: (-row["scores"][kind], row["scan"]))
        entry[kind] = len(candidates)
        totals.update(row["scan"] for row in candidates if row["owners"])
        print(f"v{volume:02} {kind} {len(candidates)} | " + " ".join(
            f"{row['scan']:04}:{row['scores'][kind]}({','.join(row['owners'])})" for row in candidates[:12]), flush=True)
    entry["mappedPriorityCandidates"] = len(totals)
    return entry


def main():
    OUT.mkdir()
    with request(f"https://api.github.com/repos/{REPO}/actions/runs/{RUN}/artifacts?per_page=50") as response:
        artifacts = {row["name"]: row["id"] for row in json.load(response)["artifacts"] if not row["expired"]}
    reviewed = json.loads(Path(".github/sgn-proof/published-pages.json").read_text(encoding="utf-8"))
    assert sum(COUNTS) == 6532
    volumes = []
    for volume in range(1, 15):
        volume_progress = verify_volume(volume, artifacts[f"proof-v{volume}"], set(reviewed.get(str(volume), [])))
        volumes.append(volume_progress)
    summary = {"siteRevision": HEAD, "sourceRun": RUN, "volumes": volumes}
    (OUT / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    totals = collections.Counter()
    for volume in volumes:
        totals.update({k: v for k, v in volume.items() if k != "volume"})
    print(f"All {totals['scans']} source scans accounted for. " + json.dumps(totals, ensure_ascii=False))


if __name__ == "__main__":
    main()
