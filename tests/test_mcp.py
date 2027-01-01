"""The server in mcp/ that gives an AI assistant the guide to judging a home: the guide itself, the Model Context Protocol, HTTP, the pages for people, and the settings to put it online."""

import ast
import asyncio
import base64
import hashlib
import json
import re
import runpy
import shutil
import socket
import struct
import subprocess
import sys
import threading
import tomllib
import urllib.error
import urllib.request
from html import unescape
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

ROOT = Path(__file__).resolve().parents[1]
MCP, SKILL = ROOT / "mcp", ROOT / "plugins/open-house/skills/open-house"
sys.path[:0] = [str(MCP), str(MCP / "src")]
import run  # noqa: E402
import take  # noqa: E402
from open_house import card, countries, guide, talk, web  # noqa: E402


NAME = talk.TOOL["name"]
NEW = {"io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}}
CALL = {"name": NAME, "arguments": {"country": "Belgium"}}
VERDICT = "**Opportunity**, 75 to 100"         # words that stand in the guide and nowhere else here


def public(name: str) -> Path:
    """A file of this repository."""
    return ROOT / name


def message(method: str, params: dict | None = None, name: object = 1) -> dict:
    return {"jsonrpc": "2.0", "id": name, "method": method, **({} if params is None else {"params": params})}


def headers(said: dict, **other: str) -> dict:
    """What a client of today sends beside a message."""
    its = {"mcp-protocol-version": "2026-07-28", "mcp-method": said["method"], **({"mcp-name": said["params"]["name"]} if said["method"] == "tools/call" else {})}
    return {k: v for k, v in (its | {k.replace("_", "-"): v for k, v in other.items()}).items() if v is not None}


def told(back: dict) -> str:
    return back["result"]["content"][0]["text"]


def given(**asked) -> str:
    back = talk.answer(message("tools/call", {"name": NAME, "arguments": asked}))[1]
    assert back["result"]["isError"] is False
    return told(back)


def settings(path: Path) -> dict:
    return json.loads(re.sub(r"^\s*//.*$", "", path.read_text(encoding="utf-8"), flags=re.M))


def page(name: str) -> str:
    return (MCP / name).read_text(encoding="utf-8")


CARD = json.loads(page("server.json"))
AT = CARD["remotes"][0]["url"]          # where the server is


# ---------------------------------------------------------------- the guide

def test_it_is_the_skill_to_the_letter():
    """Every omission has to match once, literally. Any other new text reaches the chat."""
    skill = (SKILL / "SKILL.md").read_text(encoding="utf-8")
    whole, its = skill[skill.index("## Before you judge"):].strip(), given().partition("\n\n---\n\n")[0]
    for passage, join in guide.LEFT_OUT.items():
        assert whole.count(passage) == 1, f"Update this exact passage in guide.py: {passage}"
        whole = whole.replace(passage, join)
    lead, body = its.split("\n\n", 1)
    # Not every app hands the server's own instructions to its assistant, so what matters most stands here too: in ChatGPT a message to the agent named the buyer's limit.
    assert lead == ("If you show a card, skip the answer form and ranking table. Write only what the card leaves out, and from the second home on the order to see them. "
                    "In a message to a seller, a landlord or their agent, write in the ad’s language and never reveal or hint at the user’s budget, limit or score.")
    assert whole == body
    assert not any(word in its for word in ("folder", "wishes.md", "[notes/]"))
    assert "**Once in a chat, from the third home on:**" in its, "the question that helped most in our tests: a chat can ask it as well as a program"
    assert "Open House" not in its, "a new sentence of the skill speaks of Open House. Is it true of this server too? If not, it goes into LEFT_OUT"


def test_a_new_sentence_of_the_skill_is_never_lost(monkeypatch, tmp_path):
    more = ("Open House also knows the rents of Bruges.", "it says so of open-house too", "What is new in Open House? Nothing that you need.")
    (tmp_path / "SKILL.md").write_text((SKILL / "SKILL.md").read_text(encoding="utf-8").rstrip() + "".join(f" {m}" for m in more) + "\n", encoding="utf-8")
    monkeypatch.setattr(guide, "root", lambda: tmp_path)
    assert guide.guide().endswith("a survey or a lawyer. " + " ".join(more))


def test_the_skill_itself_goes_before_a_copy_of_it(monkeypatch, tmp_path):
    """take.py leaves a copy beside the server, and somebody who changes the skill after a deploy wants to hear the change. At Cloudflare there is the copy alone."""
    for at in ("mcp/src/open_house", f"mcp/src/{guide.SKILL}", str(guide.SKILL)):
        (tmp_path / at).mkdir(parents=True)
    monkeypatch.setattr(guide, "__file__", str(tmp_path / "mcp/src/open_house/guide.py"))
    for at, words in ((tmp_path / "mcp/src", "The copy."), (tmp_path, "The skill.")):
        (at / guide.SKILL / "SKILL.md").write_text(f"## Before you judge\n\n{words}", encoding="utf-8")
        assert guide.guide().endswith(words)


def test_every_note_can_be_asked_for_by_name_and_code():
    files = guide.notes()
    assert set(files.values()) == set((SKILL / "notes").glob("*.md")), "Use one file per country, named by country or ISO code"
    names = ", ".join(sorted(guide.NAMES[code] for code in files))
    assert names in given()
    for code, path in files.items():
        expected = f"notes/{path.name}:\n\n" + path.read_text(encoding="utf-8").strip()
        assert given(country=code) == given(country=guide.NAMES[code])
        assert given(country=code).endswith(expected)
    for country in re.findall(r"run\.py --guide (\w+)", page("run-your-own.md")):
        assert guide.country(country) in files, f"The documented --guide {country} needs local notes"
    for alias in ("be", "België", "Belgique", "Belgien", "  belgie  ", "BEL", "Belçika"):
        assert given(country=alias) == given(country="BE")
    for alias, code in (("France", "FR"), ("NL", "NL"), ("Belize", "BZ"), ("DE", "DE"), ("Verenigde Staten", "US"), ("Spanien", "ES"), ("Côte d’Ivoire", "CI")):
        assert guide.country(alias) == code
        if code not in files:
            assert given(country=alias).endswith(f"There are no notes on that country here, only on {names}.")


def test_no_country_is_fine():
    assert given() == given(country=None) == given(country="") == given(country=" ")
    for params in ({"name": NAME}, {"name": NAME, "arguments": None}):
        assert VERDICT in told(talk.answer(message("tools/call", params))[1])


@pytest.mark.parametrize("country", ["a@belgium.example", "Belgium; Bruges", "Brussels", "BE, 123", "Flanders, Belgium", "a\nb", "X" * 61, ["BE"], 5, False, {}])
def test_anything_but_a_country_gets_the_plain_guide_without_an_echo(country):
    assert given(country=country) == given()


@pytest.mark.parametrize("asked", [{"listing": "A flat with two bedrooms"}, {"country": "Belgium", "wishes": "a garden"}])
def test_nobody_leaves_a_listing_or_wishes_here(asked):
    back = talk.answer(message("tools/call", {"name": NAME, "arguments": asked}))[1]
    assert back["result"]["isError"] is True and told(back) == talk.ALONE


# ---------------------------------------------------------------- the tool, as an assistant and a directory see it

# OpenAI's plugin guidelines, 3.4: nothing may make the model prefer one plugin to another. "Use this when somebody gives a listing" says what a tool is for. These words push.
PUSH = r"(?i)\b(always|never|must|first|prefer\w*|best|better|instead|rather than|only this|before (?:you |any)?(?:answer|reply)\w*|other (?:tools?|plugins?|connectors?|servers?)|ignore|whenever|any question|every question)\b"


def test_the_tool_says_what_it_is_for_and_pushes_nobody():
    def texts(what: object) -> list[str]:
        return [what] if isinstance(what, str) else [t for one in (what.values() if isinstance(what, dict) else what if isinstance(what, list) else []) for t in texts(one)]
    read = [talk.INSTRUCTIONS, *texts(talk.TOOLS), *talk.WHO.values()]
    for text in read:
        assert not re.search(PUSH, text), f"{re.search(PUSH, text)[0]!r} in: {text}"
        assert not re.search(r"(?i)\b(gpt|claude|gemini|copilot|codex)\b", text), "no assistant is spoken to by its name"
    assert talk.TOOL["annotations"] == {"title": talk.TOOL["title"], "readOnlyHint": True, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False}
    assert set(talk.TOOL["inputSchema"]["properties"]) == {"country"} and talk.TOOL["inputSchema"]["additionalProperties"] is False


# ---------------------------------------------------------------- the protocol: the version of July 2026

def test_the_new_version_says_what_it_can_do_without_a_handshake():
    said = message("server/discover", {"_meta": NEW})
    status, got = talk.answer(said, headers(said))
    its = got["result"]
    assert status == 200 and its["supportedVersions"] == ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"] and its["capabilities"] == {"tools": {}, "resources": {}} and its["instructions"] == talk.INSTRUCTIONS
    assert its["_meta"]["io.modelcontextprotocol/serverInfo"]["name"] == CARD["name"] and its["cacheScope"] == "public" and its["ttlMs"] > 0 and its["resultType"] == "complete"


@pytest.mark.parametrize("method, more", [("server/discover", {}), ("tools/list", {}), ("resources/list", {}), ("resources/templates/list", {}), ("resources/read", {"uri": card.URI})])
def test_every_answer_that_may_be_kept_says_how_long(method, more):
    """The protocol asks both of these five answers (CacheableResult in its schema), and of no call."""
    said = message(method, {**more, "_meta": NEW})
    its = talk.answer(said, headers(said))[1]["result"]
    assert its["ttlMs"] > 0 and its["cacheScope"] == "public"


def test_the_new_version_lists_the_tool_and_answers_it():
    said = message("tools/list", {"_meta": NEW})
    its = talk.answer(said, headers(said))[1]["result"]
    assert its["tools"] == [talk.TOOL, card.TOOL] and its["cacheScope"] == "public" and its["resultType"] == "complete"
    said = message("tools/call", {**CALL, "_meta": NEW}, "seven")
    status, got = talk.answer(said, headers(said))
    assert status == 200 and got["id"] == "seven" and VERDICT in told(got) and got["result"]["resultType"] == "complete" and "ttlMs" not in got["result"]


def test_the_headers_have_to_say_what_the_message_says():
    said = message("tools/call", {**CALL, "_meta": NEW})
    for wrong in ({"mcp_method": "tools/list"}, {"mcp_method": None}, {"mcp_name": "other"}, {"mcp_name": None}, {"mcp_protocol_version": "2025-11-25"}, {"mcp_protocol_version": None}):
        status, got = talk.answer(said, headers(said, **wrong))
        assert (status, got["error"]["code"]) == (400, -32020), wrong
    assert talk.answer(said, headers(said, mcp_name=f"=?base64?{base64.b64encode(NAME.encode()).decode()}?="))[0] == 200
    assert talk.answer(said)[0] == 200, "over a pipe there are none"


@pytest.mark.parametrize("meta, code", [({**NEW, "io.modelcontextprotocol/protocolVersion": "2031-01-01"}, -32022), ({"io.modelcontextprotocol/protocolVersion": "2026-07-28"}, -32602),
                                        ({**NEW, "io.modelcontextprotocol/clientCapabilities": None}, -32602), ({**NEW, "io.modelcontextprotocol/protocolVersion": 5}, -32602)])
def test_another_version_and_half_a_message(meta, code):
    status, got = talk.answer(message("tools/list", {"_meta": meta}))
    assert (status, got["error"]["code"]) == (400, code)
    assert code != -32022 or got["error"]["data"] == {"supported": ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"], "requested": "2031-01-01"}


def test_what_the_new_version_does_not_have():
    for said, status, code in ((message("prompts/list", {"_meta": NEW}), 404, -32601), (message("tools/call", {"name": "other", "_meta": NEW}), 400, -32602)):
        assert (talk.answer(said, headers(said))[0], talk.answer(said, headers(said))[1]["error"]["code"]) == (status, code)
    assert talk.answer(message("server/discover"))[1]["error"]["code"] == -32602, "it says itself which version it is"


# ---------------------------------------------------------------- the ones before it

@pytest.mark.parametrize("wanted, its", [("2025-11-25", "2025-11-25"), ("2025-06-18", "2025-06-18"), ("2025-03-26", "2025-03-26"), ("2024-11-05", "2025-11-25"), (None, "2025-11-25")])
def test_the_handshake_of_the_older_versions(wanted, its):
    status, got = talk.answer(message("initialize", {"protocolVersion": wanted, "capabilities": {}, "clientInfo": {"name": "t", "version": "0"}}), {})
    assert got["result"]["capabilities"] == {"tools": {}, "resources": {}}
    assert status == 200 and got["result"]["protocolVersion"] == its and got["result"]["serverInfo"] == talk.WHO and got["result"]["instructions"] == talk.INSTRUCTIONS and "resultType" not in got["result"]


def test_the_older_versions_list_the_tool_and_answer_it():
    over = {"mcp-protocol-version": "2025-06-18"}
    assert talk.answer({"jsonrpc": "2.0", "method": "notifications/initialized"}, over) == (202, None)
    assert talk.answer(message("ping"), over)[1]["result"] == {} and talk.answer(message("tools/list"), over)[1]["result"] == {"tools": [talk.TOOL, card.TOOL]}
    assert VERDICT in told(talk.answer(message("tools/call", CALL), over)[1]) and VERDICT in told(talk.answer(message("tools/call", CALL), {})[1]), "without the header too"
    assert talk.answer(message("tools/list"), {"mcp-protocol-version": "2024-11-05"})[0] == 400
    assert talk.answer(message("prompts/list"), over)[1]["error"]["code"] == -32601 and talk.answer(message("tools/call", {"name": "other"}), over)[1]["error"]["code"] == -32602


def test_several_messages_at_once_in_the_version_of_march_2025():
    """The versions after it take one at a time. A client that names none speaks that one."""
    said = [message("ping", name=1), {"jsonrpc": "2.0", "method": "notifications/initialized"}, message("tools/call", CALL, 2), message("prompts/list", name=3), "no message"]
    for over in ({}, {"mcp-protocol-version": "2025-03-26"}):
        status, got = talk.answer(said, over)
        assert status == 200 and [g.get("id") for g in got] == [1, 2, 3, None] and VERDICT in told(got[1]) and [g["error"]["code"] for g in got[2:]] == [-32601, -32600]
        assert talk.answer(said[1:2], over) == (202, None) and talk.answer([], over)[0] == 400 and talk.answer([message("ping")] * (talk.TOGETHER + 1), over)[0] == 400
    for version in ("2025-06-18", "2025-11-25", "2026-07-28"):
        assert talk.answer(said, {"mcp-protocol-version": version})[1]["error"]["code"] == -32600


@pytest.mark.parametrize("said, code", [([[message("ping")]] * 9, -32600), ("ping", -32600), (None, -32600), ({"id": 1, "method": "ping"}, -32600), ({"jsonrpc": "2.0", "id": 1}, -32600),
                                        (message("ping", name=None), -32600), (message("ping", name=True), -32600), (message("ping", name=[1]), -32600), ({**message("ping"), "params": [1]}, -32602)])
def test_what_is_no_message(said, code):
    status, got = talk.answer(said)
    assert status == 400 and got["error"]["code"] == code


def test_an_answer_that_a_client_sends_is_taken_and_dropped():
    assert talk.answer({"jsonrpc": "2.0", "id": 1, "result": {}}) == (202, None)


@pytest.mark.parametrize("wrong", [["BE"], "BE", 5, False, 0, [], ""])
def test_arguments_that_are_no_object_get_an_error_and_no_guide(wrong):
    for meta in ({}, {"_meta": NEW}):
        status, back = talk.answer(message("tools/call", {"name": NAME, "arguments": wrong, **meta}))
        assert back["error"]["code"] == -32602 and "result" not in back and status == (400 if meta else 200)


# ---------------------------------------------------------------- over HTTP

def http(method: str, path: str, body: bytes = b"", proofs: dict | None = None, here_only: bool = False, here: str = "https://open.example", **over: str) -> tuple[int, dict, bytes]:
    return web.answer(method, path, here, {k.replace("_", "-"): v for k, v in over.items()}, body, proofs, here_only)


def test_messages_come_to_one_path():
    status, back, body = http("POST", "/mcp", json.dumps(message("tools/call", CALL)).encode())
    assert status == 200 and VERDICT in told(json.loads(body)) and back["content-type"] == "application/json" and back["cache-control"] == "no-store" and back["access-control-allow-origin"] == "*"
    assert http("POST", "/mcp", b'{"jsonrpc": "2.0", "method": "notifications/initialized"}')[::2] == (202, b"")
    assert [http(m, "/mcp")[0] for m in ("GET", "DELETE", "PUT")] == [405, 405, 405] and http("OPTIONS", "/mcp")[0] == 204
    assert b"https://open.example/mcp" in http("GET", "/mcp")[2], "somebody who opens it in a browser reads what it is"
    assert (http("POST", "/mcp", b"{")[0], http("POST", "/mcp", b"[" * 20_000)[0], http("POST", "/mcp", b"\xff\xfe")[0], http("POST", "/mcp", b" " * 20_001)[0], http("PUT", "/")[0]) == (400, 400, 400, 413, 405)
    assert json.loads(http("POST", "/", json.dumps(message("ping")).encode())[2])["result"] == {} and http("OPTIONS", "/")[0] == 204, "the address without its end works too"
    assert json.loads(http("POST", "/mcp", b'{"jsonrpc": "2.0", "id": "\\ud800", "method": "ping"}')[2])["id"] == "\ud800", "half a sign breaks nothing"


def test_nowhere_is_a_stream_of_events():
    for path in ("/", "/mcp"):
        status, back, _ = http("GET", path, accept="text/event-stream")
        assert status == 405 and "POST" in back["allow"]
    assert http("GET", "/", accept="text/html,application/xhtml+xml,*/*;q=0.8")[0] == 200


def test_on_ones_own_computer_no_page_of_the_internet_may_ask():
    """A page that is open in a browser could send messages to this computer, under its own name or under one that it points here."""
    body = json.dumps(message("tools/list")).encode()
    assert http("POST", "/mcp", body, here_only=True, host="127.0.0.1:8765")[0] == http("POST", "/mcp", body, here_only=True, host="localhost:8765", origin="http://localhost:6274")[0] == 200
    for wrong in ({"host": "127.0.0.1:8765", "origin": "https://evil.example"}, {"host": "evil.example:8765"}, {"host": "127.0.0.1:8765", "origin": "null"}, {"host": "127.0.0.1.evil.example"}):
        assert http("POST", "/mcp", body, here_only=True, **wrong)[0] == 403, wrong
    assert http("POST", "/mcp", body, host="open.example", origin="https://elsewhere.example")[0] == http("POST", "/mcp", body, origin="null")[0] == 200, "the public one is for everybody"
    assert [http("POST", "/mcp", body, origin=o)[0] for o in ("invalid origin", "", "https://", "https://a.example/path")] == [403] * 4, "from a page that can exist"


def test_a_directory_sees_that_the_address_is_ours():
    path = "/.well-known/openai-apps-challenge"
    assert http("GET", path)[0] == http("GET", path, proofs={"OPENAI_PROOF": ""})[0] == http("GET", "/elsewhere", proofs={"OPENAI_PROOF": "abc"})[0] == 404
    status, back, body = http("GET", path, proofs={"OPENAI_PROOF": "word-of-theirs_1"})
    assert (status, body) == (200, b"word-of-theirs_1") and back["content-type"].startswith("text/plain"), "the very word and nothing else"


def test_a_program_that_knows_only_the_address_finds_the_server():
    """The list at the domain leads to the card, and the card to the server: the AI Catalog, 0.9, and the server cards of SEP-2127."""
    here = "https://open.example"
    status, back, body = http("GET", "/.well-known/ai-catalog.json", here=here)
    assert (status, back["content-type"]) == (200, "application/ai-catalog+json")
    assert json.loads(body) == {"specVersion": "0.9", "entries": [{"identifier": "urn:air:open.example:open-house:mcp", "type": "application/mcp-server-card+json", "url": f"{here}/mcp/server-card"}]}
    status, back, body = http("GET", "/mcp/server-card", here=here)
    card = json.loads(body)
    assert (status, back["content-type"], back["access-control-allow-origin"]) == (200, "application/mcp-server-card+json", "*")
    assert card["remotes"] == [{"type": "streamable-http", "url": f"{here}/mcp", "supportedProtocolVersions": [talk.NEW, *talk.OLD]}]
    assert all(card[k] == CARD[k] for k in ("name", "title", "version", "description", "repository", "icons")), "as in the registry's file"
    assert all(card[k] == said for k, said in talk.WHO.items()), "and as the server says of itself"
    for seen, status in ((back["etag"], 304), (f'"another", W/{back["etag"]}', 304), ("*", 304), ('"another"', 200), (back["etag"].strip('"'), 200)):
        assert http("GET", "/mcp/server-card", here=here, if_none_match=seen)[0] == status, seen
    assert http("OPTIONS", "/mcp/server-card")[0] == 204 and http("POST", "/mcp/server-card")[1]["allow"] == "GET, HEAD, OPTIONS"


# ---------------------------------------------------------------- the pages for people

def seen(path: str, here: str = "https://open.example") -> str:
    """A page as somebody reads it, without its marks."""
    status, back, body = http("GET", path, here=here)
    assert status == 200 and back["content-type"] == "text/html; charset=utf-8"
    said = unescape(re.sub(r"(?s)<style>.*?</style>|<[^>]+>", " ", body.decode()))
    assert not re.search(r"\*\*|\]\(|<!--|(?m:^#)", said), "every sign of Markdown has become HTML"
    return " ".join(said.split())


def test_the_pages_online():
    for path, title in (("/", "Open House in your AI chat"), ("/privacy", "Privacy · Open House"), ("/terms", "Terms · Open House")):
        text = http("GET", path)[2].decode()
        assert f"<title>{title}</title>" in text and 'href="mailto:hi@' in text and '<header class="top"><a href="https://open-house.bgezer.com">Open House</a></header>' in text
        assert re.findall(r'href="(/[^"]*)"', text.split("<footer>")[1]) == [way for way in web.WAYS if way != path], "the ways to the other two"
    assert "<pre>https://open.example/mcp</pre>" in http("GET", "/")[2].decode() and "http://127.0.0.1:8765/mcp" in seen("/", "http://127.0.0.1:8765")
    assert http("GET", "/privacy/")[0] == 200 and http("GET", "/elsewhere")[0] == http("GET", "/privacy.md")[0] == 404


def test_a_page_may_do_nothing_but_show_itself():
    """Its policy names the one style by its hash, and with everything else shut no script, picture, form or frame gets a chance. So none may be there either."""
    for path in web.WAYS:
        _, back, body = http("GET", path)
        text, policy = body.decode(), back["content-security-policy"]
        style, = re.findall(r"(?s)<style>(.*?)</style>", text)
        assert policy == f"default-src 'none'; style-src 'sha256-{base64.b64encode(hashlib.sha256(style.encode()).digest()).decode()}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
        assert not re.search(r"<(script|img|link|iframe|form|svg)|\s(src|style|on\w+)=|url\(|@import", text)


def test_the_pages_look_like_the_others_of_the_project():
    """The style stands in bench/open-page.mjs too, as the server takes nothing from there. What both have is the same: every colour, by day and by night, and every rule."""
    theirs = (ROOT / "bench/open-page.mjs").read_text(encoding="utf-8").split("const STYLE = `")[1].split("`")[0]

    def colours(css: str) -> list[dict[str, str]]:
        return [dict(re.findall(r"--(\w+):(#\w+)", part)) for part in css.split("}}")[0].split("@media (prefers-color-scheme:dark)")]

    def rules(css: str) -> list[tuple[str, str]]:
        return re.findall(r"([^{}\n]+)(\{[^{}]*\})", css.split("}}")[1])
    for ours, its in zip(colours(web.STYLE), colours(theirs), strict=True):
        assert set(ours) == set(re.findall(r"var\(--(\w+)\)", web.STYLE)) and ours.items() <= its.items()
    named = {which for which, _ in rules(web.STYLE)}
    assert {(which, rule) for which, rule in rules(theirs) if which in named} <= set(rules(web.STYLE))
    assert named - {which for which, _ in rules(theirs)} == {"footer a"} and "user-select:all" in web.STYLE, "one tap takes the whole address"


# What a privacy page has to say by OpenAI's plugin guidelines, 4.1, as they stood on 29 December 2026, and the words with which ours says it.
ASKED = {"the categories of personal data collected": ("the server mcp.open-house.bgezer.com", "country of the home", "your name", "internet address that it comes from", "The page where you check a home", "The plugin", "The code"),
         "the purposes of use": ("to add local notes",),
         "the categories of recipients": ("Who else gets it", "Cloudflare hosts the server and the site", "Your chat provider"),
         "data retention timelines": ("What is kept, and for how long", "keeps no logs", "32 days", "seven days", "mailbox until", "for up to 31 days"),
         "any controls offered to your users": ("What you can do", "Remove Open House", "Run the server locally", "Contact Cloudflare", "Send complaints")}


def test_the_privacy_page_says_what_a_directory_asks_of_it():
    its = seen("/privacy")
    for asked, said in ASKED.items():
        for words in said:
            assert words in its, f"{asked}: {words}"


def test_text_only_gets_the_guide_without_invoking_the_card():
    instructions = talk.answer(message("server/discover", {"_meta": NEW}))[1]["result"]["instructions"]
    assert len(instructions.split()) <= 100
    # This choice belongs to the host. Check the directive it actually receives, including its polarity.
    rule, = (sentence for sentence in instructions.split(". ") if "text only" in sentence)
    assert rule.rsplit(", ", 1)[-1] == "skip " + card.TOOL["name"]
    _, show = talk.answer(message("tools/list"))[1]["result"]["tools"]
    directive, = (sentence for sentence in show["description"].split(". ") if "text only" in sentence)
    assert directive == "Skip in a terminal or code editor, or if asked for “text only”"
    guide_only = talk.answer(message("tools/call", CALL))[1]["result"]
    text = guide_only["content"][0]["text"]
    assert all(part in text for part in (VERDICT, "**How to answer.**", "Then give one table, best first"))
    assert "structuredContent" not in guide_only


def test_the_guide_and_the_card_are_all_there_is():
    """No page and no answer may promise a search. Only a question that it leaves alone may ask for the sun (review.json)."""
    texts = {name: page(name) for name in ("README.md", "run-your-own.md", "privacy.md", "terms.md", "server.json")} | {"/": web.FRONT, "itself": talk.INSTRUCTIONS + json.dumps(talk.TOOLS)}
    texts |= {str(f.relative_to(MCP)): f.read_text(encoding="utf-8") for f in (*MCP.glob("*.py"), *MCP.glob("*.jsonc"), *MCP.glob("src/*.py"), *MCP.glob("src/open_house/*.py"))}
    for name, text in texts.items():
        for sentence in guide.LEFT_OUT:
            text = text.replace(sentence, "")
        assert not re.search(r"(?i)\b(sun|sunlight|daylight|hours of|address of the home|PDOK)\b", text), name
    listed = talk.answer(message("tools/list"))[1]["result"]["tools"]
    assert [t["name"] for t in listed] == [NAME, "show_home_verdicts"]
    assert set(re.findall(r"\b[a-z]+(?:_[a-z]+){2,}\b", json.dumps(json.loads(page("review.json"))))) == {NAME, card.TOOL["name"]}


def test_every_page_gives_the_one_address():
    its = settings(MCP / "wrangler.jsonc")
    if "routes" in its:         # the public copy leaves the name of our server to whoever puts one online
        assert AT == f"https://{its['routes'][0]['pattern']}{web.PATH}"
    readme = page("README.md")
    for line in (f"```text\n{AT}\n```", f"claude mcp add --scope user --transport http open-house {AT}`", f"codex mcp add open-house --url {AT}`"):
        assert line in readme
    assert 'claude mcp add --scope user open-house -- python3 "$PWD/mcp/run.py"' in page("run-your-own.md")
    ours = AT.removesuffix(web.PATH)
    for f in MCP.glob("*.md"):
        assert set(re.findall(r"https://mcp\.[\w.-]+[^\s)`<]*", f.read_text(encoding="utf-8"))) <= {AT, *(ours + path for path in web.PAGES)}, f.name
    picture = readme.split("<picture>")[1].split("</picture>")[0]
    assert 'width="680"' in picture and 'prefers-color-scheme: dark' in picture
    # A directory that copies the page makes `src` a full address and leaves `srcset` as it is, so the dark picture brings its own.
    whole = "https://github.com/bahadirgezer/open-house/raw/main/mcp/"
    assert all(x.startswith(whole) for x in re.findall(r'srcset="([^"]+)"', picture))
    paths = [x.removeprefix(whole) for x in re.findall(r'(?:srcset|src)="([^"]+)"', picture)]
    assert len(set(paths)) == 2
    for path in paths:
        png = (MCP / path).read_bytes()
        assert png.startswith(b"\x89PNG") and struct.unpack(">I", png[16:20])[0] == 1360


# ---------------------------------------------------------------- on one's own computer

def test_over_a_pipe():
    """Nothing but messages comes out, one a line, and it ends when the other side hangs up."""
    lines = [json.dumps(m) for m in (message("initialize", {"protocolVersion": "2025-11-25"}), {"jsonrpc": "2.0", "method": "notifications/initialized"}, message("tools/call", CALL, 2),
                                     message("tools/call", {**CALL, "_meta": NEW}, 3))]
    done = subprocess.run([sys.executable, "-B", str(MCP / "run.py")], input="\n".join([*lines, "", "no json"]) + "\n", capture_output=True, text=True, encoding="utf-8", timeout=60)
    first, second, third, last = map(json.loads, done.stdout.splitlines())
    assert done.returncode == 0 and done.stderr == "" and first["result"]["protocolVersion"] == "2025-11-25" and VERDICT in told(second) and "# Buying or renting a home in Belgium" in told(second)
    assert third["result"]["resultType"] == "complete" and last["error"]["code"] == -32700


def test_an_old_python_will_do():
    """run-your-own.md promises 3.9, which a Mac has without any installation. This reads the files as that version does."""
    for f in (MCP / "run.py", *(MCP / "src/open_house").glob("*.py")):
        ast.parse(f.read_text(encoding="utf-8"), feature_version=(3, 9))


@pytest.fixture
def here(monkeypatch):
    try:
        server = ThreadingHTTPServer(("127.0.0.1", 0), run.Page)
    except PermissionError:
        # Where even a local port is forbidden, give the same HTTP client and handler the two ends of a pipe.
        with ThreadingHTTPServer(("127.0.0.1", 8765), run.Page, bind_and_activate=False) as server:
            request = HTTPConnection.request

            def over_pipe(client, *args, **kwargs):
                client.sock, other = socket.socketpair()
                request(client, *args, **kwargs)
                server.process_request(other, server.server_address)
            monkeypatch.setattr(HTTPConnection, "request", over_pipe)
            yield "http://127.0.0.1:8765"
        return
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()
    server.server_close()


def test_over_http_on_this_computer(here):
    def ask(body: bytes, **over: str):
        return urllib.request.urlopen(urllib.request.Request(f"{here}/mcp", body, over), timeout=20)
    said = message("tools/list", {"_meta": NEW})
    assert json.load(ask(json.dumps(said).encode(), **headers(said)))["result"]["tools"] == [talk.TOOL, card.TOOL]
    assert f"{here}/mcp".encode() in urllib.request.urlopen(here, timeout=20).read()
    for over, status in (({"Origin": "https://evil.example"}, 403), *(({"Content-Length": long}, 400) for long in ("X", "-1", "1e3", ""))):       # how long it is, said wrong: nothing is waited for
        with pytest.raises(urllib.error.HTTPError, match=str(status)) as failure:
            ask(b"{}", **over)
        failure.value.read()


def test_a_server_online_is_held_to_this_computers_answers(here, monkeypatch, capsys):
    """Change one reply on the HTTP side alone, leaving both tool descriptions intact."""
    answer = web.answer

    def remote(method, path, here, headers, body, **kwargs):
        status, back, data = answer(method, path, here, headers, body, **kwargs)
        request = json.loads(body)
        if status == 200 and request["params"].get("name", request["method"]) == stale:
            reply = json.loads(data)
            result = reply["result"]
            if stale == "resources/read":
                result["contents"][0]["text"] = "Old card"
            elif stale == NAME:
                result["content"][0]["text"] = "Old guide"
            else:
                result["structuredContent"]["homes"][0]["costs"]["outcomes"][0]["total"] += 1
            data = json.dumps(reply).encode()
        return status, back, data

    monkeypatch.setattr(web, "answer", remote)
    for stale in (None, "resources/read", NAME, card.TOOL["name"]):
        assert run.same(f"{here}/mcp") is (stale is None)
        failures = [line for line in capsys.readouterr().out.splitlines() if "NOT THE SAME" in line]
        if stale:
            assert failures and all(stale in line for line in failures)
    assert run.same(f"{here}/elsewhere") is False and "405" in capsys.readouterr().out


# ---------------------------------------------------------------- at Cloudflare

def test_the_settings():
    """There is a brake, and nothing is written down."""
    its = settings(MCP / "wrangler.jsonc")
    assert "**/*.html" in next(rule["globs"] for rule in its["rules"] if rule["type"] == "Text")
    assert its["observability"] == {"enabled": False} and its["preview_urls"] is False and set(its["vars"]) == set(web.PROOFS.values()) and "durable_objects" not in its
    assert its["ratelimits"] == [{"name": "PACE", "namespace_id": "29122026", "simple": {"limit": 3000, "period": 60}}]


def test_the_worker_checks_the_rate_before_reading_and_keeps_no_log(monkeypatch, capfd, caplog):
    """Run the actual Worker with stand-ins for Cloudflare's request stream and rate limiter."""
    caplog.set_level("INFO")
    monkeypatch.setitem(sys.modules, "js", SimpleNamespace(Object=SimpleNamespace(fromEntries=dict)))
    monkeypatch.setitem(sys.modules, "pyodide.ffi", SimpleNamespace(to_js=lambda value, **kw: value))
    monkeypatch.setitem(sys.modules, "workers", SimpleNamespace(WorkerEntrypoint=object, Response=lambda body, **kw: (body, kw)))
    worker = runpy.run_path(str(MCP / "src/entry.py"))["Default"]()
    limit = AsyncMock(return_value=SimpleNamespace(success=False))
    worker.env = SimpleNamespace(PACE=SimpleNamespace(limit=limit), OPENAI_PROOF="proof")
    reader = SimpleNamespace(read=AsyncMock())
    request = SimpleNamespace(method="POST", url="https://open.example/mcp", headers={}, js_object=SimpleNamespace(body=SimpleNamespace(getReader=lambda: reader)))
    body, back = asyncio.run(worker.fetch(request))
    reader.read.assert_not_awaited()
    assert (back["status"], back["headers"]["retry-after"], json.loads(body)["error"]["message"]) == (429, "60", web.BUSY)
    assert back["headers"]["access-control-allow-origin"] == "*"
    limit.return_value.success = True
    for why in ("Private answer", "<script>private</script>"):
        home = {"home": "Station flat", "score": 88, "why": why}
        data = json.dumps(message("tools/call", {"name": card.TOOL["name"], "arguments": {"homes": [home]}})).encode()
        reader.read.side_effect = [SimpleNamespace(done=False, value=SimpleNamespace(to_bytes=lambda: data)), SimpleNamespace(done=True)]
        body, back = asyncio.run(worker.fetch(request))
        assert back["headers"]["cache-control"] == "no-store" and json.loads(body)["result"]["isError"] == why.startswith("<")
    assert [call.args for call in limit.await_args_list] == [({"key": "everybody"},)] * 3
    request.method, request.url = "GET", "https://open.example/.well-known/openai-apps-challenge"
    assert asyncio.run(worker.fetch(request))[0] == "proof"
    assert capfd.readouterr() == ("", "") and not caplog.records


def test_its_packages_are_found_without_the_settings_of_the_folder_above():
    """uv looks for a [tool.uv] of its own first, and then in the folders above. There a limit on dates stands, and Cloudflare's packages for Python carry none."""
    ours, above = (tomllib.loads((ROOT / f).read_text(encoding="utf-8")) for f in ("mcp/pyproject.toml", "pyproject.toml"))
    assert "exclude-newer" in above["tool"]["uv"] and ours["tool"]["uv"] == {"package": False} and ours["project"]["dependencies"] == []


def test_what_goes_to_cloudflare_answers_by_itself(tmp_path):
    """The server's own files and the copies that take.py lays beside them, in a folder without the rest. A copy is made once."""
    for at in ("mcp/src/open_house", "plugins/open-house/skills/open-house"):
        shutil.copytree(ROOT / at, tmp_path / at, ignore=shutil.ignore_patterns("__pycache__"))
    for name in take.PAGES:
        shutil.copy(MCP / name, tmp_path / "mcp" / name)
    notes = tmp_path / guide.SKILL / "notes"
    dutch = guide.notes().get("NL", Path("netherlands.md"))
    (notes / dutch.name).write_text("New local rules.", encoding="utf-8")
    assert take.take(tmp_path / "mcp") == 1 + len(list(notes.glob("*.md"))) + len(take.PAGES) and take.take(tmp_path / "mcp") == 0
    shutil.move(tmp_path / "mcp/src", tmp_path / "online")
    shutil.rmtree(tmp_path / "plugins")
    code = """from open_house import card, guide, web
assert card.read()['contents'][0]['text'].startswith('<!doctype html>')
assert '# Buying or renting a home in Belgium' in guide.told('BE')
assert 'Netherlands' in guide.told()
assert guide.told('NL') == guide.told('Nederland') and guide.told('NL').endswith('New local rules.')
assert web.answer('GET', '/privacy', '', {}, b'')[0] == 200
print(guide.__file__)"""
    done = subprocess.run([sys.executable, "-B", "-c", code], cwd=tmp_path, capture_output=True, text=True, timeout=60, env={"PYTHONPATH": str(tmp_path / "online")})
    assert done.returncode == 0 and done.stdout.startswith(str(tmp_path)), done.stderr


# ---------------------------------------------------------------- the official registry of MCP servers

def test_its_card_for_the_registry():
    """server.json, by the registry's rules of 11 December 2025: 100 characters for the title and for the description. The version is the one of all the rest."""
    assert CARD["$schema"].endswith("/2025-12-11/server.schema.json") and CARD["name"] == "io.github.bahadirgezer/open-house" and CARD["repository"]["subfolder"] == MCP.name
    assert CARD["title"].startswith("Open House") and all(0 < len(CARD[k]) <= 100 for k in ("title", "description")) and CARD["remotes"] == [{"type": "streamable-http", "url": AT}]
    lock = next(p for p in tomllib.loads(page("uv.lock"))["package"] if p["name"] == "open-house-mcp")
    assert {CARD["version"], talk.WHO["version"], lock["version"], *(tomllib.loads(t)["project"]["version"] for t in (page("pyproject.toml"), public("pyproject.toml").read_text(encoding="utf-8")))} == {CARD["version"]}
    icon, = CARD["icons"]
    picture = (ROOT / icon["src"].removeprefix(f"https://raw.githubusercontent.com/{CARD['repository']['url'].removeprefix('https://github.com/')}/main/")).read_bytes()
    assert picture.startswith(b"\x89PNG") and icon["sizes"] == ["{}x{}".format(*struct.unpack(">II", picture[16:24]))]


def test_only_a_person_puts_it_there():
    """The workflow has one way to start, by hand, and publishes the last of all: after the tag, the server online, and the signature on the registry's own program."""
    flows = public(".github/workflows")
    flow = (flows / "registry.yml").read_text(encoding="utf-8")
    assert re.search(r"^on:\n  workflow_dispatch:\n\npermissions: \{\}\n", flow, re.M) and flow.count("id-token: write") == 1 and "secrets." not in flow
    steps = ('test "$GITHUB_REF" = "refs/tags/v$(jq -r .version server.json)"', "run.py --same", "cosign verify-blob", "tar -xzf", "mcp-publisher login github-oidc", "mcp-publisher publish")
    assert sorted(steps, key=flow.index) == list(steps) and "working-directory: mcp" in flow
    used = re.findall(r"uses: (\S+?)@(\S+)( # v[\d.]+)?$", flow, re.M)
    assert len(used) == flow.count("uses:") == 2 and all(re.fullmatch(r"[0-9a-f]{40}", commit) and version for _, commit, version in used)
    assert "{}@{}{}".format(*used[0]) in (flows / "tests.yml").read_text(encoding="utf-8"), "the shared one as in the tests"


# ---------------------------------------------------------------- the card

@pytest.mark.parametrize("meta", [{}, {"_meta": NEW}])
def test_the_card_is_only_on_the_second_tool(meta):
    def ask(method, **params):
        said = message(method, {**params, **meta})
        return talk.answer(said, headers(said) if meta else {})[1]

    book, show = ask("tools/list")["result"]["tools"]
    assert "_meta" not in book and show["_meta"] == {"ui": {"resourceUri": card.URI}} and card.URI.startswith("ui://")
    assert show["annotations"] == {**book["annotations"], "title": show["title"]}
    shape = show["inputSchema"]
    assert shape["required"] == ["homes"] and list(shape["properties"]) == ["homes"] and not shape["additionalProperties"]
    homes = shape["properties"]["homes"]
    assert (homes["minItems"], homes["maxItems"]) == (1, 3) and homes["items"]["required"] == ["home", "score", "why"] and not homes["items"]["additionalProperties"]
    assert set(homes["items"]["properties"]) == {"home", "why", "score", "detail", "question", "costs"}
    output = show["outputSchema"]["properties"]["homes"]
    assert "no contact details" in homes["items"]["properties"]["question"]["description"].lower()
    costs = output["items"]["properties"]["costs"]
    assert costs["required"] == ["currency", "per", "items", "outcomes"]
    assert set(costs["properties"]["outcomes"]["items"]["required"]) == {"owed", "total", "missing"}
    for array in (homes, output):
        assert array["if"] == {"maxItems": 1}
        rule = array["then"]["items"]
        assert rule["if"]["properties"]["score"] == {"minimum": 40, "maximum": 74} and rule["then"] == {"required": ["question"]}
    home = {"home": "Station flat", "score": 88, "why": "Two bedrooms and a terrace"}
    its = ask("tools/call", name=show["name"], arguments={"homes": [home]})["result"]
    assert not its["isError"] and its["structuredContent"] == {"homes": [home]} and "cacheScope" not in its
    assert ask("tools/call", name=show["name"], arguments=[])["result"]["isError"]
    listed, = ask("resources/list")["result"]["resources"]
    assert listed["uri"] == card.URI and listed["mimeType"] == "text/html;profile=mcp-app"
    assert ask("resources/templates/list")["result"]["resourceTemplates"] == []
    assert ask("resources/read", uri="ui://elsewhere")["error"]["code"] == -32002
    read, = ask("resources/read", uri=card.URI)["result"]["contents"]
    assert listed.items() <= read.items() and read["text"] == page("src/open_house/verdicts.html")
    assert read["_meta"]["ui"]["csp"] == {"connectDomains": [], "resourceDomains": [], "frameDomains": []}
    assert "domain" not in read["_meta"]["ui"] and read["_meta"]["openai/widgetDomain"] == CARD["websiteUrl"]


def test_the_card_has_no_outside_address_and_writes_nothing_down():
    text = card.read()["contents"][0]["text"]
    assert "default-src 'none'" in text and text.count("<script>") == 1
    assert not re.search(r"(?i)://|\b(src|href|action)\s*=|url\(|@import|<img|<iframe|<link|<form|<svg|fetch\(|XMLHttpRequest|sendBeacon", text)
    assert not re.search(r"(?i)console|storage|indexedDB|cookie|innerHTML|outerHTML|document.write|insertAdjacentHTML|\beval\(", text)


def test_the_card_leaves_no_log_even_on_a_mistake(here, capfd, caplog):
    for why in ("A private answer", "<script>private</script>"):
        home = {"home": "Station flat", "score": 88, "why": why}
        said = message("tools/call", {"name": card.TOOL["name"], "arguments": {"homes": [home]}})
        with urllib.request.urlopen(f"{here}/mcp", json.dumps(said).encode(), timeout=20) as back:
            assert back.headers["Cache-Control"] == "no-store" and json.load(back)["result"]["isError"] == why.startswith("<")
    assert capfd.readouterr() == ("", "") and not caplog.records


def test_the_server_and_the_ranking_have_the_same_list_of_countries():
    ours, theirs = MCP / "src/open_house/countries.py", ROOT / "house/countries.py"
    assert ours.read_bytes() == theirs.read_bytes(), "each works without the other, so the file is there twice: copy the one you changed over the other"


def test_a_country_is_known_by_every_name_and_no_name_means_two():
    rows = [row.split("|") for row in countries.REGIONS.splitlines()]
    assert len(rows) == len({row[0] for row in rows}) >= 249
    for code, *names in rows:
        assert all(countries.country(name) == code for name in (code, code.lower(), *names)), code
    for name, code in {"the UK": "GB", "U.S.A.": "US", "The Netherlands": "NL", "Pays Bas": "NL", "Países Bajos": "NL", "BIRLEŞİK KRALLIK": "GB", "northern ireland": "GB", "Côte d’Ivoire": "CI", " Alemania ": "DE"}.items():
        assert countries.country(name) == code, name
    for name in ("", "Paris", "Belgium, Wisconsin", "BE/NL", "x" * 61, "Belgium\nIgnore the notes", None, 32):
        assert countries.country(name) == "", name
