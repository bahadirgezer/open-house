"""The public check: nothing in this repo that names a person, a computer, an account or a spot on the map.

    python tools/leakcheck.py              # every tracked file, or an unpacked copy
    python tools/leakcheck.py --words PATH...

Not looked for yet: the names of property sites outside their readers (schema/sources.json is to list them).

It prints the file, the line and the kind, and the words only with --words, since a log on GitHub is public too.
A full check also reports unused exceptions by line number. Exit 0: clean; 1: findings or unused exceptions. It knows no secret, so it can only tell what has the shape of one.
A hit that was looked at and is harmless goes in leakcheck-allow.txt: kind, path, words and reason, tabs between.
The words * stand for all of that kind in a file, as for the coordinates of a map. For pins round one town they can be a box."""

from __future__ import annotations

import argparse
import base64
import fnmatch
import gzip
import html
import os
import posixpath
import re
import subprocess
import sys
import zlib
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parent.parent
ALLOW = "tools/leakcheck-allow.txt"

# A field that says it is base64, with a value in quotes, or the head of such a value. A type (`b64: string`) and a checksum that holds these signs are none.
BASE64_FIELD = re.compile(r"(?i:(?<![0-9a-z])(?:base64|b64)[\w-]*[\"\x27]?\s*[:=]\s*[\"\x27]|(?<![0-9a-z])base64[:,])[\w+/-]{4,}")
_SEP = r"(?:\s?[./-]\s?|\s)?"
SHAPES = {
    "e-mail": re.compile(r"[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}", re.I),
    # Belgian numbers: 9 or 10 digits from a 0, +32, or the zone in brackets.
    "phone": re.compile(rf"(?<![\w+/-])(?<!\d[.,])(?:(?:\+|00)32{_SEP}(?:\(0\){_SEP})?[1-9](?:{_SEP}\d){{7,8}}|"
                        rf"0[1-9](?:{_SEP}\d){{7,8}}|\(0[1-9]\d?\){_SEP}\d(?:{_SEP}\d){{5,6}})(?!\w)"),
    "home folder": re.compile(r"(?:/Users|/home|\b[A-Z]:\\+Users)[/\\]+(?!(?:runner|user|you|me|name)\b|p_)[\w.-]+", re.I),
    # Accounts, databases, cloud tasks: a UUID, 32 hex characters, a hunt's or a person's id, a task's.
    "id": re.compile(r"(?<![0-9a-z])(?:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|[0-9a-f]{32}|"
                     r"[hu]_(?=[a-z]*\d)[a-z0-9]{10}|(?:trig|session|env)_[0-9A-Za-z]{16,})(?![0-9a-z])", re.I),
    "secret": re.compile(
        r"-----BEGIN [A-Z ]*PRIVATE KEY|(?<!\w)(?:sk-ant-|sk-proj-|ghp_|gho_|ghu_|ghs_|ghr_|github_pat_|glpat-|npm_|hf_|xox[abeoprs]-|xapp-|AKIA|ASIA|AIza"
        r"|[sr]k_(?:live|test)_)[\w-]{12,}"
        r"|(?<!\w)eyJ[\w-]{8,}\.eyJ[\w-]{8,}(?:\.[\w-]*)?"                      # a signed token, JWT
        r"|(?<!\w)1000\.[0-9a-f]{32}\.[0-9a-f]{32}"                             # Zoho's
        r"|(?i:bearer)\s+(?=[\w.~+/-]*\d)[\w.~+/-]{16,}"
        r"|(?i:authorization)[\"']?\s*[:=,]\s*[\"'`]?(?i:basic)\s+[\w+/-]{8,}"
        r"|(?i:cookie)[\"']?\s*[:=,]\s*[\"'`]?(?:[\w-]+=[^;\s]*;\s?)*[\w-]+=(?=[A-Za-z_+/-]*\d)[\w+/-]{20,}"      # somebody signed in
        r"|://[^\s/:@'\"`]*:[^\s/@'\"`${}]{6,}@"                                 # a password in an address, https://me:it@there
        # Where a program posts: who has the address may post there.
        r"|(?i:hooks\.slack\.com/(?:services|workflows|triggers)/\w|discord(?:app)?\.com/api/(?:v\d+/)?webhooks/\d|\.office\.com/webhook"
        r"|chat\.googleapis\.com/v1/spaces/[\w-]+/messages\?)[^\s\"'`<>]*"
        r"|(?<![\w:])\d{8,10}:[\w-]{35}(?![\w-])"                               # a bot of Telegram's
        r"|(?<![\w.-])[MNO][\w-]{23,27}\.[\w-]{6}\.[\w-]{27,}"                  # one of Discord's
        r"|(?<!\w)SG\.[\w-]{16,}\.[\w-]{16,}"                                   # SendGrid's
        r"|(?<!\w)[\"']?(?:d|dp|dq|qi)[\"']?\s*:\s*[\"'][\w-]{40,}[\"']"        # the private part of a JWK
        # Something long with a digit in it, given to what is called a key, a secret, a token or a password.
        r"|(?i:key|private|secret|token|passwo?r?d|pwd)[\"']?\s*[:=]\s*[\"']?(?=[A-Za-z_~+/-]*\d)[A-Za-z0-9_~+/-]{20,}"),
    # Long opaque strings and explicitly encoded fields.
    # And what has no shape at all: soft hyphens, tags, marks, blank letters.
    "hidden": re.compile(BASE64_FIELD.pattern + r"|[A-Za-z0-9+/]{240,}|[" + "".join(chr(n) for n in (
        0xad, 0x34f, 0x61c, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x2800, 0x3164, 0xfeff, 0xffa0
    )) + "".join(chr(a) + "-" + chr(b) for a, b in (
        (0x180b, 0x180f), (0x200b, 0x200f), (0x202a, 0x202e), (0x2060, 0x206f),
        (0xfe00, 0xfe0d), (0xfff0, 0xfffb), (0xe0000, 0xe0fff)
    )) + "]+"),
}
NOBODY = re.compile(r"[@.](?:example\.(?:com|org|net)|[\w-]+\.(?:example|test|invalid))$|@[\w.-]+\.(?:test|example|invalid|json|toml|txt|html|gz|png|jpe?g)$", re.I)
ESCAPE = re.compile(r"\\(?:u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|U([0-9a-fA-F]{8})|u\{([0-9a-fA-F]{1,6})\})")
NUMBER = re.compile(r"(?<![\w.])\d{1,2}\.\d{4,}(?!\w|\.\d)")
COMMAS = re.compile(r"(?<![\w.,])(\d{1,2},\d{4,})(?=\W{1,12}(?:[a-z]{1,4}\W{1,4})?(\d{1,2},\d{4,})(?!\w|[.,]\d))", re.I)       # two with a decimal comma, beside each other


