"""Example homes for a local site, as a run finds them: a collect file for `house load`, and their photos where a run keeps those it has fetched.

    python -m bench.example_collect [NAME...]        by default 02-honest-one and 06-another-flats-photos

Their ads stand on addresses that do not exist, so no run could fetch their photos. It writes out/examples.json and out/photos/<home>/, and asks nobody.
"""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

from bench import examples
from house import load, photos

NAMES = ("02-honest-one", "06-another-flats-photos")


def write(names: tuple[str, ...], out: Path) -> Path:
    homes = examples.homes()
    if strange := [n for n in names if n not in homes]:
        raise SystemExit(f"no example home called {', '.join(strange)}. There are {', '.join(homes)}")
    ads = []
    for name in names:
        live = [ad for i, ad in homes[name].ads if i not in homes[name].gone]
        ads += [ad.to_dict() for ad in live]
        for ad in live:      # which of its ads a home is made of, the load decides
            folder = out / "photos" / load.new_home_id(ad.key)
            urls = photos.photo_urls({"listings": [{"data": a.to_dict()} for a in live]})[:photos.FETCH]
            folder.mkdir(parents=True, exist_ok=True)
            files = [folder / f"{n:02d}.jpg" for n in range(1, len(urls) + 1)]
            for url, file in zip(urls, files):
                shutil.copyfile(homes[name].shot(url), file)
            (folder / "photos.json").write_text(json.dumps({"files": [str(f) for f in files], "urls": urls}), encoding="utf-8")
    file = out / "examples.json"
    file.write_text(json.dumps({"listings": ads}, ensure_ascii=False), encoding="utf-8")
    return file


if __name__ == "__main__":
    print(f"{write(tuple(sys.argv[1:]) or NAMES, Path('out'))} is written, and the photos beside it")
