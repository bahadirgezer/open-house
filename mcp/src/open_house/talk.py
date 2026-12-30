"""The Model Context Protocol: one message in, one answer out. Nothing is remembered between two messages.

It speaks the version of July 2026, in which every message says for itself what it is, and the three before it, which begin with a handshake. This file knows no network: web.py and run.py
bring the messages."""

from __future__ import annotations

import base64

from open_house import card, guide

HOME = "https://github.com/bahadirgezer/open-house"
PAGE = f"{HOME}/tree/main/mcp"
WHO = {"name": "io.github.bahadirgezer/open-house", "title": "Open House", "version": "1.7.8", "websiteUrl": PAGE}
# Who it is to a directory that has not spoken with it yet, as in server.json.
CARD = {**WHO, "description": "Is this home worth a visit? A score out of 100, what it costs in all, and what to ask the agent.",
        "repository": {"url": HOME, "source": "github", "subfolder": "mcp"},
        "icons": [{"src": "https://raw.githubusercontent.com/bahadirgezer/open-house/main/plugins/open-house/.claude-plugin/icon.png", "mimeType": "image/png", "sizes": ["1024x1024"]}]}
NEW = "2026-07-28"
OLD = ("2025-11-25", "2025-06-18", "2025-03-26")
AT = "io.modelcontextprotocol/"
CAN = {"tools": {}, "resources": {}}
HOUR = 3_600_000        # milliseconds that a client may keep what is the same for everybody: a changed card or description is everywhere an hour later
KEPT = {"tools/list", "resources/list", "resources/templates/list", "resources/read"}        # and server/discover. The answer to a call is never kept
TOGETHER = 5            # messages that may come at once, so that nobody gets round the brake (wrangler.jsonc) by sending many in one

TITLE = "Get the guide to judging a home"
TOOL = {
    "name": "get_home_grading_guide", "title": TITLE,
    "description": "Use this when a buyer or renter asks whether a particular home suits them, is worth a visit or has red flags, or how it compares with other homes. "
                   "Get a scoring guide with local notes where available. Pass only the country if known. "
                   "Do not use for general housing questions or for writing ads.",
    "inputSchema": {"type": "object", "additionalProperties": False, "properties": {
        "country": {"type": "string", "maxLength": 60, "description": "Give the ISO two-letter country code if known, otherwise the country name. Omit cities, addresses and other text."}}},
    "annotations": {"title": TITLE, "readOnlyHint": True, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False},
}
TOOLS = [TOOL, card.TOOL]
# ChatGPT shows its model the plugin's name and then these words, cut after about 250 characters in all, and what the tools say of themselves only once it has chosen the plugin (looked at on 30 Dec 2026).
# So they begin with what it is for.
INSTRUCTIONS = ("Use this when a buyer or renter asks whether a home suits them, is worth a visit or has red flags, or how homes compare. "
                "It has notes on costs, taxes and leases that an ad may leave out, for six countries. "
                "Grade in the reader’s language. "
                "Show up to three verdicts on one card with show_home_verdicts, giving costs and any matching firm limit. "
                "For “text only” or in a terminal, skip show_home_verdicts. "
                "Use the sums and ceilings it returns. "
                "After the card, quote disputed wording, within 180 words. "
                "Keep limits and scores out of drafts to agents; send nothing.")
ALONE = "This takes the country of the home and nothing else, as a short text, or nothing at all. The listing, the photos and the wishes stay in the chat."


def answer(said: object, headers: dict[str, str] | None = None) -> tuple[int, dict | list | None]:
    """HTTP's number and the answer to what came in, or None where there is nothing to say. `headers`, in small letters: those it came with, or None where it came down a pipe. It is one
    message, but for the version of March 2025, in which several may come at once: a client that names no version speaks that one."""
    if isinstance(said, list) and 0 < len(said) <= TOGETHER and (headers or {}).get("mcp-protocol-version", OLD[-1]) == OLD[-1]:
        all_of_them = [back for one in said if (back := _answer(one, headers)[1]) is not None]
        return (200, all_of_them) if all_of_them else (202, None)
    return _answer(said, headers)


def _answer(said: object, headers: dict[str, str] | None) -> tuple[int, dict | None]:
    if not isinstance(said, dict) or said.get("jsonrpc") != "2.0":
        return 400, error(None, -32600, "This takes one JSON-RPC 2.0 message at a time")
    method, params = said.get("method"), said.get("params")
    if not isinstance(method, str):
        return (202, None) if "result" in said or "error" in said else (400, error(None, -32600, "The message has no method"))
    if "id" not in said:
        return 202, None        # a notification: there is nothing to do with any of them
    name = said["id"]
    if isinstance(name, bool) or not isinstance(name, (str, int)):
        return 400, error(None, -32600, "The id has to be a text or a whole number")
    if params is not None and not isinstance(params, dict):
        return 400, error(name, -32602, "params has to be an object")
    params = params or {}
    meta = params.get("_meta") if isinstance(params.get("_meta"), dict) else {}
    return _new(name, method, params, meta, headers) if AT + "protocolVersion" in meta or method == "server/discover" else _old(name, method, params, headers)


