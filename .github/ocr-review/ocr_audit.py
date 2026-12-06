"""Compare independently recognized page imagery with its page in the web text."""
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
from time import sleep
import unicodedata

os.environ.setdefault('OMP_NUM_THREADS', '2')
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
import cv2
import numpy as np
from rapidocr_onnxruntime import RapidOCR
import requests

cv2.setNumThreads(1)
DATA = Path('data/books/sgn')
OUT = Path('review')
BASE_URL = 'https://a15888007552-source.github.io/sk2026/pages/sgn'
PRIORITY = {
    1: (157, 161, 162), 2: (43, 137, 144), 3: (164, 165, 166, 167, 168, 260),
    4: (114, 119), 5: (115, 120, 121, 122, 136, 222, 226),
    6: (104, 108, 328, 539, 540, 541, 542), 7: (59, 75, 171), 8: (85, 92),
    9: (66, 423), 10: (86, 195), 11: (238, 261), 12: (254, 334),
    13: (306, 311, 320, 330), 14: (44, 272, 397, 398, 399, 400, 404, 436, 437, 438, 439),
}
CJK_DIGITS = re.compile(r'[\u3400-\u9fff\U00020000-\U000323af0-9〇○□]')
SUSPECT_DATE = re.compile(r'(?:[+＋]\s*[一二三四五六七八九]?\s*[月日曰]|[十]\s*[―—–－]\s*月|[十+＋]\s*[一二三四五六七八九]?\s*曰)')


def assignment(file, marker):
    return json.JSONDecoder().raw_decode(file.read_text(encoding='utf-8').split(marker, 1)[1].lstrip())[0]


def normalize(value):
    return ''.join(CJK_DIGITS.findall(unicodedata.normalize('NFKC', value))).replace('○', '〇')


def shingles(text, width):
    return {text[i:i + width] for i in range(len(text) - width + 1)}


def coverage(grams, reference):
    return len(grams & reference) / max(1, len(grams))


def get_volume(volume):
    catalog = assignment(DATA / 'catalog.js', '["sgn"] = ')
    records = assignment(DATA / 'text' / f'v{volume:02d}.js', f'["sgn:{volume}"] = ')
    owners = defaultdict(list)
    text = defaultdict(list)
    docs = {d['id']: d for d in catalog['docs'] if d['vol'] == volume}
    for document in docs.values():
        for page in range(document['pdf_start'], document['pdf_end'] + 1):
            owners[page].append(document['id'])
    for record in records:
        source = record['t'].encode('utf-16-le')
        marks = record['p']
        for i, (page, offset) in enumerate(marks):
            end = 2 * marks[i + 1][1] if i + 1 < len(marks) else len(source)
            fragment = source[2 * offset:end].decode('utf-16-le').strip()
            text[int(page)].append(fragment)
    return owners, {page: '\n'.join(chunks) for page, chunks in text.items()}


def fetch(task):
    volume, page = task
    url = f'{BASE_URL}/v{volume:02d}/{page:04d}.webp'
    for attempt in range(5):
        try:
            response = requests.get(url, timeout=(7, 18))
            response.raise_for_status()
            image = cv2.imdecode(np.frombuffer(response.content, dtype=np.uint8), cv2.IMREAD_COLOR)
            if image is not None:
                return page, image, None
            raise ValueError('scan did not decode')
        except (requests.RequestException, ValueError) as error:
            last_error = str(error)
            if attempt < 4:
                sleep(1 + attempt)
    return page, None, last_error


def review_page(page, image, engine, owners, live, index, priority):
    h, w = image.shape[:2]
    x, y = int(w * .075), int(h * .06)
    cropped = image[y:h-y, x:w-x]
    results, _ = engine(cropped, use_cls=False)
    seen = []
    missing = []
    matched = 0
    strong_count = 0
    for box, raw, confidence in results or []:
        text = normalize(raw)
        xs, ys = zip(*box)
        bx = [round((min(xs) + x) / w, 3), round((min(ys) + y) / h, 3),
              round((max(xs) + x) / w, 3), round((max(ys) + y) / h, 3)]
        actual = round(float(confidence), 3)
        seen.append([*bx, raw, actual])
        if len(text) < 8 or actual < .81:
            continue
        strong_count += len(text)
        grams = shingles(text, 2)
        here = coverage(grams, index[page])
        matched += len(text) * here
        near_score, near_page = max((coverage(grams, index[p]), p) for p in
                                    (page-2, page-1, page+1, page+2))
        if here < .66:
            missing.append([*bx, raw, actual, round(here, 2),
                            near_page if near_score > .73 and near_score > here + .18 else None,
                            round(near_score, 2)])
    seen.sort(key=lambda line: ((line[1] + line[3]) / 2, line[0]))
    missing.sort(key=lambda line: ((line[1] + line[3]) / 2, line[0]))
    current = live.get(page, '')
    ocr = normalize(''.join(row[4] for row in seen))
    current_cleaned = normalize(current)
    seen_grams = shingles(ocr, 2)
    live_score = coverage(index[page], seen_grams)
    record = {
        'page': page, 'documents': owners[page], 'liveCharacters': len(current_cleaned),
        'ocrCharacters': len(ocr), 'strongCharacters': strong_count,
        'scanCoverage': round(matched / max(strong_count, 1), 3), 'liveCoverage': round(live_score, 3),
        'suspectDates': [current[max(0, m.start()-12):m.end()+12] for m in SUSPECT_DATE.finditer(current)],
        'missing': missing,
    }
    if priority or (len(missing) >= 2 and strong_count >= 34 and record['scanCoverage'] < .83):
        record['rows'] = seen
    return record


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('volume', type=int)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--priority', action='store_true')
    mode.add_argument('--full', action='store_true')
    args = parser.parse_args()
    owners, live = get_volume(args.volume)
    pages = sorted(owners)
    priority = [p for p in PRIORITY[args.volume] if p in owners]
    if args.priority:
        pages = priority
    index = defaultdict(set, {p: shingles(normalize(body), 2) for p, body in live.items()})
    engine = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1, det_limit_side_len=1056,
                      rec_batch_num=8, text_score=.50)
    OUT.mkdir(exist_ok=True)
    errors = 0
    mode_name = 'priority' if args.priority else 'full'
    with (OUT / f'{mode_name}.jsonl').open('w', encoding='utf-8') as output, ThreadPoolExecutor(3) as pool:
        for start in range(0, len(pages), 8):
            for page, image, error in pool.map(fetch, ((args.volume, p) for p in pages[start:start+8])):
                if error:
                    row = {'page': page, 'error': error}
                    errors += 1
                else:
                    row = review_page(page, image, engine, owners, live, index, args.priority)
                output.write(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n')
            output.flush()
            if start % 48 == 0:
                print(f'Volume {args.volume}: checked {min(start+8, len(pages))}/{len(pages)}; fetch failures: {errors}', flush=True)
    if errors:
        raise SystemExit(f'{errors} of {len(pages)} scans could not be downloaded')


if __name__ == '__main__':
    main()
