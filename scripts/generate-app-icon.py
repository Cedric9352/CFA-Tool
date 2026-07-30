from pathlib import Path
from PIL import Image, ImageDraw

SIZE = 1024
OUT = Path(__file__).resolve().parents[1] / "src-tauri" / "app-icon.png"

image = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(image)

# Dark ink rounded tile matching the desktop brand.
tile = (72, 72, 952, 952)
draw.rounded_rectangle(tile, radius=210, fill="#202421")

# Subtle inner frame keeps the icon legible at taskbar/title-bar sizes.
draw.rounded_rectangle((108, 108, 916, 916), radius=172, outline="#A87828", width=18)

# Three gold book spines: a simple library mark that remains clear at 16 px.
gold = "#D0A552"
dark_gold = "#A87828"
books = [
    (250, 292, 382, 754, -5),
    (424, 238, 568, 754, 0),
    (616, 326, 754, 754, 5),
]
for left, top, right, bottom, slant in books:
    polygon = [
        (left + max(slant, 0), top),
        (right + max(slant, 0), top),
        (right - max(-slant, 0), bottom),
        (left - max(-slant, 0), bottom),
    ]
    draw.rounded_rectangle((left, top, right, bottom), radius=34, fill=gold)
    draw.rectangle((left + 28, top + 72, right - 28, top + 92), fill="#202421")
    draw.rectangle((left + 28, bottom - 96, right - 28, bottom - 76), fill="#202421")

# Shelf/base line.
draw.rounded_rectangle((206, 774, 798, 826), radius=26, fill=dark_gold)

OUT.parent.mkdir(parents=True, exist_ok=True)
image.save(OUT, "PNG", optimize=True)
print(OUT)
