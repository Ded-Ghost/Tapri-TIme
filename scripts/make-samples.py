"""
Generate sample bills for demos and OCR evaluation.

    python scripts/make-samples.py

Writes PNG/JPG images to public/samples/ (served at /samples/...) and the
ground truth for each one to scripts/samples/*.expected.json. Every amount on
these bills is made up; the shops are fictional.
"""
import json
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "samples")
TRUTH = os.path.join(ROOT, "scripts", "samples")
FONT_DIR = os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts")


def font(name, size):
    for candidate in (os.path.join(FONT_DIR, name), name):
        try:
            return ImageFont.truetype(candidate, size)
        except OSError:
            pass
    return ImageFont.load_default()


def render(lines, width_chars=36, size=24, bold_lines=(), center_lines=()):
    regular = font("consola.ttf", size)
    bold = font("consolab.ttf", size)
    char_w = regular.getbbox("M")[2]
    line_h = int(size * 1.45)
    pad = 36
    img = Image.new("L", (width_chars * char_w + pad * 2, len(lines) * line_h + pad * 2), 255)
    d = ImageDraw.Draw(img)
    for i, line in enumerate(lines):
        text = line.center(width_chars) if i in center_lines else line
        d.text((pad, pad + i * line_h), text, fill=18, font=bold if i in bold_lines else regular)
    return img


def row(name, qty, rate, amt, w=36):
    left = f"{name}"
    right = f"{qty:>3} {rate:>7} {amt:>8}" if rate else f"{qty:>3} {amt:>8}"
    return left + " " * max(1, w - len(left) - len(right)) + right


def kv(label, value, w=36):
    return label + " " * max(1, w - len(label) - len(value)) + value


def save_truth(name, merchant, items, charges, total):
    os.makedirs(TRUTH, exist_ok=True)
    with open(os.path.join(TRUTH, f"{name}.expected.json"), "w", encoding="utf8") as f:
        json.dump(
            {
                "merchant": merchant,
                "items": [{"name": n, "quantity": q, "lineTotal": a} for n, q, a in items],
                "charges": [{"kind": k, "amount": a} for k, a in charges],
                "printedTotal": total,
            },
            f,
            indent=2,
        )


def tapri_bill():
    sep = "-" * 36
    lines = [
        "RAJU TEA STALL",
        "Plot 42, Patia Main Road",
        "Bhubaneswar, Odisha - 751024",
        "Ph: 9876543210",
        "GSTIN: 21ABCDE1234F1Z5",
        sep,
        kv("Bill No: 482", "Date: 12/12/2026"),
        kv("Table: 3", "Time: 17:45"),
        sep,
        kv("Item", "Qty    Rate      Amt"),
        sep,
        row("Masala Chai", 5, "20.00", "100.00"),
        row("Bun Maska", 2, "40.00", "80.00"),
        row("Samosa Pav", 4, "30.00", "120.00"),
        "Cheese Grill Sandwich",
        row("", 1, "140.00", "140.00"),
        row("Cold Coffee", 1, "90.00", "90.00"),
        sep,
        kv("Sub Total", "530.00"),
        kv("CGST @2.5%", "13.25"),
        kv("SGST @2.5%", "13.25"),
        kv("Round Off", "-0.50"),
        sep,
        kv("GRAND TOTAL", "556.00"),
        sep,
        "Thank you! Visit again",
    ]
    img = render(lines, bold_lines={0, 23}, center_lines={0, 1, 2, 3, 4, 25})
    img.save(os.path.join(OUT, "raju-tea-stall.png"))
    save_truth(
        "raju-tea-stall",
        "Raju Tea Stall",
        [("Masala Chai", 5, 10000), ("Bun Maska", 2, 8000), ("Samosa Pav", 4, 12000), ("Cheese Grill Sandwich", 1, 14000), ("Cold Coffee", 1, 9000)],
        [("tax", 1325), ("tax", 1325), ("roundoff", -50)],
        55600,
    )