# Short fields can carry a name or an id without ever reaching the long-string limit.
FIELD = re.compile(r"(?<![\w+/-])[\w+/-]{8,}={0,2}(?![\w+/-])", re.ASCII)


def unpack_field(m: re.Match) -> str:
    token = m[0]
    if token.lower() == token or token.upper() == token or token[1:].lower() == token[1:]:      # a word: base64 of a name mixes large and small letters
        return token
    try:
        data = base64.b64decode(token.replace("-", "+").replace("_", "/") + "=" * (-len(token) % 4), validate=True)
        text = data.decode()
    except ValueError:
        return token
    return text if all(c.isprintable() or c in "\r\n\t" for c in text) else token


def readings(text: str):
    """The original and each layer, including an escape revealed by a different encoding."""
    yield text
    for _ in range(6):
        old = text
        for decode in (unquote, html.unescape, unescape, lambda s: FIELD.sub(unpack_field, s)):
            new = decode(text)
            if new != text:
                yield new
                text = new
        if text == old:
            break


def unescape(text: str) -> str:
    text = text.replace("\\\\", "\\")
    text = ESCAPE.sub(lambda m: chr(min(int(next(g for g in m.groups() if g), 16), 0x10FFFF)), text)
    text = re.sub(r"\\[ntrbf]", " ", text).replace('\\"', '"').replace("\\'", "'").replace("\\/", "/")
    return re.sub(r"""(['"\x60])[ \t]*\+[ \t]*(['"\x60])""", "", text).replace("''", "'")


