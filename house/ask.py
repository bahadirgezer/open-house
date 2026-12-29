"""Puts a question to a language model and gets its answer: Claude through Claude Code, or any model whose service or program speaks OpenAI's chat interface.

    from house.ask import model

    its = model()                                                   # Claude Sonnet 5.6 through Claude Code, which has to be installed and signed in
    its = model("gemma4", api="http://localhost:11434/v1")          # a model on this computer
    its.ask("Is this home one for us? ...", 600).words              # 600: how many seconds it may take

The model gets the question alone: no tools, no files, no memory, and nothing of the settings of whoever asks. house/grade.py and bench/abroad.py ask through here. It needs Python alone."""

from __future__ import annotations

import argparse
import http.client
import ipaddress
import json
import os
import re
import ssl
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from email.message import Message
from functools import partial
from typing import NamedTuple
from urllib.parse import urlsplit

from house import agents

HOME = "https://github.com/bahadirgezer/open-house"          # said with every question to a service, and where a command says where to read on
CLAUDE = "claude-sonnet-5-6"          # who is asked when you name nobody
VERDICTS = {"opportunity": range(75, 101), "maybe": range(40, 75), "no": range(40)}          # with the scores of each, as prompt.md has them
# The model answers in the language of the wishes, and then it translates these too. English, Dutch, French, German, Spanish, Italian and Portuguese. Any other word is no verdict.
WORDS = {word: verdict for verdict, words in {
    "opportunity": "opportunity|kans|buitenkans|gelegenheid|opportuniteit|opportunité|occasion|gelegenheit|chance|oportunidad|opportunità|occasione|oportunidade",
    "maybe": "maybe|misschien|mogelijk|peut-être|vielleicht|quizás|quizá|tal vez|forse|talvez", "no": "no|nee|neen|non|nein|não"}.items() for word in words.split("|")}
# "**Opportunity, 84.**": one of these words, a score, and then the end: a full stop, a dash or the end of the line, in bold or behind it. "**Price, 85.**" and "No, **3** bedrooms" are something else.
FORM = re.compile(rf"^[ \t#>*]*({'|'.join(WORDS)})[ \t]*(?:\*+[ \t]*)?,[ \t]*\**(\d{{1,3}})(?:[ \t]*/[ \t]*100)?(?:[.:][ \t]*\*\*|(?:[ \t]*\*\*)?[ \t]*(?:$|[.:](?=\s|$)|[–—-]\s))", re.I | re.M)
THOUGHTS = re.compile(r"\A.*(?:</think>|\[/THINK\])|(?:<think>|\[THINK\]).*\Z", re.S)      # some servers leave the thinking in the answer, and not all of them with its first tag
SYSTEM = "You help people who are looking for a home."
MOST, FOR_ALL = 4_000_000, {301, 302, 303, 307, 308, 401, 402, 403, 404, 405}

Price = tuple[float, float]


class Answer(NamedTuple):
    words: str = ""
    dollars: float | None = None        # at list price, where that is known
    took: int = 0                       # tokens read. 0: it didn't say
    wrote: int = 0                      # tokens written, thinking and all. 0: it didn't say
    seconds: float = 0.0
    fault: str = ""                     # why there is no usable answer
    bad_reply: bool = False             # the answer was cut off or unreadable, but the service replied


class Refused(Exception):
    """Every question would be turned down: a wrong key, name or address."""


def head(words: str) -> re.Match[str] | None:
    """Where an answer gives its verdict and its score: the first line that begins with one of those words, in the form that prompt.md asks for."""
    return FORM.search(words)


def verdict(answer: str) -> tuple[str, int] | None:
    """The verdict and the score in an answer. They only count together, and when the score is one that goes with the word."""
    found = head(THOUGHTS.sub("", answer))
    return (its, score) if found and (score := int(found[2])) in VERDICTS[its := WORDS[found[1].lower()]] else None


def clean(words: str) -> str:
    """Words of strangers without the signs that steer a terminal, and without those that nobody sees."""
    return "".join(c if c.isprintable() or c in "\n\t" else " " * c.isspace() for c in words)


def plain(text: object, most: int = 300) -> str:
    """Words of a program or a server on one line, without the signs that steer a terminal."""
    return "".join(c for c in " ".join(str(text).split()) if c.isprintable())[:most]


