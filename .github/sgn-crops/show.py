"""Crop the exact site scan without OCR or image synthesis."""
import base64
import io
from PIL import Image
import requests

base = "https://raw.githubusercontent.com/a15888007552-source/sk2026/main/pages/sgn"
targets = {
    "v14/0383": {"pension-left": (65,360,385,925), "pension-center": (350,360,655,925), "pension-right": (620,360,970,925)},
    "v06/0470": {"policy-top": (150,190,885,655)},
    "v13/0338": {"subtotal": (380,515,482,665)},
}
for scan, regions in targets.items():
    response = requests.get(f"{base}/{scan}.webp", timeout=(10,30))
    response.raise_for_status()
    original = Image.open(io.BytesIO(response.content)).convert("L")
    for name, box in regions.items():
        crop = original.crop(box)
        output = io.BytesIO()
        crop.resize((crop.width*2,crop.height*2), Image.Resampling.BICUBIC).save(output, format="JPEG", quality=78, optimize=True)
        encoded = base64.b64encode(output.getvalue()).decode("ascii")
        for start in range(0,len(encoded),3000):
            print(f"SGN_CROP {name} {start//3000} {encoded[start:start+3000]}")
