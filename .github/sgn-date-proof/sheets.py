import base64
import io
import json
import sys
import urllib.request
from PIL import Image, ImageDraw, ImageOps

URL = "https://raw.githubusercontent.com/a15888007552-source/sk2026/88bf4170b4224f203d8a51955ec582f5a8fb3988/pages/sgn"
with open(".github/sgn-date-proof/regions.json") as source:
    regions = json.load(source)
group = int(sys.argv[1])
part = regions[group*10:group*10+10]
row_height = 82
sheet = Image.new("L", (900, row_height * len(part)), 255)
legend = ImageDraw.Draw(sheet)
for row, (volume, page, box) in enumerate(part):
    with urllib.request.urlopen(f"{URL}/v{volume:02}/{page:04}.webp", timeout=20) as response:
        raw = Image.open(io.BytesIO(response.read())).convert("L")
    w, h = raw.size
    x0,y0,x1,y1 = box
    tile = ImageOps.autocontrast(raw.crop((max(0,round(w*x0)-10), max(0,round(h*y0)-4), min(w,round(w*x1)+10), min(h,round(h*y1)+4))), cutoff=.2)
    scale = min(2.6, 790/tile.width, 68/tile.height)
    tile = tile.resize((round(tile.width*scale), round(tile.height*scale)), Image.Resampling.LANCZOS)
    y = row*row_height
    legend.text((10,y+29),f"V{volume:02} / {page:04}",fill=0)
    sheet.paste(tile, (96, y+(row_height-tile.height)//2))
    legend.line((0,y+row_height-1,899,y+row_height-1),fill=211)
out=io.BytesIO()
sheet.save(out,format="JPEG",quality=82,optimize=True)
data=base64.b64encode(out.getvalue()).decode()
print("SHEET_START", group, len(data))
for i in range(0,len(data),2000):
    print("SHEET_DATA "+data[i:i+2000])
print("SHEET_END")