def _cut(answer: Answer) -> Answer:
    """Keep the bill even if the answer broke off after a perfectly good score."""
    where = "" if verdict(answer.words) else " before the verdict"
    return answer._replace(words="", bad_reply=True, fault=f"the answer was cut off{where}: give the model room for more tokens")


def of_claude(model: str, text: str, wait: float) -> Answer:
    """From a model without tools or memory. The empty folder and the empty list of settings also keep the CLAUDE.md of whoever runs this away from it."""
    began = time.monotonic()
    with tempfile.TemporaryDirectory() as empty:
        done = subprocess.run(["claude", "-p", "--model", model, "--system-prompt", SYSTEM, "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence",
                               "--output-format", "json"], input=text, cwd=empty, env=agents.environment(), capture_output=True, text=True, encoding="utf-8", timeout=wait)
    try:
        said = dict(json.loads(done.stdout))
    except (ValueError, TypeError):
        raise Refused(f"Claude Code says: {plain(done.stderr or done.stdout) or 'nothing'}") from None
    if said.get("is_error") or "result" not in said:
        fault = plain(said.get("result") or said.get("subtype") or "it sent no answer")
        if "/login" in fault:               # nobody is signed in
            raise Refused(f"Claude Code says: {fault}")
        return Answer(dollars=said.get("total_cost_usd"), fault=fault)
    used = said.get("usage") or {}
    answer = Answer(str(said["result"]), said.get("total_cost_usd"), sum(used.get(k) or 0 for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")),
                    used.get("output_tokens") or 0, time.monotonic() - began)
    return _cut(answer) if said.get("stop_reason") == "max_tokens" else answer


def dollars(took: int, wrote: int, price: Price | None) -> float | None:
    return (took * price[0] + wrote * price[1]) / 1e6 if price else None


class Unopened(Exception):
    """The connection never opened, so nobody got the question."""


class Plain(http.client.HTTPConnection):
    """Tells a connection that never opened from one that broke later."""

    def connect(self) -> None:
        try:
            super().connect()
        except OSError as why:
            raise Unopened(why) from None


class Safe(Plain, http.client.HTTPSConnection):
    pass


class Line(urllib.request.HTTPHandler):
    def http_open(self, req: urllib.request.Request) -> http.client.HTTPResponse:
        return self.do_open(Plain, req)


class SafeLine(urllib.request.HTTPSHandler):
    def https_open(self, req: urllib.request.Request) -> http.client.HTTPResponse:
        return self.do_open(Safe, req, context=self._context)


class Straight(urllib.request.HTTPRedirectHandler):
    """Follows no redirect: the key is meant for one address."""

    def redirect_request(self, *_: object) -> None:
        return None


def post(url: str, key: str, body: bytes, until: float) -> tuple[int, Message, bytes]:
    """What the server sends, with its status and its head. One that drips or never ends is cut off."""
    head = {"Content-Type": "application/json", "User-Agent": f"open-house ({HOME})"} | ({"Authorization": f"Bearer {key}"} if key else {})
    way = [Straight, Line, SafeLine, *([urllib.request.ProxyHandler({})] if near(urlsplit(url).hostname or "") else [])]          # what is near needs no proxy, and a proxy would read along
    try:
        answer = urllib.request.build_opener(*way).open(urllib.request.Request(url, body, head), timeout=max(until - time.monotonic(), 0.01))
    except urllib.error.HTTPError as refusal:
        answer = refusal
    with answer:
        sent = b""
        while piece := answer.read1(65536):
            sent += piece
            if len(sent) > MOST:
                raise ValueError(f"it sent more than {MOST // 1_000_000} MB")
            if time.monotonic() > until:
                raise TimeoutError
        if answer.status == 200 and answer.length:               # it said how much would come, and less did
            raise http.client.IncompleteRead(sent, answer.length)
        return answer.status, answer.headers, sent


def its_error(sent: bytes) -> str:
    """What the server says went wrong, in full: whoever shows it takes the key out first, and then cuts it."""
    text = sent.decode("utf-8", "replace")
    try:
        its = json.loads(text)
        its = its.get("error") or its.get("message") or its
        return plain(its.get("message") or its if isinstance(its, dict) else its, MOST)
    except (ValueError, AttributeError, RecursionError):
        return plain(re.sub(r"<[^<>]*>", " ", text), MOST)


def of_chat(sent: bytes, price: Price | None) -> Answer:
    """The answer in what the chat interface sends back."""
    try:
        said = json.loads(sent)
        if isinstance(said, dict) and said.get("error"):
            return Answer(fault=f"it sent something else than an answer: {its_error(sent)}")
        choice, used = said["choices"][0], said.get("usage") or {}
        words = choice["message"].get("content") or ""
        if isinstance(words, list):             # Mistral's thinking models send their thoughts and their answer as parts
            words = "".join(part["text"] for part in words if part.get("type") == "text")
        if not isinstance(words, str):
            raise TypeError
        took = int(used.get("prompt_tokens") or 0)
        wrote = max(int(used.get("completion_tokens") or 0), int(used.get("total_tokens") or 0) - took)
        cost = float(used["cost"]) if used.get("cost") is not None else dollars(took, wrote, price) if took and wrote > 0 else None       # OpenRouter says what it took. Some say nothing
    except (ValueError, KeyError, IndexError, TypeError, AttributeError, RecursionError):
        return Answer(bad_reply=True, fault=f"it sent something else than an answer: {its_error(sent)}")
    answer = Answer(words, cost, took, wrote)
    return _cut(answer) if choice.get("finish_reason") in ("length", "max_tokens") else answer


def of_api(url: str, key: str, key_from: str, more: dict, price: Price | None, model: str, text: str, wait: float, pauses: tuple[float, ...] = (5, 15, 45),
           over: threading.Event | None = None) -> Answer:
    """From any service or program that speaks OpenAI's chat interface. It is asked again, three times at most, where the question never reached it, or where it had too many (429).
    After anything else it isn't: the answer can have been made, and paid for. The key is taken out of all that comes back."""
    host = urlsplit(url).hostname
    body = json.dumps({"model": model, "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": text}], "stream": False} | more).encode()
    hide = lambda said: said.replace(key, "…") if key else said
    short = lambda said: hide(plain(said, MOST))[:300]
    began, fault = time.monotonic(), ""
    for pause in (*pauses, None):
        try:
            status, head, sent = post(url, key, body, time.monotonic() + wait)
        except Unopened as why:
            if not isinstance(why.args[0], (ConnectionResetError, ConnectionAbortedError, BrokenPipeError, ssl.SSLEOFError)):          # those come from somebody who is there, and has too much to do
                raise Refused(f"{host} can't be reached: {short(why.args[0])}.") from None
            fault = f"the connection never opened: {short(why.args[0])}"
        except (OSError, http.client.HTTPException) as why:
            its = why.reason if isinstance(why, urllib.error.URLError) else why
            if isinstance(its, TimeoutError):
                return Answer(fault=f"none within {wait:g} seconds")
            return Answer(fault=f"the connection broke after the question was sent, so this one may have cost something: {short(its) or type(its).__name__}")
        except ValueError as why:
            return Answer(fault=short(why))
        else:
            if status == 200:
                its = of_chat(sent, price)
                return its._replace(words=hide(clean(its.words)), fault=short(its.fault), seconds=time.monotonic() - began)
            if status == 401:
                raise Refused(f"{host} doesn't accept the key in {key_from}." if key else f"{host} wants a key. Put it in an environment variable, and name that one with --key-from.")
            fault = f"{status}, {short(its_error(sent) if status not in (301, 302, 303, 307, 308) else 'go to ' + (head.get('Location') or 'nowhere').split('?')[0])}"
            if status in FOR_ALL:
                raise Refused(f"{host} answers {fault}")
            if status >= 500:
                raise Refused(f"{host} answers {fault.rstrip('. ')}. You may have paid for that question, so it isn't asked again now.")
            if status != 429:
                break
            if pause is not None and (head.get("Retry-After") or "").isdecimal():
                pause = min(float(head["Retry-After"]), 120)
        if pause is not None:
            if over is None:
                time.sleep(pause)
            elif over.wait(pause):
                break
    return Answer(fault=fault)


