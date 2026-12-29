"""Example homes for a local site, as a run finds them: a collect file for `house load`, and their photos where a run keeps those it has fetched.

    python -m bench.example_collect [NAME...]        by default 14-bright-flat and 07-leased-land

`house setup --local --example` puts the two in (house/here.py). Their ads stand on addresses that do not exist. Their photos stand in the public repository on
GitHub, so a browser that opens their page can show them, as it shows a real ad's from its site. The run gets the copies in examples/photos/, and fetches none.
It writes out/examples.json and out/photos/<home>/, and asks nobody.
"""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

from bench import examples
from house import load, photos

NAMES = ("14-bright-flat", "07-leased-land")
PHOTOS = "https://raw.githubusercontent.com/bahadirgezer/open-house/main/examples/photos"


def write(names: tuple[str, ...], out: Path) -> Path:
    homes = examples.homes()
    if strange := [n for n in names if n not in homes]:
        raise SystemExit(f"no example home called {', '.join(strange)}. There are {', '.join(homes)}")
    ads = []
    for name in names:
        live = [ad for i, ad in homes[name].ads if i not in homes[name].gone]
        shown = [{**ad.to_dict(), "photos": [f"{PHOTOS}/{name}/{homes[name].shot(url).name}" for url in ad.photos]} for ad in live]
        ads += shown
        for ad in live:      # which of its ads a home is made of, the load decides
            folder = out / "photos" / load.new_home_id(ad.key)
            urls = photos.photo_urls({"listings": [{"data": s} for s in shown]})[:photos.FETCH]
            folder.mkdir(parents=True, exist_ok=True)
            files = [folder / f"{n:02d}.jpg" for n in range(1, len(urls) + 1)]
            for url, file in zip(urls, files):
                shutil.copyfile(homes[name].shot(url), file)
            named = [str(f.relative_to(out.parent)) for f in files]      # from the folder that a run is typed in
            (folder / "photos.json").write_text(json.dumps({"files": named, "urls": urls}), encoding="utf-8")
    file = out / "examples.json"
    file.write_text(json.dumps({"listings": ads}, ensure_ascii=False), encoding="utf-8")
    return file


if __name__ == "__main__":
    print(f"{write(tuple(sys.argv[1:]) or NAMES, Path('out'))} is written, and the photos beside it")
