"""Propose calendar-glyph edits only when independent scan OCR finds the same date."""
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import sys

from ocr_audit import DATA, RapidOCR, assignment, fetch, normalize


YEAR = r'(?:[一二三四五六七八九〇零○Ｏ0-9][ \t]*){4}年[ \t]*'
NUMERAL = r'[一二三四五六七八九十廿卅0-9+＋—―－]'
DATE = re.compile(
    rf'(?:{YEAR})?(?:[正元冬腊臘]|(?:{NUMERAL}[ \t]*){{1,2}})[月刀][ \t]*'
    rf'(?:{NUMERAL}[ \t]*){{1,3}}[日曰]'
)
MONTH = re.compile(rf'{YEAR}[+＋][ \t]*[一二]?[ \t]*月')
SIGNS = re.compile('[+＋曰刀—―－]')
TRANSLATION = str.maketrans({'+': '十', '＋': '十', '曰': '日', '刀': '月',
                             '—': '一', '―': '一', '－': '一'})


def candidates(volume):
    records = assignment(DATA / 'text' / f'v{volume:02d}.js', f'["sgn:{volume}"] = ')
    pages = defaultdict(list)
    for record in records:
        raw = record['t'].encode('utf-16-le')
        boundaries = record['p'] + [[None, len(raw) // 2]]
        for (page, start), (_, end) in zip(boundaries, boundaries[1:]):
            text = raw[2 * start:2 * end].decode('utf-16-le')
            matches = list(DATE.finditer(text))
            matches.extend(m for m in MONTH.finditer(text) if not any(
                full.start() <= m.start() < full.end() for full in matches))
            for match in matches:
                old = match.group()
                if SIGNS.search(old) and text.count(old) == 1:
                    new = re.sub(r'[ \t]', '', old.translate(TRANSLATION))
                    pages[page].append((record['id'], old, new))
    return pages


def inspect(volume):
    selected = candidates(volume)
    engine = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1,
                      det_limit_side_len=1280, rec_batch_num=8, text_score=.73)
    edits = defaultdict(list)
    evidence, unresolved = [], []
    with ThreadPoolExecutor(max_workers=3) as pool:
        for page, image, error in pool.map(fetch, [(volume, p) for p in sorted(selected)]):
            if error:
                unresolved.extend([document, page, old, new, error] for document, old, new in selected[page])
                continue
            y, x = (round(size * .06) for size in image.shape[:2])
            rows, _ = engine(image[y:-y, x:-x], use_cls=False)
            possible = [(normalize(text), text, float(score)) for _, text, score in rows or [] if score >= .91]
            for document, old, new in selected[page]:
                matching = next(((raw, round(score, 3)) for observed, raw, score in possible
                                 if normalize(new) in observed), None)
                if matching:
                    edits[document, page].append([old, new])
                    evidence.append([document, page, old, new, *matching])
                else:
                    unresolved.append([document, page, old, new])
    print(f'Volume {volume}: {len(selected)} candidate scan pages, {len(evidence)} confirmed, {len(unresolved)} unresolved')
    return {'edits': [[d, p, changes] for (d, p), changes in sorted(edits.items())],
            'checkedPages': len(selected), 'evidence': evidence, 'unresolved': unresolved}


if __name__ == '__main__':
    result = inspect(int(sys.argv[1]))
    Path('date-review.json').write_text(json.dumps(result, ensure_ascii=False), encoding='utf-8')