def near(host: str) -> bool:
    """On this computer or in the same network, by its number or by a name that the internet doesn't have."""
    try:
        return not ipaddress.ip_address(host).is_global
    except ValueError:
        return "." not in host or host.endswith((".localhost", ".local", ".lan", ".home", ".internal", ".home.arpa"))


class Model(NamedTuple):
    """Which model is asked, and through what."""
    name: str
    through: str                        # "Claude Code", or where the service is
    at_once: int                        # how many questions it gets at the same time
    of: Callable[..., Answer]
    more: dict = {}                     # what else its service is told
    price: Price | None = None          # dollars for a million tokens, read and written, if you said
    at: str = ""                        # the whole address of its service. Two can share a host

    def ask(self, text: str, wait: float = 600, over: threading.Event | None = None) -> Answer:
        """Its answer, or why there is none. Raises Refused where every other question would be turned down too."""
        try:
            said = self.of(self.name, text, wait, over=over) if self.at else self.of(self.name, text, wait)
            return said._replace(words=clean(said.words))
        except subprocess.TimeoutExpired:
            return Answer(fault=f"none within {wait:g} seconds")
        except FileNotFoundError:
            raise Refused("Claude Code isn't installed here.") from None


def model(name: str | None = None, *, api: str | None = None, key_from: str | None = None, price: Price | None = None, more: dict | None = None, at_once: int | None = None) -> Model:
    """Claude through Claude Code if you name nothing, and with `api` any other: its address, and `key_from`, the environment variable that holds the key for it. Without that no key is sent.
    ValueError says what is wrong or missing."""
    if price and not all(0 <= its < float("inf") for its in price):
        raise ValueError("--price is two amounts in dollars, such as 2 10")
    if api is None:
        if key_from is not None or more is not None:
            raise ValueError("--key-from and --with go with --api, the address of the model that you mean. Without it Claude Code would be asked, so nobody was")
        return Model(name or CLAUDE, "Claude Code", at_once or 6, of_claude, price=price)
    url = api.rstrip("/")
    url += "" if url.endswith("/chat/completions") else "/chat/completions"
    where, key = urlsplit(url), os.environ.get(key_from, "").strip() if key_from else ""
    host = where.hostname or ""
    if where.scheme not in ("http", "https") or not host or where.username or where.port == 0 or any(c.isspace() for c in url):
        raise ValueError("--api is an address such as https://api.deepseek.com or http://localhost:11434/v1, without a name or a password in it")
    if not name:
        raise ValueError("say with --model which model to ask")
    if key_from is not None and not key:            # what was typed is not repeated: it could be the key itself
        raise ValueError("--key-from is the name of an environment variable, and there is none of the name you gave")
    if not (key.isascii() and key.isprintable()):
        raise ValueError(f"what is in {key_from} can't be a key: it has a sign that no key has")
    if key and where.scheme == "http" and not near(host):
        raise ValueError("the key would travel for everybody to read: use https")
    through = where.netloc if host in ("localhost", "127.0.0.1", "::1") else "own network" if near(host) else host
    return Model(name, through, at_once or (1 if near(host) else 6), partial(of_api, url, key, key_from or "", more or {}, price), more or {}, price, url)


