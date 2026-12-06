import base64
from io import BytesIO
from urllib.request import urlopen

from PIL import Image

source = "https://raw.githubusercontent.com/a15888007552-source/sk2026/4402b00a349d06bec35a22bd0f6b8f1fe52e8d8a/pages/sgn"
targets = [
    ("v12/0130", "v12-top", (270, 236, 818, 599)),
    ("v12/0130", "v12-bottom", (268, 596, 820, 1057)),
    ("v13/0280", "v13-length", (267, 339, 818, 573)),
    ("v13/0280", "v13-volume", (270, 601, 818, 846)),
    ("v13/0280", "v13-weight", (270, 861, 818, 1106)),
]
for scan, label, box in targets:
    with urlopen(f"{source}/{scan}.webp", timeout=35) as response:
        img = Image.open(BytesIO(response.read())).convert("L").crop(box)
    img = img.resize((img.width * 2, img.height * 2), Image.Resampling.BICUBIC)
    buffer = BytesIO()
    img.save(buffer, format="JPEG", quality=75, optimize=True)
    encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
    print(f"SGN_CROP_INFO {label} {len(encoded)}")
    for offset in range(0, len(encoded), 2600):
        print(f"SGN_CROP {label} {offset // 2600} {encoded[offset:offset + 2600]}")
