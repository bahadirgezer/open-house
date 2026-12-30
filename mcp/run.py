"""The server on your own computer. It needs no account and no package, keeps nothing and sends nothing anywhere. From the top of the repository:

    python3 mcp/run.py                                   # over a pipe: how Claude Code, Codex and other programs start it by themselves
    python3 mcp/run.py --http 8765                       # at http://127.0.0.1:8765/mcp, for this computer alone
    python3 mcp/run.py --guide Belgium                   # what an assistant gets, with the notes on that country if there are any
    python3 mcp/run.py --same https://example.com/mcp    # whether a server that is online says the same as this computer does"""

from __future__ import annotations

import argparse
import json
from decimal import Decimal, InvalidOperation
import re
import sys
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))
from open_house import card, guide, talk, web  # noqa: E402


def pipe() -> None:
    """One message a line in, one a line out, until the other side closes the pipe."""
    for line in sys.stdin:
        if line.strip():
            try:
                said = talk.answer(json.loads(line, parse_float=Decimal))[1]
            except (ValueError, RecursionError, InvalidOperation):
                said = talk.error(None, -32700, "That is no JSON")
            if said is not None:
                print(json.dumps(said), flush=True)


class Page(BaseHTTPRequestHandler):
    """The same over HTTP. Only this computer reaches it, and no page of the internet that is open in a browser here."""

    def go(self) -> None:
        headers = {k.lower(): v for k, v in self.headers.items()}
        long = headers.get("content-length", "0")
        body = self.rfile.read(min(int(long), web.LONGEST + 1)) if re.fullmatch("[0-9]{1,18}", long) else b""
        status, back, said = web.answer(self.command, self.path.partition("?")[0], f"http://{headers.get('host') or f'127.0.0.1:{self.server.server_port}'}", headers, body, here_only=True)
        self.send_response(status)
        for name, value in {**back, **({} if status in (204, 304) else {"content-length": str(len(said))})}.items():
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(said)

    do_GET = do_POST = do_OPTIONS = do_HEAD = do_DELETE = go

    def log_message(self, *_) -> None:
        """Nothing is written down."""


def same(url: str) -> bool:
    """Compare complete replies, including the card and the sums it displays."""
    home = {"home": "Park flat", "score": 56, "why": "Parking may be required", "question": "Can I buy the flat alone?",
            "costs": {"currency": "EUR", "per": "once", "limit": 350000,
                      "items": [{"name": "Flat", "amount": 342000}, {"name": "Parking", "amount": 19000, "unsure": True}]}}
    checks = [
        ("server/discover", {}),
        ("tools/list", {}),
        ("resources/read", {"uri": card.URI}),
        ("tools/call", {"name": talk.TOOL["name"], "arguments": {}}),
        ("tools/call", {"name": talk.TOOL["name"], "arguments": {"country": "Belgium"}}),
        ("tools/call", {"name": card.TOOL["name"], "arguments": {"homes": [home]}}),
    ]
    meta = {f"{talk.AT}protocolVersion": talk.NEW, f"{talk.AT}clientCapabilities": {}}
    good = True
    for method, params in checks:
        message = {"jsonrpc": "2.0", "id": 1, "method": method, "params": {**params, "_meta": meta}}
        headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream", "User-Agent": f"open-house (+{talk.HOME})", "MCP-Protocol-Version": talk.NEW, "Mcp-Method": method,
                   **({"Mcp-Name": params["name"]} if "name" in params else {})}
        status, expected = talk.answer(message)
        start = time.monotonic()
        problem = ""
        try:
            with urllib.request.urlopen(urllib.request.Request(url, json.dumps(message).encode(), headers), timeout=60) as response:
                said = json.load(response)
            alike = (status == 200 and "result" in expected and not expected["result"].get("isError")
                     and json.dumps(said, sort_keys=True) == json.dumps(expected, sort_keys=True))
        except (OSError, ValueError) as e:
            alike, problem = False, str(e)
        good &= alike
        what = params.get("name", params.get("uri", ""))
        country = params.get("arguments", {}).get("country", "")
        print(f"{'the same' if alike else 'NOT THE SAME'}  {time.monotonic() - start:4.1f} s  {method} {what} {country} {problem}".rstrip())
    return good


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--http", type=int, metavar="PORT")
    ap.add_argument("--guide", nargs="?", const="", metavar="COUNTRY")
    ap.add_argument("--same", metavar="URL")
    o = ap.parse_args()
    if o.guide is not None:
        print(guide.told(o.guide))
    elif o.same:
        sys.exit(not same(o.same))
    elif o.http:
        server = ThreadingHTTPServer(("127.0.0.1", o.http), Page)
        print(f"http://127.0.0.1:{o.http}{web.PATH}   Stop it with Ctrl+C", file=sys.stderr)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            server.server_close()
    else:
        pipe()


if __name__ == "__main__":
    main()
