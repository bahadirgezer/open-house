"""The same over HTTP: which address gives what. One path takes the messages, and a few others are for people: what this is, the terms, and what happens to a question."""

from __future__ import annotations

import base64
import hashlib
import json
from decimal import Decimal, InvalidOperation
import re
from html import escape
from pathlib import Path
from urllib.parse import urlsplit

from open_house import talk

PATH = "/mcp"
PAGES = {"/privacy": "privacy.md", "/terms": "terms.md"}        # the pages of the folder mcp/ that are shown to people
# How a directory sees that this address is ours: the path where it looks, and the setting that holds the word it gave us. Without a word there is nothing there.
PROOFS = {"/.well-known/openai-apps-challenge": "OPENAI_PROOF"}
# How a program that knows only this address finds the server: the list of what is here (the AI Catalog, 0.9) leads to the server's card (modelcontextprotocol.io/seps/2127).
LIST, CARD = "/.well-known/ai-catalog.json", f"{PATH}/server-card"
KIND = {LIST: "application/ai-catalog+json", CARD: "application/mcp-server-card+json"}
MAY_LOOK = {"access-control-allow-methods": "GET", "access-control-allow-headers": "Content-Type, If-None-Match", "access-control-expose-headers": "ETag"}
LONGEST = 20_000        # bytes of a message: a question is some hundreds
ORIGIN = re.compile(r"null|[a-z][a-z0-9+.-]*://[^\s/?#]+", re.I)       # where a page in a browser comes from: any may ask, but it has to be one
OPEN = {"access-control-allow-origin": "*", "access-control-expose-headers": "mcp-protocol-version"}        # a page in a browser may ask too: there is nothing here that is anybody's own
MAY = {"access-control-allow-methods": "POST, OPTIONS", "access-control-max-age": "86400",
       "access-control-allow-headers": "accept, authorization, content-type, last-event-id, mcp-method, mcp-name, mcp-protocol-version, mcp-session-id"}