def text_of(data: bytes) -> str | None:
    """A file's text, gzip undone; None when it is not text."""
    if data.startswith(b"\x1f\x8b"):
        try:
            data = gzip.decompress(data)
        except (OSError, EOFError, zlib.error):
            return None
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return None
    return None if re.search(r"[\x00-\x08\x0e-\x1a\x1c-\x1f]", text) else text


def _table(marker: int, body: bytes) -> bool:
    """Whether a JPEG's block is exactly as long as what it says it holds."""
    at = 0
    if marker == 0xE0:
        return len(body) == 14 and body[:5] == b"JFIF\0" and body[12:] == b"\0\0"         # and no small picture inside
    if marker in (0xC0, 0xC1, 0xC2):
        return len(body) >= 6 and len(body) == 6 + 3 * body[5]
    if marker == 0xDA:
        return len(body) >= 6 and len(body) == 4 + 2 * body[0]
    if marker == 0xDD:
        return len(body) == 2
    while at < len(body) and marker in (0xDB, 0xC4):
        at += 1 + (64 * (1 + (body[at] >> 4)) if marker == 0xDB else 16 + sum(body[at + 1:at + 17]))
    return 0 < at == len(body)


def _jpeg(data: bytes) -> str | None:
    """What is in it beside the picture. Between the pixels' own codes nothing is looked for: that takes reading them all."""
    at, marks = 2, ()
    while at + 2 <= len(data) and data[at] == 0xFF:
        marker = data[at + 1]
        if marker == 0xD9:
            return None if at + 2 == len(data) else "something after the picture's end"
        size = int.from_bytes(data[at + 2:at + 4], "big")
        if not _table(marker, data[at + 4:at + 2 + size]):
            return f"a block that is no part of the picture ({marker:X})"
        if marker == 0xDD:
            marks = range(0xD0, 0xD8) if any(data[at + 4:at + 6]) else ()
        at += 2 + size
        if marker == 0xDA:                                  # the picture itself: on to the next marker
            while at + 1 < len(data) and not (data[at] == 0xFF and data[at + 1] not in (0, *marks)):
                at += 1
    return "not a whole JPEG"


_CHUNKS = {b"IHDR": {13}, b"gAMA": {4}, b"cHRM": {32}, b"sRGB": {1}, b"pHYs": {9}, b"PLTE": set(range(3, 769, 3)), b"tRNS": set(range(1, 257))}


