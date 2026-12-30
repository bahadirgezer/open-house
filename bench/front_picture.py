"""The picture at the top of the README, and the one that comes along when somebody shares /grade-a-home: what a buyer writes, what the ad says, and a real answer.

    .venv/bin/python bench/front_picture.py docs/pictures

It draws repair-bill-light.png and repair-bill-dark.png for wide screens, the same two with "tall" for phones, and repair-bill-card.png to share. The card in the first four is the real one, from mcp/src.
In repair-bill.json it writes the checksums of each file and of what it was drawn from: tests/test_mcp_card.py tells by them when a picture is older than the card.
Needs the headless Chrome of Playwright. Look at all five afterwards.
"""
import hashlib
import html
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from string import ascii_letters, digits

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "mcp" / "src"))
from open_house import card  # noqa: E402

# Made up, with the real answers of 30 December 2026: ChatGPT's card in the second of three chats, and what Claude Sonnet 5.6 said to the question of /grade-a-home. docs/tests.md tells how they were asked.
CONDO = json.loads((ROOT / "bench" / "condo.json").read_text(encoding="utf-8"))
TITLE = "2-bedroom condo in Chicago, $389,000"
WHOLE = CONDO["ad"].rpartition("\n\n")[2]
END = WHOLE[WHOLE.index("One garage space"):]
HEADINGS = ("Your limit is $400,000.", "The ad mentions a $21,400 repair bill.", "If you have to pay it, you’re $10,400 over.")

STYLE = """html{color-scheme:THEME}
body{margin:0;background:transparent;font:16px/1.45 -apple-system,"Helvetica Neue",Arial,sans-serif;color:light-dark(#171717,#ececec)}
main{box-sizing:border-box;padding:20px;background:light-dark(#f3f3f1,#1b1b1a)}
h2{font-size:21px;line-height:1.25;margin:0 0 10px;letter-spacing:-.01em;text-wrap:balance}
p{margin:0;padding:12px 16px}
.wishes{background:light-dark(#e4e9f2,#2b3547);border-radius:18px 18px 4px 18px}
.ad{background:light-dark(#fff,#262625);border:1px solid light-dark(#dededb,#3a3a38);border-radius:12px}
.ad small{display:block;font-size:13px;color:light-dark(#6b6b68,#a3a39e);margin-bottom:4px}
mark{background:light-dark(#ffe9a8,#5b4a12);color:inherit;border-radius:3px;padding:1px 2px;box-decoration-break:clone;-webkit-box-decoration-break:clone}
iframe{border:0;display:block;width:100%;height:40px}
section+section{margin-top:22px}
.wide{display:grid;grid-template-columns:400px 1fr;gap:28px;align-items:start}
.share{box-sizing:border-box;width:1280px;height:640px;margin:-20px;padding:0 56px 0 72px;display:grid;grid-template-columns:480px 1fr;gap:56px;align-items:center;background:#eeeff1}
.share h1{font-size:60px;line-height:1.1;letter-spacing:-.02em;margin:0 0 26px}
.share p{padding:0;font-size:29px;line-height:1.4;color:#2f343b}
.share p+p{margin-top:28px;font-size:22px;color:#5c636c}
.share .answer{padding:36px 44px 42px;border-radius:28px;background:#fff;border:1px solid #dcdfe4}
.share .answer p{font-size:26px;color:#171717;margin:0}
.share .answer p+p{margin-top:20px}
.share .answer .whose{font-size:21px;color:#5c636c}
.share .answer .verdict{font-size:40px;font-weight:700;line-height:1.2;margin-top:12px}"""


def parts(ad: str) -> list[str]:
    line = html.escape(CONDO["line"])
    wishes, marked = html.escape(CONDO["wishes"]), html.escape(ad).replace(line, f"<mark>{line}</mark>")
    what = (f"<p class=wishes>{wishes}</p>", f"<p class=ad><small>{html.escape(TITLE)}</small>{marked}</p>", "<iframe></iframe>")
    return [f"<section><h2>{html.escape(heading)}</h2>{part}</section>" for heading, part in zip(HEADINGS, what, strict=True)]