def restaurant_bill():
    sep = "=" * 36
    lines = [
        "THE MOMO CORNER",
        "Shop 7, Saheed Nagar Market",
        "Bhubaneswar 751007",
        "Tel: 0674-2541234",
        "TAX INVOICE",
        kv("Inv: MC/2026/1187", "12-Dec-26 20:14"),
        kv("Steward: Ravi", "Covers: 4"),
        sep,
        kv("Description", "Qty   Amount"),
        sep,
        row("Veg Steamed Momos", 2, None, "240.00"),
        row("Chicken Fried Momos", 1, None, "180.00"),
        row("Thukpa", 2, None, "300.00"),
        row("Lemon Iced Tea", 3, None, "225.00"),
        row("Brownie With Ice Cream", 1, None, "160.00"),
        sep,
        kv("Food Total", "1105.00"),
        kv("Discount 10%", "-110.50"),
        kv("Service Charge 5%", "49.73"),
        kv("CGST 2.5%", "26.11"),
        kv("SGST 2.5%", "26.11"),
        kv("Round Off", "-0.45"),
        sep,
        kv("NET PAYABLE", "1096.00"),
        sep,
        "Have a momo-licious day!",
    ]
    img = render(lines, bold_lines={0, 4, 23}, center_lines={0, 1, 2, 3, 4, 25})
    img.save(os.path.join(OUT, "momo-corner.png"))
    save_truth(
        "momo-corner",
        "The Momo Corner",
        [("Veg Steamed Momos", 2, 24000), ("Chicken Fried Momos", 1, 18000), ("Thukpa", 2, 30000), ("Lemon Iced Tea", 3, 22500), ("Brownie With Ice Cream", 1, 16000)],
        [("discount", -11050), ("service", 4973), ("tax", 2611), ("tax", 2611), ("roundoff", -45)],
        109600,
    )


def phone_photo_bill():
    """A small canteen chit photographed on a table: tilted, shadowed, noisy, JPEG."""
    lines = [
        "SHARMA JI KI CANTEEN",
        "Near KIIT Gate 3, Bhubaneswar",
        "PIN 751024  Mob 9437012345",
        "Date 13/12/26",
        "-" * 30,
        kv("Item", "Qty   Amt", 30),
        "-" * 30,
        row("Cutting Chai", 6, None, "60", 30),
        row("Vada Pav", 3, None, "75", 30),
        row("Maggi", 2, None, "90", 30),
        row("Bread Omelette", 2, None, "80", 30),
        row("Nimbu Soda", 1, None, "30", 30),
        "-" * 30,
        kv("TOTAL", "335", 30),
    ]
    paper = render(lines, width_chars=30, size=26, bold_lines={0, 13}, center_lines={0, 1, 2}).convert("RGB")
    # warm paper tint
    tint = Image.new("RGB", paper.size, (250, 244, 228))
    paper = Image.blend(paper, tint, 0.0)
    paper = Image.composite(paper, tint, paper.convert("L").point(lambda v: 255 if v < 200 else 0))

    random.seed(7)
    table = Image.new("RGB", (paper.width + 260, paper.height + 260), (120, 84, 56))
    td = ImageDraw.Draw(table)
    for y in range(0, table.height, 6):  # wood grain
        shade = 100 + int(18 * math.sin(y / 23.0)) + random.randint(-6, 6)
        td.line([(0, y), (table.width, y)], fill=(shade + 24, shade - 8, shade - 34), width=6)
    rotated = paper.rotate(-2.2, expand=True, fillcolor=(0, 0, 0), resample=Image.BICUBIC)
    mask = Image.new("L", paper.size, 255).rotate(-2.2, expand=True, fillcolor=0)
    table.paste(rotated, (130, 110), mask)

    # uneven lighting: shadow falling from the top-right
    w, h = table.size
    shadow = Image.new("L", (w, h))
    sp = shadow.load()
    for y in range(h):
        for x in range(0, w, 1):
            sp[x, y] = int(max(0, min(255, 255 - 120 * (x / w) * (1 - y / h) - 25)))
    table = Image.composite(table, Image.new("RGB", (w, h), (0, 0, 0)), shadow)

    # sensor noise + slight blur, then a smaller, compressed phone-ish JPEG
    noise = Image.effect_noise((w, h), 22).convert("RGB")
    table = Image.blend(table, noise, 0.08).filter(ImageFilter.GaussianBlur(0.9))
    table = table.resize((int(w * 0.8), int(h * 0.8)), Image.BILINEAR)
    table.save(os.path.join(OUT, "sharma-canteen-photo.jpg"), quality=72)
    save_truth(
        "sharma-canteen-photo",
        "Sharma Ji Ki Canteen",
        [("Cutting Chai", 6, 6000), ("Vada Pav", 3, 7500), ("Maggi", 2, 9000), ("Bread Omelette", 2, 8000), ("Nimbu Soda", 1, 3000)],
        [],
        33500,
    )


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    tapri_bill()
    restaurant_bill()
    phone_photo_bill()
    print("samples written to", OUT)
