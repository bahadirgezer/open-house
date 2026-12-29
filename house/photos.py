"""A home's photos: on disk for its judge to look at, and as prints for telling one ad's photos in
another.

Each photo URL of the home's listings (at most MAX_PHOTOS) is fetched to ``<folder>/NN.jpg``
(``.png``, ``.webp`` or ``.gif`` when that is what came), as it came: not resized, not
re-encoded. With the project's honest User-Agent, one request a second per host, ``https`` only,
at most ``max_bytes`` a file, and a file already there is not fetched again. What could not be
fetched is written down beside the photos (``photos.json``), so a judge is told "12 of 20 photos
could be read" and never left to assume it saw them all.

A print (`photo_print`) is 128 bits that stay nearly the same however a portal re-encodes, scales
or pads a picture, and differ in about half their bits for another picture. An agency uploads one
set of pictures to every portal it uses and each portal re-encodes them, so neither the URLs nor
the bytes are the same, but the prints are: house/identity.py reads them where no address says
which home an ad is. `print_photos` fetches photos the same way as above and keeps only their
prints; nothing is written to disk.
"""

from __future__ import annotations

import io
import json
import time
from pathlib import Path
from urllib.parse import urlsplit

import httpx

from house.fetch import ConfigError, property_client

MAX_PHOTOS = 40   # photo URLs a home's input names, and photos of an ad that are printed
FETCH = 12        # photos fetched for its judge: the ad's first, in its order. Each photo is read by the
                  # judge and costs it as much as a page of text; the first dozen show the home.
MAX_BYTES = 15_000_000
PER_HOST = 1.0  # seconds between two requests to one host
# The formats a judge can look at, by content type; anything else is not kept.
KINDS = {"image/jpeg": "jpg", "image/jpg": "jpg", "image/pjpeg": "jpg", "image/png": "png", "image/webp": "webp",
         "image/gif": "gif"}
UNANSWERED = 5    # photos in a row a host could not serve: it is not asked again in that pass


def photo_urls(home: dict) -> list[str]:
    """Every photo of the home's live listings (all listings when every one is gone), in listing
    order, each once, at most MAX_PHOTOS."""
    listings = home.get("listings") or []
    live = [l for l in listings if not l.get("gone")] or listings
    urls: list[str] = []
    for l in live:
        for u in (l.get("data") or {}).get("photos") or []:
            if isinstance(u, str) and u not in urls:
                urls.append(u)
    return urls[:MAX_PHOTOS]


def _host(url: str) -> str:
    """Where to ask for a photo, or a reason to leave this link out."""
    at = urlsplit(url)
    if at.scheme != "https":
        raise ValueError("not https")
    if not at.hostname or at.port == 0 or any(c.isspace() for c in at.hostname):
        raise ValueError("invalid photo address")
    return at.hostname


def fetch_photos(urls: list[str], folder: Path, *, client: httpx.Client | None = None, max_bytes: int = MAX_BYTES,
                 sleep=time.sleep, clock=time.monotonic, most: int = FETCH, give_up: int | None = None, until: float | None = None) -> dict:
    """Fetch the first `most` photos into `folder`; returns (and writes to photos.json) the record of it. `give_up`: a host that could not
    serve that many in a row is asked no more, and the record that is returned says how many photos may come another time (`silent`). `until`:
    from then on, by `clock`, none is asked for any more, and TimeoutError is raised: who sets a time wants them all."""
    folder.mkdir(parents=True, exist_ok=True)
    own = client is None
    client = client or property_client()
    total = len(urls)
    urls = urls[:most]
    before = _record(folder).get("urls") or []
    last: dict[str, float] = {}
    files, failed, silent = [], [], 0
    in_a_row: dict[str, int] = {}
    try:
        for n, url in enumerate(urls, start=1):
            try:
                there = _already(folder, n)
                if there and (n > len(before) or before[n - 1] != url):
                    there.unlink()
                    there = None
                host = _host(url)
                if there:
                    try:
                        _decode(there.read_bytes())
                    except ValueError:
                        there.unlink()
                        raise
                    files.append(str(there))
                    continue
            except (OSError, ValueError) as e:
                failed.append({"n": n, "url": url, "why": str(e)})
                continue
            if give_up is not None and in_a_row.get(host, 0) >= give_up:
                failed.append({"n": n, "url": url, "why": f"not asked: its host could not serve {give_up} in a row"})
                silent += 1
                continue
            if until is not None and clock() >= until:
                raise TimeoutError(f"{len(files)} of its {total} photos came in time")
            wait = last.get(host, -1e9) + PER_HOST - clock()
            if wait > 0:
                sleep(wait)
            last[host] = clock()
            got, why, again = _one(client, url, folder, n, max_bytes)
            in_a_row[host] = in_a_row.get(host, 0) + 1 if again else 0
            silent += again
            if got:
                files.append(str(got))
            else:
                failed.append({"n": n, "url": url, "why": why})
            _write(folder, files, failed, urls[:n], total, most)  # so far: a run killed here skips what it has
    finally:
        if own:
            client.close()
    for stale in folder.iterdir():  # photos beyond the end of a shorter set
        if stale.suffix.lstrip(".") in KINDS.values() and stale.stem.isdigit() and int(stale.stem) > len(urls):
            stale.unlink()
    record = _write(folder, files, failed, urls, total, most)
    return record if give_up is None else {**record, "silent": silent}