# The look of the project's other pages. bench/open-page.mjs has these rules too, and a test holds the two together: only the grey name at the top, the address and the ways at the foot
# are different here. A tap on the address selects all of it, and its letters get a little smaller on a narrow phone, so that it stands on one line.
STYLE = """
:root{color-scheme:light dark;--bg:#fff;--ink:#14181f;--soft:#5d6673;--line:#e7e9ed;--wash:#f5f6f8;--blue:#1f5fbf}
@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--ink:#e9ebef;--soft:#a5adb9;--line:#262a31;--wash:#1a1d23;--blue:#7eaaf2}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-text-size-adjust:100%;-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
main{max-width:42rem;margin:0 auto;padding:18px 20px 56px}a{color:var(--blue)}:focus-visible{outline:3px solid var(--blue);outline-offset:2px}
.top{display:flex;flex-wrap:wrap;gap:0 18px;font-size:.875rem;margin-bottom:22px}.top a{padding:8px 0}.top a{color:var(--soft)}
h1{font-size:clamp(1.75rem,6vw,2.375rem);line-height:1.12;letter-spacing:-.02em;margin:0 0 12px;text-wrap:balance}h2{font-size:1.375rem;line-height:1.25;margin:44px 0 10px}p{margin:0 0 12px}
ul,ol{margin:0 0 12px;padding-left:20px}li+li{margin-top:6px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 12px;padding:12px 14px;border-radius:10px;background:var(--wash);font:.875rem/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}
pre{font-size:clamp(.75rem,3.5vw,.875rem);-webkit-user-select:all;user-select:all}
footer{margin-top:48px;padding-top:16px;border-top:1px solid var(--line);font-size:.875rem;color:var(--soft)}footer a{display:inline-block;padding:8px 0}"""
# What a page may do: nothing but show itself in this very style. It loads nothing, runs nothing, sends nothing, and stands in no other page.
SAFE = {"content-security-policy": f"default-src 'none'; style-src 'sha256-{base64.b64encode(hashlib.sha256(STYLE.encode()).digest()).decode()}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        "x-content-type-options": "nosniff", "referrer-policy": "no-referrer"}
WAYS = {"/": "How to add it", "/privacy": "Privacy", "/terms": "Terms"}        # at the foot of each page, but for itself
FRONT = f"""# Open House in your AI chat

Give your AI chat a listing and say what you want. Open House shows whether the home is worth a visit, what decides it, and what to ask the agent. It is free and needs no account.

A card compares up to three homes. Your chat shares the text, scores, costs and any matching firm limit. Say "text only" for the full answer without a card.

## Add it

Copy this address

    HERE{PATH}

[How to add it to Claude, ChatGPT and others]({talk.HOME}/blob/main/mcp/README.md#add-it), and how to run your own.

## Help

Something doesn't work, or an answer is wrong? Write to [hi@bgezer.com](mailto:hi@bgezer.com), or [open an issue]({talk.HOME}/issues). Leave out what is private.
"""
BUSY = "Too many questions are coming in at this moment. Ask again in a minute."

Answer = tuple[int, dict[str, str], bytes]


def answer(method: str, path: str, here: str, headers: dict[str, str], body: bytes, proofs: dict[str, str] | None = None, here_only: bool = False) -> Answer:
    """`here`: this server's own address. `headers`: in small letters. `proofs`: the settings of PROOFS that hold a word. `here_only`: on somebody's own computer, where a page of the
    internet that is open in a browser may not ask."""
    if here_only and not all(_local(headers[name]) for name in ("host", "origin") if name in headers):
        return _text(403, "Only this computer may ask")
    if "origin" in headers and not ORIGIN.fullmatch(headers["origin"]):
        return _text(403, "That is no origin")
    if path.rstrip("/") == PATH or path == "/" and (method in ("POST", "OPTIONS") or "text/event-stream" in headers.get("accept", "").lower()):       # an assistant may have been given the address without its end
        if method == "OPTIONS":
            return 204, {**OPEN, **MAY}, b""
        if method != "POST":        # somebody who opens the address in a browser gets the page for people with it
            status, back, text = _page("/", FRONT.replace("HERE", here), 405)
            return status, {**back, "allow": "POST, OPTIONS"}, text
        if len(body) > LONGEST:
            return _message(413, talk.error(None, -32600, "That is too long for a question"))
        try:
            said = json.loads(body, parse_float=Decimal)
        except (ValueError, RecursionError, InvalidOperation):
            return _message(400, talk.error(None, -32700, "That is no JSON"))
        return _message(*talk.answer(said, headers))
    if path in KIND and method == "OPTIONS":
        return 204, {**OPEN, **MAY_LOOK}, b""
    if method not in ("GET", "HEAD"):
        return 405, {**OPEN, "allow": "GET, HEAD, OPTIONS" if path in KIND else "GET, HEAD"}, b""
    if path in KIND:
        return _found(path, here, headers.get("if-none-match", ""))
    if path == "/":
        return _page(path, FRONT.replace("HERE", here))
    if (page := path.rstrip("/")) in PAGES:
        return _page(page, told(PAGES[page]))
    if word := (proofs or {}).get(PROOFS.get(path, ""), ""):
        return _text(200, word)
    return _text(404, "There is nothing here")


def _found(path: str, here: str, seen: str) -> Answer:
    """The list or the card. `seen`: the marks of those that the asker has already. If this is one of them, the asker only hears that it is still the same."""
    if path == LIST:
        said = {"specVersion": "0.9", "entries": [{"identifier": f"urn:air:{urlsplit(here).hostname}:open-house:mcp", "type": KIND[CARD], "url": f"{here}{CARD}"}]}
    else:
        said = {"$schema": "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json", **talk.CARD,
                "remotes": [{"type": "streamable-http", "url": f"{here}{PATH}", "supportedProtocolVersions": [talk.NEW, *talk.OLD]}]}
    body = json.dumps(said, ensure_ascii=False).encode()
    mark = f'"{hashlib.sha256(body).hexdigest()[:16]}"'
    back = {**OPEN, **MAY_LOOK, "content-type": KIND[path], "cache-control": "public, max-age=3600", "etag": mark, "x-content-type-options": "nosniff"}
    return (304, back, b"") if seen.strip() == "*" or mark in re.findall(r'"[^"]*"', seen) else (200, back, body)


def busy() -> Answer:
    """What a message gets while too many come in."""
    status, back, text = _message(429, talk.error(None, -32000, BUSY))
    return status, {**back, "retry-after": "60"}, text


def _local(address: str) -> bool:
    """Whether a Host or an Origin is this computer."""
    try:
        return urlsplit(address if "//" in address else f"//{address}").hostname in ("localhost", "127.0.0.1", "::1")
    except ValueError:
        return False


def told(name: str) -> str:
    """A page of the folder mcp/ as it stands there, or its copy beside the server at Cloudflare."""
    here = Path(__file__).resolve()
    return next(f for f in (here.parents[2] / name, here.parents[1] / name) if f.exists()).read_text(encoding="utf-8")


def html(path: str, text: str) -> str:
    """The page at `path`. Of Markdown it knows the few signs that these pages use: headings, lists, paragraphs, an address on a line of its own, bold words and links."""
    def line(words: str) -> str:
        said = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", escape(" ".join(words.split())))
        return re.sub(r"\[([^\]]+)\]\(((?:https:|mailto:|/)[^)\s]+)\)", r'<a href="\2">\1</a>', said)

    def block(words: str) -> str:
        if head := re.fullmatch(r"(#{1,2}) (.+)", words):
            return f"<h{len(head[1])}>{line(head[2])}</h{len(head[1])}>"
        if words.startswith("- "):
            return "<ul>" + "".join(f"<li>{line(item)}</li>" for item in re.split(r"\n- ", words[2:])) + "</ul>"
        return f"<pre>{escape(words.strip())}</pre>" if words.startswith("    ") else f"<p>{line(words)}</p>"
    title = text.split("\n")[0][2:]
    return (f'<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<title>{escape(title if "Open House" in title else f"{title} · Open House")}</title><style>{STYLE}</style></head>\n<body><main>\n'
            '<header class="top"><a href="https://open-house.bgezer.com">Open House</a></header>\n' + "\n".join(block(b.strip("\n")) for b in re.split(r"\n\s*\n", text.strip("\n"))) +
            "\n<footer>" + " · ".join(f'<a href="{to}">{name}</a>' for to, name in WAYS.items() if to != path) + "</footer>\n</main></body></html>\n")


def _message(status: int, message: dict | list | None) -> Answer:
    if message is None:
        return status, OPEN, b""
    return status, {**OPEN, "content-type": "application/json", "cache-control": "no-store"}, json.dumps(message).encode()


def _page(path: str, text: str, status: int = 200) -> Answer:
    return status, {**OPEN, **SAFE, "content-type": "text/html; charset=utf-8"}, html(path, text).encode()


def _text(status: int, text: str) -> Answer:
    return status, {**OPEN, "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff"}, text.encode()
