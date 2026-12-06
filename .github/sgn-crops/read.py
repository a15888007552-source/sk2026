import base64
import io
import sys
import urllib.request

from PIL import Image, ImageOps

DETAILS = {
    "salt": [(4, 88, (178, 615, 743, 1044), 0), (3, 296, (180, 304, 752, 858), 0)],
    "grain": [(4, 429, (258, 353, 818, 941), 0)],
    "seam": [(14, 68, (0, 0, 1000, 1310), 90), (14, 69, (0, 0, 1000, 1310), 90)],
}
site = "https://a15888007552-source.github.io/sk2026/pages/sgn"
for v, p, coords, degrees in DETAILS[sys.argv[1]]:
    with urllib.request.urlopen(f"{site}/v{v:02}/{p:04}.webp", timeout=35) as source:
        original = Image.open(io.BytesIO(source.read())).convert("L")
    x, y = original.size
    if x == 1000 or (x, y) == (1000, 1310):
        picture = original.crop(coords).rotate(degrees, expand=True)
    else:
        picture = original.rotate(degrees, expand=True)
    if not degrees:
        picture = picture.resize((picture.width * 2, picture.height * 2), Image.Resampling.LANCZOS)
    picture = ImageOps.autocontrast(picture, cutoff=0.5)
    encoded = io.BytesIO()
    picture.save(encoded, format="JPEG", quality=82, optimize=True)
    body = base64.b64encode(encoded.getvalue()).decode("ascii")
    print(f"CROP_START {v} {p} {len(body)}")
    for j in range(0, len(body), 1400):
        print("CROP_DATA " + body[j:j+1400])
    print("CROP_END")
