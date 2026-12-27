"""The map pictures in tests/fixtures/tiles are the ones that tests/made_tiles.py draws, and none was fetched from a map."""

import pytest
from PIL import Image

from tests import made_tiles

DRAWN = made_tiles.pictures()


def test_there_is_no_other_picture():
    assert {f.name for f in made_tiles.HERE.iterdir()} == set(DRAWN) and len(DRAWN) == 11


@pytest.mark.parametrize("name", [n for n in DRAWN if n.endswith("png")])
def test_the_picture_is_what_the_program_draws(name):
    with Image.open(made_tiles.HERE / name) as kept:
        assert (kept.size, kept.mode) == ((256, 256), DRAWN[name].mode)
        assert kept.convert("RGBA").tobytes() == DRAWN[name].convert("RGBA").tobytes(), "after a deliberate change: python -m tests.made_tiles"


def test_the_jpeg_too_as_near_as_a_jpeg_comes():
    [name] = [n for n in DRAWN if n.endswith("jpg")]
    with Image.open(made_tiles.HERE / name) as kept:
        pairs = zip(kept.convert("L").resize((8, 8)).tobytes(), DRAWN[name].convert("L").resize((8, 8)).tobytes())
        assert kept.size == (256, 256) and all(abs(a - b) <= 6 for a, b in pairs)
