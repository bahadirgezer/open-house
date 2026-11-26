"""Pictures made for the tests, and served the ways property sites serve an agency's photo: no agency's
photo is kept in the repository.

`room(n)` is a picture of a room, its own for each n: a wall in a gradient, a floor, a window and
furniture where n puts them. `as_jpeg`, `as_padded` and `small` re-encode it as such sites do:
a JPEG 736 wide; a WebP padded white to 1200 by 800; a JPEG 320 wide. A
floor plan on a dark ground (`plan`) is what a white pad around it needs two cuts for.
"""

from __future__ import annotations

import io
import random

from PIL import Image, ImageDraw


def room(n: int, size=(960, 640)) -> Image.Image:
    rnd = random.Random(n)
    w, h = size
    img = Image.new("RGB", size)
    d = ImageDraw.Draw(img)
    top, bottom = [rnd.randint(120, 240) for _ in range(3)], [rnd.randint(40, 160) for _ in range(3)]
    horizon = rnd.randint(h // 2, 3 * h // 4)
    for y in range(horizon):
        t = y / horizon
        d.line([(0, y), (w, y)], fill=tuple(int(a + (b - a) * t) for a, b in zip(top, bottom)))
    d.rectangle([0, horizon, w, h], fill=tuple(rnd.randint(60, 140) for _ in range(3)))
    x0, y0 = rnd.randint(40, w // 2), rnd.randint(30, horizon // 3)
    d.rectangle([x0, y0, x0 + rnd.randint(120, 260), y0 + rnd.randint(90, 200)], fill=(235, 240, 250), outline=(90, 80, 70), width=8)
    for _ in range(4):
        x, y = rnd.randint(0, w - 200), rnd.randint(horizon - 120, h - 80)
        d.rectangle([x, y, x + rnd.randint(80, 220), y + rnd.randint(50, 140)], fill=tuple(rnd.randint(10, 250) for _ in range(3)))
    for _ in range(2):
        x, y = rnd.randint(0, w - 160), rnd.randint(0, h - 160)
        d.ellipse([x, y, x + rnd.randint(40, 150), y + rnd.randint(40, 150)], fill=tuple(rnd.randint(10, 250) for _ in range(3)))
    return img


def plan(n: int, size=(900, 700)) -> Image.Image:
    """A 3D floor plan as agencies show one: rooms drawn on a dark ground."""
    rnd = random.Random(1000 + n)
    img = Image.new("RGB", size, (28, 30, 34))
    d = ImageDraw.Draw(img)
    w, h = size
    for _ in range(6):
        x, y = rnd.randint(60, w - 260), rnd.randint(60, h - 220)
        d.rectangle([x, y, x + rnd.randint(120, 220), y + rnd.randint(100, 180)], fill=tuple(rnd.randint(120, 230) for _ in range(3)),
                    outline=(250, 250, 250), width=6)
    return img


def _bytes(img: Image.Image, fmt: str, **kw) -> bytes:
    out = io.BytesIO()
    img.save(out, fmt, **kw)
    return out.getvalue()


def _width(img: Image.Image, w: int) -> Image.Image:
    return img.resize((w, round(img.height * w / img.width)), Image.Resampling.LANCZOS)


def as_jpeg(img: Image.Image) -> bytes:
    return _bytes(_width(img, 736), "JPEG", quality=85)


def as_padded(img: Image.Image) -> bytes:
    """Fitted inside 1200 by 800 and padded white to it, as a WebP."""
    scale = min(1200 / img.width, 800 / img.height)
    inner = img.resize((round(img.width * scale), round(img.height * scale)), Image.Resampling.LANCZOS)
    pad = Image.new("RGB", (1200, 800), (255, 255, 255))
    pad.paste(inner, ((1200 - inner.width) // 2, (800 - inner.height) // 2))
    return _bytes(pad, "WEBP", quality=75)


def small(img: Image.Image) -> bytes:
    return _bytes(_width(img, 320), "JPEG", quality=70)
