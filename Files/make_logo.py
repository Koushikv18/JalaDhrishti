"""Turn the flat two-colour logo into transparent PNG variants for the web app."""
import sys
import numpy as np
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
a = np.asarray(Image.open(src).convert("RGB")).astype(float)
# Measure the two colours: background from the image border, ink from the darkest pixels.
border = np.concatenate([a[:8].reshape(-1, 3), a[-8:].reshape(-1, 3), a[:, :8].reshape(-1, 3), a[:, -8:].reshape(-1, 3)])
bg = np.median(border, axis=0)
lum = a.sum(axis=2)
ink = np.median(a[lum <= np.percentile(lum, 5)], axis=0)
# Alpha = how far each pixel has moved from the background towards the ink colour (keeps anti-aliasing).
t = ((a - bg) @ (ink - bg)) / ((ink - bg) @ (ink - bg))
alpha = np.clip(t, 0, 1)
ys, xs = np.nonzero(alpha > 0.02)
pad = 24
y0, y1 = max(ys.min() - pad, 0), min(ys.max() + pad, a.shape[0])
x0, x1 = max(xs.min() - pad, 0), min(xs.max() + pad, a.shape[1])
alpha = alpha[y0:y1, x0:x1]

def variant(rgb, name, width=None):
    img = np.zeros(alpha.shape + (4,), dtype=np.uint8)
    img[..., :3] = rgb
    img[..., 3] = (alpha * 255).round().astype(np.uint8)
    im = Image.fromarray(img, "RGBA")
    if width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im.save(f"{out}/{name}", optimize=True)
    print(name, im.size)

variant(tuple(int(v) for v in ink), "logo.png", 480)          # original brown, transparent
variant((243, 234, 216), "logo-light.png", 480)  # reversed for dark backgrounds

# Square icons: the full mark centred on the brand's light blue.
def icon(size, name, radius_frac=0.22):
    mark = Image.open(f"{out}/logo.png")
    tile = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    bgimg = Image.new("RGBA", (size, size), tuple(int(v) for v in bg) + (255,))
    mask = Image.new("L", (size, size), 0)
    from PIL import ImageDraw
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * radius_frac), fill=255)
    tile.paste(bgimg, (0, 0), mask)
    w = int(size * 0.92)
    m = mark.resize((w, round(mark.height * w / mark.width)), Image.LANCZOS)
    tile.alpha_composite(m, ((size - m.width) // 2, (size - m.height) // 2))
    tile.save(f"{out}/{name}", optimize=True)
    print(name, tile.size)

icon(64, "favicon.png")
icon(180, "apple-touch-icon.png", 0.0)