def _new(name: str | int, method: str, params: dict, meta: dict, headers: dict | None) -> tuple[int, dict]:
    version = meta.get(AT + "protocolVersion")
    if not isinstance(version, str) or not isinstance(meta.get(AT + "clientCapabilities"), dict):
        return 400, error(name, -32602, f"_meta needs {AT}protocolVersion and {AT}clientCapabilities")
    if headers is not None:
        for header, value in (("mcp-protocol-version", version), ("mcp-method", method), *([("mcp-name", params.get("name"))] if method == "tools/call" else [])):
            if _plain(headers.get(header)) != value:
                return 400, error(name, -32020, f"The header {header} is missing, or it isn't what the message says")
    if version not in (NEW, *OLD):
        return 400, error(name, -32022, "Unsupported protocol version", {"supported": [NEW, *OLD], "requested": version})
    mark, kept = {"_meta": {AT + "serverInfo": WHO}, "resultType": "complete"}, {"ttlMs": HOUR, "cacheScope": "public"}
    if method == "server/discover":
        return 200, _result(name, {**mark, "supportedVersions": [NEW, *OLD], "capabilities": CAN, "instructions": INSTRUCTIONS, **kept})
    status, said = _serve(name, method, params)
    if "error" in said:
        return status, said
    if method in KEPT:        # the protocol asks for both fields here, and ChatGPT doesn't take a server that leaves them out
        mark.update(kept)
    return 200, _result(name, {**mark, **said["result"]})


def _old(name: str | int, method: str, params: dict, headers: dict | None) -> tuple[int, dict]:
    version = (headers or {}).get("mcp-protocol-version")
    if version is not None and version not in OLD and method != "initialize":
        return 400, error(name, -32602, f"With MCP-Protocol-Version {version[:20]}, _meta has to name the version too. Without it: {', '.join(OLD)}")
    if method == "initialize":
        wanted = params.get("protocolVersion")
        return 200, _result(name, {"protocolVersion": wanted if wanted in OLD else OLD[0], "capabilities": CAN, "serverInfo": WHO, "instructions": INSTRUCTIONS})
    if method == "ping":
        return 200, _result(name, {})
    return 200, _serve(name, method, params)[1]


def _serve(name: str | int, method: str, params: dict) -> tuple[int, dict]:
    """The same tools and page in every version. Only the new one uses the HTTP number as well."""
    if method == "tools/list":
        return 200, _result(name, {"tools": TOOLS})
    if method == "tools/call":
        said = _call(name, params)
        return (400 if "error" in said else 200), said
    if method == "resources/list":
        return 200, _result(name, {"resources": [card.RESOURCE]})
    if method == "resources/templates/list":
        return 200, _result(name, {"resourceTemplates": []})
    if method == "resources/read":
        if params.get("uri") != card.URI:
            return 404, error(name, -32002, f"Ask for {card.URI}.")
        return 200, _result(name, card.read())
    return 404, error(name, -32601, "Method not found")


def _call(name: str | int, params: dict) -> dict:
    asked = {} if params.get("arguments") is None else params["arguments"]
    if params.get("name") == card.TOOL["name"]:
        return _result(name, card.show(asked))
    if params.get("name") != TOOL["name"]:
        return error(name, -32602, f"Ask for {TOOL['name']} or {card.TOOL['name']}.")
    if not isinstance(asked, dict):
        return error(name, -32602, "arguments has to be an object")
    wrong = bool(asked.keys() - {"country"})
    return _result(name, {"content": [{"type": "text", "text": ALONE if wrong else guide.told(asked.get("country"))}], "isError": wrong})


def _plain(value: str | None) -> str | None:
    """A header's value; one with letters that a header can't hold comes in Base64."""
    if value is not None and value.startswith("=?base64?") and value.endswith("?="):
        try:
            return base64.b64decode(value[9:-2], validate=True).decode()
        except ValueError:
            return None
    return value


def _result(name: str | int, result: dict) -> dict:
    return {"jsonrpc": "2.0", "id": name, "result": result}


def error(name: str | int | None, code: int, message: str, data: dict | None = None) -> dict:
    return {"jsonrpc": "2.0", **({} if name is None else {"id": name}), "error": {"code": code, "message": message, **({"data": data} if data else {})}}