def prints_of(record: dict) -> list[dict]:
    """The print of each photo `fetch_photos` put on disk, as the site stores them: {"url", "print"},
    or {"url", "error"} for a file that is no picture it can read. A photo that could not be fetched
    is left out: asking again later may get it. The judge's photos are fetched anyway, so printing
    them costs no request, and the dedupe step does not ask for them again."""
    urls = record.get("urls") or []
    rows = []
    for file in record.get("files") or []:
        path = Path(file)
        if not path.stem.isdigit() or not 1 <= int(path.stem) <= len(urls):
            continue
        url = urls[int(path.stem) - 1]
        try:
            rows.append({"url": url, "print": photo_print(path.read_bytes())})
        except FileNotFoundError:
            continue
        except (ValueError, OSError) as e:
            rows.append({"url": url, "error": str(e)})
    return rows


def note(read: int, of: int, most: int = FETCH) -> str:
    """How many photos the judge could see, and, when the ad has more than are fetched, that this
    is the run's choice and no fault of the ad."""
    fetched = min(of, most)
    return f"{read} of {fetched} photos could be read" + (
        f" (the ad has {of}; only the first {fetched} are fetched)" if of > fetched else "")


def _write(folder: Path, files: list, failed: list, urls: list, of: int, most: int = FETCH) -> dict:
    record = {"of": of, "read": len(files), "files": files, "failed": failed, "urls": urls, "note": note(len(files), of, most)}
    draft = folder / "photos.json.tmp"
    draft.write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    draft.replace(folder / "photos.json")
    return record


def _record(folder: Path) -> dict:
    try:
        return json.loads((folder / "photos.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _already(folder: Path, n: int) -> Path | None:
    for ext in sorted(set(KINDS.values())):
        p = folder / f"{n:02d}.{ext}"
        if p.exists():
            return p
    return None


def _one(client: httpx.Client, url: str, folder: Path, n: int, max_bytes: int) -> tuple[Path | None, str, bool]:
    data, kind, why, again = _get(client, url, max_bytes)
    if data is None:
        return None, why, again
    final = folder / f"{n:02d}.{KINDS[kind]}"
    part = folder / f"{n:02d}.part"
    try:
        _decode(data)
        part.write_bytes(data)
        part.replace(final)
    except (ValueError, OSError) as e:
        return None, str(e), False
    return final, "", False


def _get(client: httpx.Client, url: str, max_bytes: int) -> tuple[bytes | None, str, str, bool]:
    """One photo, read whole: (its bytes, its content type, "", False), or (None, "", why not, whether
    asking again later may get it). Only https; at most `max_bytes`, and no more is read of a photo
    once it is larger."""
    try:
        with client.stream("GET", url) as r:
            if r.url.scheme != "https":
                return None, "", "redirected away from https", False
            if r.status_code != 200:
                return None, "", f"HTTP {r.status_code}", r.status_code not in (404, 410)
            kind = r.headers.get("content-type", "").split(";")[0].strip().lower()
            if not kind.startswith("image/"):
                return None, "", f"not an image ({kind or 'no content type'})", False
            if kind not in KINDS:
                return None, "", f"a format the judge cannot read ({kind})", False
            stated = r.headers.get("content-length", "")
            if stated.isdigit() and int(stated) > max_bytes:
                return None, "", f"larger than {max_bytes} bytes", False
            data = bytearray()
            for chunk in r.iter_bytes():
                data += chunk
                if len(data) > max_bytes:
                    return None, "", f"larger than {max_bytes} bytes", False
            if not data:
                return None, "", "empty", False
            return bytes(data), kind, "", False
    except ConfigError as e:
        return None, "", str(e), True
    except httpx.TransportError as e:
        return None, "", f"connection failed: {type(e).__name__}: {e}"[:300], True
    except (httpx.InvalidURL, httpx.RequestError, ValueError) as e:
        return None, "", f"{type(e).__name__}: {e}"[:300], False


# ---------------------------------------------------------------- prints

def _decode(data: bytes, *, grey: bool = False):
    """Read the pixels. A header alone tells nothing about the rest of the file."""
    from PIL import Image

    try:
        with Image.open(io.BytesIO(data)) as im:
            if grey:
                im.draft("L", (256, 256))     # a JPEG is decoded small and grey: the print needs no more
                return im.convert("L")
            im.load()
    except (OSError, SyntaxError, ValueError, EOFError, Image.DecompressionBombError) as e:
        if not grey and "truncated" in str(e):
            return                            # cut off at its end: a browser shows the rest of it, and so does a model
        raise ValueError(f"not a picture that can be read: {type(e).__name__}") from e


def photo_print(data: bytes) -> str:
    """The print of a photo, as 32 hex characters: a difference hash of the picture in grey, 64 bits
    of which neighbour is lighter across and 64 down, on the picture shrunk to 9 by 8 and 8 by 9.

    A border of one colour is cut first, up to three times: one site pads every photo to 3:2 with
    white, and a 3D floor plan on a dark ground inside that pad needs a second cut. Raises
    ValueError when the bytes are not a picture that can be read."""
    from PIL import Image

    grey = _decode(data, grey=True)
    for _ in range(3):
        cut = _trimmed(grey)
        if cut.size == grey.size:
            break
        grey = cut
    across = grey.resize((9, 8), Image.Resampling.LANCZOS).tobytes()
    down = grey.resize((8, 9), Image.Resampling.LANCZOS).tobytes()
    bits = 0
    for y in range(8):
        for x in range(8):
            bits = (bits << 1) | (across[y * 9 + x] > across[y * 9 + x + 1])
    for y in range(8):
        for x in range(8):
            bits = (bits << 1) | (down[y * 8 + x] > down[(y + 1) * 8 + x])
    return f"{bits:032x}"


def _trimmed(grey):
    """The picture without a border of one colour: the colour two of its corners agree on, cut off
    where the picture differs from it. As it is when there is none, or when what is left would be
    less than 30% of the picture across or down (a picture mostly of that colour)."""
    from PIL import Image, ImageChops

    w, h = grey.size
    corners = sorted(grey.getpixel(xy) for xy in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)))
    if abs(corners[1] - corners[2]) > 6:
        return grey
    mask = ImageChops.difference(grey, Image.new("L", grey.size, corners[1])).point(lambda v: 255 if v > 16 else 0)
    box = mask.getbbox()
    if not box or box[2] - box[0] < w * 0.3 or box[3] - box[1] < h * 0.3:
        return grey
    return grey.crop(box)


