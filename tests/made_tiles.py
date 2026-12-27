"""Draws the eleven map pictures that the tests of the site's relay stand on (site/worker/tiles.test.ts): nobody's map, in the size, the kind and the
manner of each of the seven sources, by the name of a square in Mechelen or in Brussels.

    python -m tests.made_tiles       writes them into tests/fixtures/tiles

What matters of them: 256 by 256; PNG with four channels, OpenStreetMap Belgium's with a palette, the satellite's a JPEG; the two of a place that the
map does not cover fully clear; and Brussels' noise with its loud road along the bottom, so that a picture cut short would show a quiet place."""

from __future__ import annotations

import random
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).parent / "fixtures" / "tiles"
MANY = 256
CLEAR = (0, 0, 0, 0)


def grain(image: Image.Image, by: int, seed: int) -> Image.Image:
    """A little unevenness, as a photo has it."""
    lot, dots = random.Random(seed), image.load()
    for y in range(MANY):
        for x in range(MANY):
            if (much := lot.randint(-by, by)) and lot.random() < 0.5:
                dots[x, y] = (*(min(255, max(0, v + much)) for v in dots[x, y][:3]), *dots[x, y][3:])
    return image


def streets(draw: ImageDraw.ImageDraw, ground, road, house, step: int) -> None:
    """A made-up town: a road every `step` pixels each way, and houses side by side along them."""
    draw.rectangle((0, 0, MANY, MANY), fill=ground)
    lot = random.Random(step)
    for y in range(0, MANY, step):
        for x in range(0, MANY, step):
            for k in range(3):
                wide = (step - 10) // 3
                draw.rectangle((x + 8 + k * wide, y + 9, x + 6 + (k + 1) * wide, y + 9 + lot.randint(step // 5, step // 3)), fill=house)
        draw.rectangle((0, y, MANY, y + 5), fill=road)
    for x in range(0, MANY, step):
        draw.rectangle((x, 0, x + 5, MANY), fill=road)


def town(ground, road, house, step: int, by: int = 0) -> Image.Image:
    image = Image.new("RGBA", (MANY, MANY))
    streets(ImageDraw.Draw(image), ground, road, house, step)
    return grain(image, by, step) if by else image


def noise(road_at: int, wide: int, seed: int) -> Image.Image:
    """Bands of noise beside a road that runs from left to right at `road_at`, the loudest nearest; clear where it is quiet."""
    bands = [(0, (128, 20, 60, 255)), (1, (214, 40, 40, 255)), (2, (240, 120, 40, 255)), (3, (250, 200, 80, 255))]
    image, lot = Image.new("RGBA", (MANY, MANY), CLEAR), random.Random(seed)
    dots = image.load()
    for x in range(MANY):
        for y in range(MANY):
            far = (abs(y - road_at) + lot.randint(-3, 3)) // wide
            dots[x, y] = next((ink for n, ink in bands if far == n), CLEAR) if far >= 0 else bands[0][1]
    return image


def flood(cell: int, seed: int) -> Image.Image:
    """Cells in three blues where rain gathers, clear elsewhere."""
    image, lot = Image.new("RGBA", (MANY, MANY), CLEAR), random.Random(seed)
    draw = ImageDraw.Draw(image)
    for y in range(0, MANY, cell):
        for x in range(0, MANY, cell):
            if lot.random() < 0.3:
                draw.rectangle((x, y, x + cell - 1, y + cell - 1), fill=lot.choice([(200, 220, 250, 255), (110, 160, 230, 255), (20, 70, 180, 255)]))
    return image


def pictures() -> dict[str, Image.Image]:
    """Each by its file's name: the layer, the zoom, the column and the row."""
    clear = Image.new("RGBA", (MANY, MANY), CLEAR)
    return {
        "aerial-18-134334-87727.png": town((104, 128, 84, 255), (142, 142, 144, 255), (150, 92, 72, 255), 64, 9),
        "cloudless-12-2098-1370.jpg": town((96, 118, 78, 255), (120, 116, 108, 255), (134, 122, 110, 255), 16, 12).convert("RGB"),
        "flood-16-33583-21931.png": flood(4, 16),
        "flood-17-67120-43968.png": clear,                       # in Brussels, which the flood map does not cover
        "flood-18-134334-87727.png": flood(8, 18),
        "noise-17-67167-43863.png": noise(128, 24, 17),
        "noise-bxl-16-33560-21984.png": noise(236, 40, 16),      # the loud road along the bottom
        "noise-bxl-17-67167-43863.png": clear,                   # outside Brussels
        "noise-bxl-18-134241-87936.png": noise(60, 30, 18),
        "osm-be-15-16791-10965.png": town((242, 239, 233, 255), (255, 255, 255, 255), (217, 208, 201, 255), 32).convert("RGB").quantize(16),
        "plan-grey-17-67167-43863.png": town((246, 246, 246, 255), (255, 255, 255, 255), (206, 206, 206, 255), 48),
    }


if __name__ == "__main__":
    HERE.mkdir(exist_ok=True)
    for name, image in pictures().items():
        image.save(HERE / name, **({"quality": 85} if name.endswith("jpg") else {}))
        print(name, (HERE / name).stat().st_size)