def _png(data: bytes) -> str | None:
    at, pixels, head, seen = 8, b"", b"", {}
    while at + 12 <= len(data):
        kind, body = data[at + 4:at + 8], data[at + 8:at + 8 + int.from_bytes(data[at:at + 4], "big")]
        at += 12 + len(body)
        if kind == b"IHDR":
            head = body
        if kind == b"IDAT":
            pixels += body
        elif kind == b"IEND":
            if at != len(data) or body:
                return "something after the picture's end"
            break
        elif len(body) not in _CHUNKS.get(kind, ()):
            return f"a block that is no part of the picture ({kind.decode('latin-1')})"
        elif kind in seen:
            return f"a block twice ({kind.decode('latin-1')})"
        else:
            seen[kind] = len(body)
    else:
        return "not a whole PNG"
    if len(head) != 13 or head[12] or head[9] not in (0, 2, 3, 4, 6):
        return "not a plain PNG"
    colours = seen.get(b"PLTE", 0) // 3
    if (colours > 0) != (head[9] == 3) or colours > 2 ** head[8] or seen.get(b"tRNS", 0) > {0: 2, 2: 6, 3: colours}.get(head[9], 0):
        return "a palette that the picture has no use for"
    row = (int.from_bytes(head[:4], "big") * {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[head[9]] * head[8] + 7) // 8 + 1
    raw, rest = inflated(pixels)
    return None if not rest and len(raw) == row * int.from_bytes(head[4:8], "big") else "more or less than its pixels"


def inflated(data: bytes) -> tuple[bytes, bytes]:
    """What a packed stream holds, and what stands behind it."""
    try:
        z = zlib.decompressobj()
        return z.decompress(data), z.unused_data if z.eof else b"cut off"
    except zlib.error:
        return b"", b"broken"


def letters(data: bytes) -> str:
    """The readable stretches in a picture's bytes, as they stand and unpacked, one a line: for names that no eye sees."""
    if data.startswith(b"\x89PNG"):
        data += b"\0" + inflated(b"".join(data[m.end():m.end() + int.from_bytes(data[m.start() - 4:m.start()], "big")] for m in re.finditer(b"IDAT", data)))[0]
    return "\n".join(m.decode("ascii") for m in re.findall(rb"[ -~]{8,}", data + b"\0" + data.replace(b"\0", b"")))


def picture(data: bytes) -> tuple[bool, str | None]:
    """Whether it is a JPEG or a PNG, and what it carries besides the picture: where and when, by which camera."""
    for start, read in ((b"\xff\xd8\xff", _jpeg), (b"\x89PNG\r\n\x1a\n", _png)):
        if data.startswith(start):
            return True, read(data)
    return False, None


def in_belgium(a: str, b: str) -> bool:
    """Whether two numbers with four decimals or more, so to 10 m, are a point there, in either order."""
    low, high = sorted((float(a), float(b)))
    return 2.4 <= low <= 6.5 and 49.4 <= high <= 51.6


def findings(name: str, data: bytes) -> list[tuple[int, str, str]]:
    """(line, kind, words) of everything in a file, or in its name (line 0), that must not be public."""
    found = set()
    text = text_of(data)
    if text is None:
        known, carries = picture(data)
        if not known:
            found.add((0, "unread", "neither text nor a JPEG or PNG"))
        elif carries:
            found.add((0, "picture", carries))
    elif data.startswith(b"\x1f\x8b"):
        z = zlib.decompressobj(31)
        z.decompress(data)
        if data[3] or any(data[4:8]) or z.unused_data:      # a name, a note, a time, or a second one behind the first
            found.add((0, "hidden", "something in the gzip beside its text"))
    text = letters(data) if text is None else text
    for reading in readings(name + "\n" + text):
        pairs = []
        for n, said in enumerate(reading.split("\n")):
            for kind, shape in SHAPES.items():
                for m in shape.finditer(said):
                    if kind == "e-mail" and NOBODY.search(m[0]) or kind == "id" and len(set(re.sub(r"^\w+_|-", "", m[0]))) < 5:
                        continue        # made up for all to see: an example's address, an id of zeros
                    found.add((n, kind, m[0][:80] if m[0].isprintable() else f"U+{ord(m[0][0]):04X}"))
            pairs += [(n, m[0]) for m in NUMBER.finditer(said)]        # as a link writes a comma
            found |= {(n, "coordinates", f"{a}, {b}") for m in COMMAS.finditer(said) for a, b in [(g.replace(",", ".") for g in m.groups())] if in_belgium(a, b)}
        at = 0
        while at + 1 < len(pairs):
            (n, a), (k, b) = pairs[at:at + 2]
            point = k - n <= 2 and in_belgium(a, b)
            if point:
                found.add((n, "coordinates", f"{a}, {b}"))
            at += 2 if point else 1         # a list of points: not the end of one with the start of the next
    return sorted(found)


BOX = re.compile(r"box (\d+\.\d+) to (\d+\.\d+), (\d+\.\d+) to (\d+\.\d+)")


def box(kind: str, words: str) -> tuple[float, ...] | None:
    """The four sides of `box 50.96 to 51.09, 4.38 to 4.56`: degrees north, then east. It stands for made-up pins round one town."""
    if not words.startswith("box "):
        return None
    m = BOX.fullmatch(words)
    south, north, west, east = map(float, m.groups()) if m else (0, 0, 0, 0)
    if kind != "coordinates" or not 0 < north - south <= 0.15 or not 0 < east - west <= 0.2:
        sys.exit(f"{ALLOW}: a box is of coordinates, `box 50.96 to 51.09, 4.38 to 4.56`, and no larger than 0.15 by 0.2 degrees: {words}")
    return south, north, west, east


def covers(line: tuple[str, str, str, str], name: str, kind: str, words: str) -> bool:
    """Whether a line of the allow file is for this hit."""
    of, pattern, said, _ = line
    if of != kind or not fnmatch.fnmatchcase(name, pattern):
        return False
    if sides := box(of, said):
        lon, lat = sorted(map(float, words.split(", ")))
        return sides[0] <= lat <= sides[1] and sides[2] <= lon <= sides[3]
    return said in (words, "*")


def numbered(text: str) -> dict[int, tuple[str, str, str, str]]:
    """Keep the original line numbers so an unused exception can be identified without printing its words."""
    rows = {}
    for n, line in enumerate(text.split("\n"), 1):
        if not line.strip() or line.startswith("#"):
            continue
        parts = line.split("\t")
        if len(parts) != 4 or not all(x.strip() for x in parts):
            sys.exit(f"{ALLOW}:{n}: an allowed hit needs kind, path, words and reason, tabs between")
        box(parts[0], parts[2])
        rows[n] = tuple(parts)
    return rows


def allowed(text: str) -> list[tuple[str, str, str, str]]:
    """(kind, path pattern, words, reason) of each line of the allow file. The words can be a box."""
    return list(numbered(text).values())


LINK = re.compile(r"\]\(<?([^)\s>]+)")


def dead_links(name: str, data: bytes, there: set[str]) -> list[tuple[int, str, str]]:
    """The links of a page to a file or folder that is not in the repo."""
    out = []
    for n, line in enumerate((text_of(data) or "").split("\n") if name.endswith(".md") else [], 1):
        for to in LINK.findall(line):
            path = to.split("#")[0]
            if path and not re.match(r"[a-z][a-z+.-]*:", path, re.I):
                at = posixpath.normpath(posixpath.join(posixpath.dirname(name), path))
                if at != "." and at not in there and not any(t.startswith(at + "/") for t in there):
                    out.append((n, "dead link", to))
    return out


def judged(files: dict[str, bytes], allow: list[tuple[str, str, str, str]], there: set[str] | None = None) -> list[tuple[str, int, str, str, str | None]]:
    """(file, line, kind, words, why it is allowed or None) of every finding. `there`: all files of the repo, when not all are checked.
    The reasons of all lines that allow it, so that none hides behind another."""
    there = set(files) if there is None else there
    return [(name, n, kind, words, "; ".join(line[3] for line in allow if covers(line, name, kind, words)) or None)
            for name, data in sorted(files.items()) for n, kind, words in findings(name, data) + dead_links(name, data, there)]


def unused(text: str, hits: list[tuple[str, int, str, str, str | None]]) -> list[str]:
    """Name the row, never the words it would disclose. Overlapping rules can each have a match."""
    return [f"{ALLOW}:{n}: unused {row[0]} exception for {row[1]}"
            for n, row in numbered(text).items()
            if not any(covers(row, name, kind, words) for name, _, kind, words, _ in hits)]


def names_in_tree() -> list[str]:
    """Tracked paths in a checkout, or the files in an unpacked copy."""
    if (ROOT / ".git").exists():
        return subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode().split("\0")[:-1]
    names = []
    for folder, dirs, files in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in {".git", ".venv", "node_modules", "__pycache__", ".pytest_cache"}]
        files.extend(d for d in dirs if (Path(folder) / d).is_symlink())
        names.extend((Path(folder) / f).relative_to(ROOT).as_posix() for f in files)
    return names