def with_card(body: str, theme: str) -> str:
    """The page plays the app that the card runs in: it says hello, hands over the answer and gives the card its height."""
    answer = card.show({"homes": [CONDO["chatgpt"]]})
    if answer["isError"]:
        raise SystemExit(str(answer))
    as_js = lambda what: json.dumps(what).replace("<", "\\u003c")
    return f"""<!doctype html><meta charset=utf-8><style>{STYLE.replace("THEME", theme)}</style><main>{body}</main><script>
const frame = document.querySelector('iframe'), post = (what) => frame.contentWindow.postMessage({{jsonrpc: '2.0', ...what}}, '*');
addEventListener('message', ({{data}}) => {{
  if (data.method === 'ui/initialize') post({{id: data.id, result: {{protocolVersion: data.params.protocolVersion, hostCapabilities: {{message: {{text: {{}}}}}}, hostContext: {{theme: '{theme}', locale: 'en', toolInfo: {{id: 't'}}}}}}}});
  else if (data.method === 'ui/notifications/size-changed' && data.params.height) frame.style.height = data.params.height + 'px';
  else if (data.method === 'ui/notifications/initialized') post({{method: 'ui/notifications/tool-result', params: {{isError: false, structuredContent: {as_js(answer["structuredContent"])}}}}});
}});
frame.srcdoc = {as_js(card.read()["contents"][0]["text"])};
</script>"""


def pages() -> dict[str, tuple[str, int]]:
    """Every file with its page and how wide that is."""
    wishes, whole, verdict = parts(WHOLE)
    tall, wide = "".join(parts(f"… {END}")), f"<div class=wide><div>{wishes}{whole}</div>{verdict}</div>"
    said = {name: html.escape(words) for name, words in CONDO["claude"].items()}
    share = ("<div class=share><div><h1>Is this home worth a visit?</h1><p>This condo costs $389,000. Who pays the $21,400 repair bill in its ad?</p>"
             "<p>Paste an ad and ask ChatGPT or Claude. Open&nbsp;House is free and needs no account.</p></div>"
             f"<div class=answer><p class=whose>Claude’s answer about a made-up condo</p><p class=verdict>{said['verdict']}</p><p>{said['why']}</p><p><b>Ask the agent:</b> {said['ask']}</p></div></div>")
    drawn = {f"repair-bill-{size}{theme}.png": (with_card(body, theme), width) for theme in ("light", "dark") for size, body, width in (("", wide, 960), ("tall-", tall, 440))}
    return drawn | {"repair-bill-card.png": (f"<!doctype html><meta charset=utf-8><style>{STYLE.replace('THEME', 'light')}</style><main>{share}</main>", 1280)}


def draw(page: str, width: int) -> Image.Image:
    """The page at twice its size, cut off where it ends."""
    chrome = max(Path.home().glob("Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell"))
    with tempfile.TemporaryDirectory() as folder:
        file, shot = Path(folder, "page.html"), Path(folder, "page.png")
        file.write_text(page, encoding="utf-8")
        subprocess.run([str(chrome), "--headless", "--disable-gpu", "--no-first-run", "--hide-scrollbars", f"--user-data-dir={folder}/profile", f"--window-size={width},1400", "--force-device-scale-factor=2",
                        "--default-background-color=00000000", "--virtual-time-budget=4000", f"--screenshot={shot}", file.as_uri()], check=True, capture_output=True, timeout=60)
        picture = Image.open(shot).convert("RGBA")
        return picture.crop((0, 0, picture.width, picture.getchannel("A").getbbox()[3])).convert("RGB")


def in_few_colours(picture: Image.Image) -> Image.Image:
    """With 192 colours, at a third of the size, and nobody sees it. The numbers that are also letters or digits stay free: a long row of those looks like hidden text to a program that searches the file for it."""
    free = [n for n in range(256) if chr(n) not in f"{ascii_letters}{digits}+/"]
    few = picture.quantize(len(free), Image.Quantize.MAXCOVERAGE, dither=Image.Dither.NONE)
    colours, palette = few.getpalette("RGB"), [0] * 768
    for was, now in enumerate(free[:len(colours) // 3]):
        palette[3 * now:3 * now + 3] = colours[3 * was:3 * was + 3]
    few = few.point(free + [0] * (256 - len(free)))
    few.putpalette(palette)
    return few


def sums(folder: Path) -> dict[str, dict[str, str]]:
    """The checksums of every file and of its page. The card's own version is left out: a new number changes nothing that one sees."""
    of = lambda data: hashlib.sha256(data).hexdigest()
    return {name: {"file": of((folder / name).read_bytes()), "page": of(f"{width} {re.sub(r'version: .[0-9.]+.', '', page)}".encode())} for name, (page, width) in pages().items()}


def main(folder: Path) -> None:
    for name, (page, width) in pages().items():
        picture = draw(page, width)
        if width == 1280:
            picture = picture.resize((1280, 640), Image.Resampling.LANCZOS)
        in_few_colours(picture).save(folder / name, optimize=True)
        print(name, picture.size, (folder / name).stat().st_size)
    (folder / "repair-bill.json").write_text(json.dumps(sums(folder), indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
