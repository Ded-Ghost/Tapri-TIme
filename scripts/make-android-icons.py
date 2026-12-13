"""
Draw the Chai Maths launcher icons and splash for the Android app.

    python scripts/make-android-icons.py

Writes into android/app/src/main/res: legacy + round launcher icons, adaptive
icon foregrounds, and the splash logo. Everything is drawn here (a cutting-chai
glass with steam), so no external assets are needed.
"""
import math
import os

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(ROOT, "android", "app", "src", "main", "res")
S = 1024  # master canvas size

BROWN_TOP = (156, 90, 46)
BROWN_BOTTOM = (201, 138, 85)


def glass(size, scale=1.0):
    """Transparent canvas with the chai glass centred, occupying `scale` of the height."""
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    h = 560 * scale
    top_w = 400 * scale
    bot_w = 300 * scale
    cx, cy = S / 2, S / 2 + 60 * scale
    y0, y1 = cy - h / 2, cy + h / 2

    # steam
    for i, dx in enumerate((-110, 0, 110)):
        x = cx + dx * scale
        pts = []
        for t in range(0, 41):
            yy = y0 - 40 * scale - t * 5 * scale
            pts.append((x + 22 * scale * math.sin(t / 6 + i), yy))
        d.line(pts, fill=(255, 246, 234, 210), width=int(26 * scale), joint="curve")

    def trapezoid(inset, top_off):
        return [
            (cx - top_w / 2 + inset, y0 + top_off),
            (cx + top_w / 2 - inset, y0 + top_off),
            (cx + bot_w / 2 - inset, y1 - inset),
            (cx - bot_w / 2 + inset, y1 - inset),
        ]

    d.polygon(trapezoid(0, 0), fill=(244, 233, 220, 255))  # glass
    d.polygon(trapezoid(26 * scale, 110 * scale), fill=(196, 122, 58, 255))  # tea
    foam = trapezoid(26 * scale, 110 * scale)
    d.polygon([foam[0], foam[1], (foam[1][0] - 6 * scale, foam[1][1] + 50 * scale), (foam[0][0] + 6 * scale, foam[0][1] + 50 * scale)], fill=(227, 181, 131, 255))
    for k in (-1, -0.33, 0.33, 1):  # glass ridges
        xt = cx + k * (top_w / 2 - 60 * scale)
        xb = cx + k * (bot_w / 2 - 50 * scale)
        d.line([(xt, y0 + 180 * scale), (xb, y1 - 50 * scale)], fill=(169, 98, 42, 120), width=int(10 * scale))
    d.line([(cx - top_w / 2, y0), (cx + top_w / 2, y0)], fill=(155, 118, 86, 255), width=int(14 * scale))
    return img.resize((size, size), Image.LANCZOS)


def background(size, shape):
    bg = Image.new("RGBA", (S, S))
    d = ImageDraw.Draw(bg)
    for y in range(S):
        t = y / S
        d.line([(0, y), (S, y)], fill=tuple(int(a + (b - a) * t) for a, b in zip(BROWN_TOP, BROWN_BOTTOM)) + (255,))
    mask = Image.new("L", (S, S), 0)
    md = ImageDraw.Draw(mask)
    if shape == "circle":
        md.ellipse([0, 0, S - 1, S - 1], fill=255)
    else:
        md.rounded_rectangle([0, 0, S - 1, S - 1], radius=220, fill=255)
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    out.paste(bg, (0, 0), mask)
    return out


def save(img, *parts):
    path = os.path.join(RES, *parts)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path)


DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}

if __name__ == "__main__":
    master_glass = glass(S, 0.78)
    for shape, name in (("square", "ic_launcher.png"), ("circle", "ic_launcher_round.png")):
        icon = Image.alpha_composite(background(S, shape), master_glass)
        for dens, f in DENSITIES.items():
            save(icon.resize((int(48 * f), int(48 * f)), Image.LANCZOS), f"mipmap-{dens}", name)

    # Adaptive foreground: 108dp canvas, artwork inside the central 66dp safe zone.
    fg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    inner = glass(int(S * 66 / 108), 1.1)
    fg.paste(inner, ((S - inner.width) // 2, (S - inner.height) // 2), inner)
    for dens, f in DENSITIES.items():
        save(fg.resize((int(108 * f), int(108 * f)), Image.LANCZOS), f"mipmap-{dens}", "ic_launcher_foreground.png")

    # Splash logo (shown centred on a brown background by drawable/splash.xml).
    save(glass(288, 0.9), "drawable-nodpi", "splash_logo.png")
    print("icons written to", RES)