def options(p: argparse.ArgumentParser) -> None:
    """The options of a command that say who is asked."""
    p.add_argument("--model", metavar="NAME", help=f"which model: {CLAUDE} if you don't say")
    p.add_argument("--api", metavar="URL", help="any model whose service or program speaks OpenAI's chat interface: its address, such as http://localhost:11434/v1")
    p.add_argument("--key-from", metavar="VARIABLE", help="with --api: the environment variable that holds the key for that address. Without it no key is sent")
    p.add_argument("--price", type=float, nargs=2, metavar=("IN", "OUT"), help="dollars for a million tokens, read and written, to work out the cost")
    p.add_argument("--with", type=json.loads, metavar="JSON", dest="more", help="with --api: more settings for the model")
    p.add_argument("--wait", type=float, default=600, metavar="SECONDS", help="how long an answer may take: 600")


def chosen(p: argparse.ArgumentParser, a: argparse.Namespace, at_once: int | None = None) -> Model:
    """The model that those options name. The command ends where one of them is wrong."""
    if not isinstance(a.more, dict | None):
        p.error("--with is one JSON object")
    try:
        return model(a.model, api=a.api, key_from=a.key_from, price=(a.price[0], a.price[1]) if a.price else None, more=a.more, at_once=at_once)
    except ValueError as why:
        p.error(str(why))
