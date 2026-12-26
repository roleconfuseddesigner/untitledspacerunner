"""Cuts a painted sheet into card pictures: python3 scripts/cut-cards.py sheet.png

The sheet is a grid of pictures on plain paper, eight across, in the order
below. "-" skips one. Needs Pillow and numpy. Only the pixels are kept, so no
details about who made the file end up in the public repo.
"""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ORDER = """battery blades-gold blades drones-gold drones guns laser-gold laser
lens lightning-gold lightning magnet nova plating powder ram
rockets-gold rockets rush seeker shield slow town-bell town-dock
town-lookout town-observatory town-smith town-storm town-wall wave-gold wave -""".split()
WIDE = 360


def runs(v, least):
    out, start = [], None
    for i, on in enumerate([*(v > 0.45), False]):
        if on and start is None:
            start = i
        elif not on and start is not None:
            if i - start > least:
                out.append((start, i))
            start = None
    return out


sheet = Image.open(sys.argv[1]).convert("RGB")
a = np.asarray(sheet).astype(int)
paper = np.median(np.concatenate([a[:3].reshape(-1, 3), a[-3:].reshape(-1, 3)]), axis=0)
inked = np.abs(a - paper).sum(2) > 60
least = sheet.width / 40
cells = [(x, y) for y in runs(inked.mean(1), least) for x in runs(inked.mean(0), least)]
assert len(cells) == len(ORDER), f"Found {len(cells)} pictures, expected {len(ORDER)}"
for name, ((x0, x1), (y0, y1)) in zip(ORDER, cells):
    if name == "-":
        continue
    art = sheet.crop((x0 - 3, y0 - 3, x1 + 3, y1 + 3))
    # Paper that reaches the edge is see-through. Paper-coloured paint inside stays.
    far = np.abs(np.asarray(art).astype(int) - paper).sum(2)
    mask = Image.fromarray(np.where(far > 70, 255, 0).astype("uint8"))
    for x in range(0, art.width):
        for y in (0, art.height - 1):
            if mask.getpixel((x, y)) == 0:
                ImageDraw.floodfill(mask, (x, y), 128)
    alpha = mask.point(lambda v: 0 if v == 128 else 255).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    size = (WIDE, round(WIDE * art.height / art.width))
    art = art.resize(size, Image.LANCZOS).filter(ImageFilter.UnsharpMask(1.6, 70, 2))
    art.putalpha(alpha.resize(size, Image.LANCZOS))
    art.save(f"src/demos/art/{name}.webp", quality=84, method=6)
