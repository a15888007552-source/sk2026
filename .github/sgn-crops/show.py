"""Read the exact scan and enlarge the original printed table."""
import base64
from io import BytesIO
from urllib.request import urlopen

from PIL import Image

source = "https://raw.githubusercontent.com/a15888007552-source/sk2026/4402b00a349d06bec35a22bd0f6b8f1fe52e8d8a/pages/sgn"
targets = [
    ("v01/0159", "v01-farming", (260, 241, 819, 1124), 90, 1.3),
    ("v09/0067", "v09-livestock", (188, 445, 739, 1115), 90, 1.4),
    ("v13/0152", "v13-nursery-head", (195, 441, 825, 683), 0, 2),
    ("v13/0152", "v13-nursery-notes", (328, 690, 826, 834), 0, 2),
]
for scan, label, box, angle, scale in targets:
    with urlopen(f"{source}/{scan}.webp", timeout=35) as response:
        img = Image.open(BytesIO(response.read())).convert("L").crop(box)
    if angle:
        img = img.transpose(Image.Transpose.ROTATE_90)
    img = img.resize((round(img.width * scale), round(img.height * scale)), Image.Resampling.BICUBIC)
    buffer = BytesIO()
    img.save(buffer, format="JPEG", quality=72, optimize=True)
    encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
    print(f"SGN_CROP_INFO {label} {len(encoded)}")
    for offset in range(0, len(encoded), 2600):
        print(f"SGN_CROP {label} {offset // 2600} {encoded[offset:offset + 2600]}")
