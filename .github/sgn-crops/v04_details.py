from pathlib import Path
from PIL import Image
boxes = {
    "453-location": (254, 968, 835, 1072),
    "453-signature": (605, 507, 783, 594),
    "454-table": (175, 453, 745, 655),
    "458-names": (180, 398, 760, 614),
}
out = Path(".github/sgn-crops/v04")
out.mkdir(parents=True, exist_ok=True)
for name, box in boxes.items():
    page = Path("pages/sgn/v04") / ("0" + name[:3] + ".webp")
    with Image.open(page) as image:
        crop = image.crop(box)
        crop.resize((crop.width * 2, crop.height * 2), Image.Resampling.BICUBIC).save(out / (name + ".webp"), quality=93)