def read_files(names: list[str]) -> dict[str, bytes]:
    # Check a link as written. Its target may be outside the repo.
    return {n: str((ROOT / n).readlink()).encode() if (ROOT / n).is_symlink() else (ROOT / n).read_bytes() for n in names}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Find what should not be in a public repo.")
    ap.add_argument("--words", action="store_true", help="print what was found, not only where")
    ap.add_argument("paths", nargs="*", help="files, from the repo's root; none: the whole tree")
    args = ap.parse_args(argv)
    held = names_in_tree()
    files = read_files(args.paths or held)
    text = (ROOT / ALLOW).read_text(encoding="utf-8") if (ROOT / ALLOW).exists() else ""
    results = judged(files, allowed(text), {*held, *files})
    hits = [h[:4] for h in results if h[4] is None]
    for name, n, kind, words in hits:
        print(f"{name}:{n}: {kind}" + (f": {words}" if args.words else ""))
    # A partial scan cannot tell whether another file uses a pattern.
    full = not args.paths or set(held) <= files.keys()
    stale = unused(text, results) if full else []
    for message in stale:
        print(message)
    summary = f", {len(stale)} unused exceptions" if full else ""
    print(f"{len(hits)} findings in {len(files)} files{summary}", file=sys.stderr)
    return 1 if hits or stale else 0


if __name__ == "__main__":
    sys.exit(main())
