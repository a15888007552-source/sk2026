"""Run a separately trained document layout recognizer on known source layouts."""
import io
import pathlib
from time import monotonic

from paddleocr import PaddleOCRVL
from PIL import Image
import requests


pages = ((1, 251), (5, 287), (5, 288), (5, 289), (9, 114), (14, 399))
output = pathlib.Path("layout")
output.mkdir()
pipe = PaddleOCRVL(
    pipeline_version="v1.5", device="cpu", use_doc_orientation_classify=False,
    use_doc_unwarping=False, use_layout_detection=True,
)
for volume, page in pages:
    key = f"v{volume:02d}-{page:04d}"
    url = f"https://a15888007552-source.github.io/sk2026/pages/sgn/{key.replace('-', '/')}.webp"
    start = monotonic()
    response = requests.get(url, timeout=(10, 45))
    response.raise_for_status()
    local = output / f"{key}.png"
    Image.open(io.BytesIO(response.content)).convert("RGB").save(local)
    results = list(pipe.predict(str(local)))
    for result in results:
        result.save_to_json(save_path=str(output))
        result.save_to_markdown(save_path=str(output))
    print(f"{key}: {len(results)} pages in {monotonic()-start:.1f}s")