def print_photos(urls: list[str], *, client: httpx.Client | None = None, budget: float | None = None,
                 max_bytes: int = MAX_BYTES, sleep=time.sleep, clock=time.monotonic,
                 wanted=None, on_row=None) -> tuple[list[dict], int]:
    """The print of each photo, fetched as `fetch_photos` fetches: the honest User-Agent, https
    only, one request a second per host. Hosts take turns, so a pause for one is a request to
    another; no more is asked once `budget` seconds have gone, nor of a host that could not serve
    UNANSWERED photos in a row.

    `wanted(url)`, asked just before a photo's turn, may say it is no longer needed (False: not
    asked, and not left), or not yet (None: it goes after the rest of its host's photos, and is
    asked when only such photos are left, never waited for). `on_row(row)` hears each row as it
    is made, so `wanted` can answer on what is printed so far.

    Returns the rows to store, {"url", "print"} for each photo printed and {"url", "error"} for each
    that is not one (not found, not a picture, a picture that cannot be read), with the number of
    photos left for another time: those not asked, and those a host could not serve now."""
    own = client is None
    client = client or property_client()
    began = clock()
    queues: dict[str, list[str]] = {}
    rows: list[dict] = []

    def made(row: dict) -> None:
        rows.append(row)
        if on_row:
            on_row(row)

    for url in dict.fromkeys(urls):
        try:
            queues.setdefault(_host(url), []).append(url)
        except ValueError as e:
            made({"url": url, "error": str(e)})
    left = 0
    turn: dict[str, float] = {host: -1e9 for host in queues}
    in_a_row: dict[str, int] = {}

    def next_of(queue: list[str]) -> str | None:
        """The first photo of a host's queue that is wanted now, the ones not wanted dropped on the
        way; the first that waits when nothing else is left; None when nothing is."""
        later = []
        while queue:
            url = queue.pop(0)
            says = True if wanted is None else wanted(url)
            if says:
                queue[:0] = later
                return url
            if says is None:
                later.append(url)
        queue[:0] = later[1:]
        return later[0] if later else None

    try:
        while queues:
            host = min(queues, key=lambda h: turn[h])
            url = next_of(queues[host])
            if url is None:
                del queues[host]
                continue
            wait = turn[host] + PER_HOST - clock()
            if budget is not None and clock() + max(wait, 0) - began >= budget:
                queues[host].insert(0, url)
                break
            if wait > 0:
                sleep(wait)
            turn[host] = clock()
            data, _, why, again = _get(client, url, max_bytes)
            if data is not None:
                try:
                    made({"url": url, "print": photo_print(data)})
                except ValueError as e:
                    made({"url": url, "error": str(e)})
                in_a_row[host] = 0
            elif again:
                left += 1
                in_a_row[host] = in_a_row.get(host, 0) + 1
            else:
                made({"url": url, "error": why})
                in_a_row[host] = 0
            if not queues[host] or in_a_row.get(host, 0) >= UNANSWERED:
                left += len(queues.pop(host))
    finally:
        if own:
            client.close()
    return rows, left + sum(1 for q in queues.values() for u in q if wanted is None or wanted(u) is not False)
