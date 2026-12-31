"""bench/abroad.py --api, against stand-in servers on this computer: one that knows the answers, and slow, busy, refusing, babbling and lying ones. No model and no network."""

import json
import re
import sys
import threading
import time
from collections.abc import Callable
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from bench import abroad  # noqa: E402
from house import ask  # noqa: E402

HOMES = json.loads(abroad.HOMES.read_text(encoding="utf-8"))
KEY = "sk-this-is-no-real-key-0123456789"
STOP = threading.Event()        # lets the slow servers end when their test does
FITS = {"opportunity": 84, "maybe": 55, "no": 12}


class Server(ThreadingHTTPServer):
    daemon_threads, block_on_close, request_queue_size = True, False, 64


@contextmanager
def server(answer: Callable[[BaseHTTPRequestHandler, dict], None]):
    """A server whose every answer is given by `answer`. Yields its address and the questions that came in."""
    came: list[tuple[str, dict, dict]] = []

    class Its(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            asked = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            came.append((self.path, dict(self.headers), asked))
            try:
                answer(self, asked)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def do_GET(self) -> None:           # what a client that follows a redirect would do
            came.append((self.path, dict(self.headers), {}))
            send(self, 200, "{}")

        def log_message(self, *_: object) -> None:
            pass

    its = Server(("127.0.0.1", 0), Its)
    STOP.clear()
    threading.Thread(target=its.serve_forever, args=(0.02,), daemon=True).start()
    try:
        yield f"http://127.0.0.1:{its.server_address[1]}/v1", came
    finally:
        STOP.set()
        its.shutdown()
        its.server_close()


def send(to: BaseHTTPRequestHandler, status: int, body: str | bytes, **head: str) -> None:
    what = body if isinstance(body, bytes) else body.encode()
    to.send_response(status)
    for name, value in ({"Content-Length": str(len(what))} | {k.replace("_", "-"): v for k, v in head.items()}).items():
        to.send_header(name, value)
    to.end_headers()
    to.wfile.write(what)


def chat(words: object, **more: object) -> str:
    return json.dumps({"choices": [{"message": {"role": "assistant", "content": words}, "finish_reason": "stop"}], "usage": {"prompt_tokens": 3000, "completion_tokens": 200}} | more)


def right_answer(asked: dict) -> str:
    home = next(h for h in HOMES if h["wishes"] in asked["messages"][1]["content"])
    its = home["key"]["allows"][0]
    return f"**{its.capitalize()}, {FITS[its]}.** Because."


@pytest.fixture
def run(monkeypatch, capsys):
    """Runs the script as typed. Gives its exit, all that it printed, and how long it would have waited between two tries."""
    waits: list[float] = []

    class FastEvent(threading.Event):
        def wait(self, timeout=None):
            waits.append(timeout)
            return self.is_set()

    monkeypatch.setattr(abroad, "Event", FastEvent)
    monkeypatch.delenv("API_KEY", raising=False)

    def go(*typed: str, **env: str) -> tuple[object, str, list[float]]:
        for name, value in env.items():
            monkeypatch.setenv(name, value)
        monkeypatch.setattr(sys, "argv", ["abroad.py", *typed])
        try:
            abroad.main()
            end: object = 0
        except SystemExit as e:
            end = e.code
        said = capsys.readouterr()
        return end, f"{said.out}\n{said.err}\n{end}", waits

    return go


def test_a_model_that_knows_gets_a_row_for_the_table(run, tmp_path):
    with server(lambda to, asked: send(to, 200, chat(right_answer(asked)))) as (url, came):
        end, said, _ = run("--api", url, "--model", "its-name", "--times", "2", "--price", "1", "5", "--with", '{"reasoning_effort": "high"}', "--keep", str(tmp_path), "--key-from", "API_KEY", API_KEY=KEY)
    assert end == 0 and "24 of 24 verdicts are right. $0.10 at list price." in said and KEY not in said
    assert re.fullmatch(r"\| `its-name` \| 127\.0\.0\.1:\d+ \(\"reasoning_effort\": \"high\"\) \| 2 \| 24 of 24 \| none \| \$0\.004, 0 seconds \| \d+ [A-Z][a-z]+ 20\d\d \|", said.split("any-ai.md:\n")[1].split("\n")[0])
    assert len(came) == 24 and len(list(tmp_path.glob("*.txt"))) == 24
    path, head, asked = came[0]
    assert path == "/v1/chat/completions" and head["Authorization"] == f"Bearer {KEY}" and asked["model"] == "its-name" and asked["reasoning_effort"] == "high" and asked["stream"] is False
    assert [m["role"] for m in asked["messages"]] == ["system", "user"]
    assert {a["messages"][1]["content"] for _, _, a in came} == {abroad.message(h) for h in HOMES}, "the same questions as Claude gets, without the key"


def test_wrong_verdicts_and_answers_without_one_are_counted_and_named(run):
    def answer(to: BaseHTTPRequestHandler, asked: dict) -> None:
        words = right_answer(asked)
        if "Pennyfold" in asked["messages"][1]["content"]:
            words = "**Opportunity, 90.** Nice."
        if "Strathcorrie" in asked["messages"][1]["content"]:
            words = "What a lovely home! " * 500
        send(to, 200, chat(words))

    with server(answer) as (url, came):
        end, said, _ = run("--api", url, "--model", "m")
    assert end == 0 and "10 of 12 verdicts are right." in said and "Authorization" not in came[0][1]
    assert "| 10 of 12 | en-buy: opportunity; sco-buy: no verdict | 3,000 tokens read, 200 written, 0 seconds |" in said
    assert re.search(r"en-buy .* opportunity 90   <- wrong", said) and re.search(r"sco-buy .* no verdict   <- wrong", said)


def test_a_slow_server_holds_nothing_up(run):
    def answer(to: BaseHTTPRequestHandler, asked: dict) -> None:
        if "Pennyfold" in asked["messages"][1]["content"]:
            STOP.wait(20)                                   # says nothing
        elif "Strathcorrie" in asked["messages"][1]["content"]:
            to.send_response(200)
            to.end_headers()
            while not STOP.wait(0.05):                      # drips, and never ends
                to.wfile.write(b" ")
        else:
            send(to, 200, chat(right_answer(asked)))

    with server(answer) as (url, _):
        end, said, _ = run("--api", url, "--model", "m", "--wait", "3", "--at-once", "12")
    assert "10 of 10 verdicts are right." in said and said.count("no answer: none within 3 seconds") == 1
    assert "2 of 12 questions got no answer, so there is no row for the table." in str(end) and "any-ai.md" not in said


def test_a_server_that_turns_the_key_down_is_asked_no_further_and_the_key_stays_unsaid(run):
    with server(lambda to, _: send(to, 401, json.dumps({"error": {"message": f"Incorrect API key provided: {KEY}"}}))) as (url, came):
        end, said, _ = run("--api", url, "--model", "m", "--at-once", "2", "--key-from", "MY_KEY", MY_KEY=KEY)
        assert 1 <= len(came) <= 2
        came.clear()
        without = run("--api", url, "--model", "m", "--at-once", "1")
    assert end == "127.0.0.1 doesn't accept the key in MY_KEY. Stopped the queue. Calls already in progress may have finished." and KEY not in said
    assert "wants a key. Put it in an environment variable, and name that one with --key-from." in str(without[0]) and len(came) == 1
    with server(lambda to, _: send(to, 403, json.dumps({"error": f"{KEY} may not use this model\x1b[2J"}))) as (url, _):
        end, said, _ = run("--api", url, "--model", "m", "--key-from", "API_KEY", API_KEY=KEY)
    assert "answers 403, … may not use this model[2J" in str(end) and KEY not in said and "\x1b" not in said


def test_a_busy_server_is_asked_again_and_not_for_ever(run):
    tries: dict[str, int] = {}

    def answer(to: BaseHTTPRequestHandler, asked: dict) -> None:
        home = asked["messages"][1]["content"]
        tries[home] = tries.get(home, 0) + 1
        if "Pennyfold" in home:
            send(to, 429, "<html><h1>Too many for today</h1></html>")
        elif tries[home] == 1:
            send(to, 429, "", Retry_After="7")
        else:
            send(to, 200, chat(right_answer(asked)))

    with server(answer) as (url, _):
        end, said, waits = run("--api", url, "--model", "m", "en-buy", "sco-buy")
    assert "1 of 1 verdicts are right." in said and "no answer: 429, Too many for today" in said and "1 of 2 questions" in str(end)
    assert sorted(tries.values()) == [2, 4] and sorted(waits) == [5, 7, 15, 45]


@pytest.mark.parametrize("sent, says", [
    ("<!DOCTYPE html><title>Welcome</title>", "something else than an answer: Welcome"),
    ("[" * 100_000, "something else than an answer: [["),
    (json.dumps({"error": {"message": "no such model here"}}), "something else than an answer: no such model here"),
    (json.dumps({"choices": []}), "something else than an answer"),
    (json.dumps({"choices": [{"message": {"content": "Let me think"}, "finish_reason": "length"}]}), "cut off before the verdict"),
    (b"\xff\xfe" + b"x" * 5_000_000, "sent more than 4 MB"),
])
def test_a_babbling_server_gives_no_answer(run, sent, says):
    with server(lambda to, _: send(to, 200, sent)) as (url, _):
        end, said, _ = run("--api", url, "--model", "m", "en-buy")
    assert says in said and "0 of 0 verdicts" in said and "1 of 1 questions got no answer" in str(end)


def test_the_key_goes_to_the_one_address_only(run):
    with server(lambda to, _: send(to, 200, "{}")) as (other, came):
        with server(lambda to, _: send(to, 302, "", Location=f"{other}/chat/completions?token=1")) as (url, _):
            end, said, _ = run("--api", url, "--model", "m", "--key-from", "API_KEY", API_KEY=KEY)
    assert f"answers 302, go to {other}/chat/completions Stopped the queue" in str(end) and not came and KEY not in said


def test_a_key_that_can_not_be_sent_safely_is_not_sent(run):
    end, said, _ = run("--api", "http://far-away.example/v1", "--model", "m", "--key-from", "API_KEY", API_KEY=KEY)
    assert end == 2 and "use https" in said and KEY not in said
    end, said, _ = run("--api", "https://far-away.example/v1", "--model", "m", "--key-from", "API_KEY", API_KEY=f"{KEY}\nX-More: 1")
    assert end == 2 and "can't be a key" in said and KEY not in said
    end, said, _ = run("--api", "https://far-away.example/v1", "--model", "m", "--key-from", KEY)     # the key itself, typed by mistake
    assert end == 2 and "is the name of an environment variable" in said and KEY not in said
    end, said, _ = run("--api", f"https://me:{KEY}@far-away.example/v1", "--model", "m")
    assert end == 2 and KEY not in said


@pytest.mark.parametrize("typed, says", [(["http://localhost:1/v 1"], "--api is an address such as"), ([""], "--api is an address such as"), (["http://localhost:1/v1", "--key-from", ""], "there is none of the name you gave"), (["ftp://localhost/v1"], "--api is an address such as"), (["http://localhost:99999/v1"], "Port out of range"),
                                         (["http://localhost:1/v1", "--price", "-1", "2"], "--price is two amounts"), (["http://localhost:1/v1", "--price", "1", "nan"], "--price is two amounts")])
def test_an_address_or_a_price_that_is_none_is_said_at_once(run, typed, says):
    end, said, _ = run("--model", "m", "--api", *typed)
    assert end == 2 and says in said and "Traceback" not in said


def test_nobody_at_home_is_said_in_one_line(run):
    with server(lambda to, _: None) as (url, _):
        pass
    end, _, _ = run("--api", url, "--model", "m")
    assert str(end).startswith("127.0.0.1 can't be reached: ") and str(end).endswith("Stopped the queue. Calls already in progress may have finished.")


@pytest.mark.parametrize("breaks, said_of_it", [("before", "Remote end closed connection"), ("halfway", "IncompleteRead"), (408, "408, a gateway gave up")])
def test_what_may_have_been_answered_and_paid_for_is_not_asked_again(run, breaks, said_of_it):
    def answer(to: BaseHTTPRequestHandler, asked: dict) -> None:
        if isinstance(breaks, int):
            send(to, breaks, "a gateway gave up")
        elif breaks == "halfway":
            to.send_response(200)
            to.send_header("Content-Length", "70000")
            to.end_headers()
            to.wfile.write(chat(right_answer(asked)).encode())
        to.close_connection = True

    with server(answer) as (url, came):
        end, said, waits = run("--api", url, "--model", "m", "en-buy")
    assert len(came) == 1 and not waits and said_of_it in said and "1 of 1 questions got no answer" in str(end)
    assert isinstance(breaks, int) or "the connection broke after the question was sent, so this one may have cost something: " in said


@pytest.mark.parametrize("status", [500, 502, 503, 504, 529])
def test_a_fault_of_the_server_ends_it_and_says_that_it_may_have_been_paid(run, status):
    with server(lambda to, _: send(to, status, "a gateway gave up.")) as (url, came):
        end, said, waits = run("--api", url, "--model", "m", "--at-once", "1")
    assert end == f"127.0.0.1 answers {status}, a gateway gave up. You may have paid for that question, so it isn't asked again now. Stopped the queue. Calls already in progress may have finished." and len(came) == 1 and not waits


def test_a_broken_connection_after_sending_stops_the_queue(run):
    with server(lambda to, _: setattr(to, "close_connection", True)) as (url, came):
        end, said, waits = run("--api", url, "--model", "m", "--at-once", "1")
    assert len(came) == 1 and not waits and "may have cost money" in str(end)


def test_an_interrupt_leaves_queued_homes_alone(run, monkeypatch):
    calls = []

    def interrupted(*args):
        calls.append(True)
        raise KeyboardInterrupt

    monkeypatch.setattr(ask.Model, "ask", interrupted)
    with pytest.raises(KeyboardInterrupt):
        run("--api", "http://localhost:9000", "--model", "m", "--at-once", "1")
    assert len(calls) == 1


def test_a_connection_that_never_opened_is_tried_again(run, monkeypatch):
    connect, broke = ask.http.client.HTTPConnection.connect, []

    def breaks_once(its):
        if not broke:
            broke.append(True)
            raise ConnectionResetError(54, "Connection reset by peer")
        return connect(its)
    monkeypatch.setattr(ask.http.client.HTTPConnection, "connect", breaks_once)
    with server(lambda to, asked: send(to, 200, chat(right_answer(asked)))) as (url, came):
        end, said, waits = run("--api", url, "--model", "m", "en-buy")
    assert end == 0 and "1 of 1 verdicts are right." in said and waits == [5] and len(came) == 1
    monkeypatch.setattr(ask.http.client.HTTPConnection, "connect", lambda its: (_ for _ in ()).throw(ConnectionResetError(54, "Connection reset by peer")))
    end, said, waits = run("--api", url, "--model", "m", "en-buy")
    assert "no answer: the connection never opened: [Errno 54] Connection reset by peer" in said and waits[1:] == [5, 15, 45] and "1 of 1 questions" in str(end)


def test_a_key_goes_only_where_it_was_named_for(run, monkeypatch):
    with server(lambda to, asked: send(to, 200, chat(right_answer(asked)))) as (url, came):
        assert run("--api", url, "--model", "m", "en-buy", API_KEY=KEY)[0] == 0 and "Authorization" not in came[-1][1]
        assert run("--api", url, "--model", "m", "en-buy", "--key-from", "API_KEY", API_KEY=KEY)[0] == 0 and came[-1][1]["Authorization"] == f"Bearer {KEY}"
    monkeypatch.setattr("socket.getaddrinfo", lambda *_, **__: pytest.fail("nothing has to be looked up for that"))
    sent = lambda url, **more: ask.model("m", api=url, **more).of.args[1]
    for address in ("http://localhost:11434/v1", "http://192.168.1.20:11434/v1", "http://nas:11434/v1", "https://box.lan/v1", "https://far-away.example/v1", "https://nobody-knows-it.example/v1"):
        assert sent(address) == "" and sent(address, key_from="API_KEY") == KEY, address


def test_the_key_is_taken_out_of_every_answer(run, tmp_path):
    its = {"en-buy": f"**Opportunity, 84.** It fits. Bearer {KEY}", "sco-buy": f"You sent {KEY}"}
    homes = {h["id"]: h for h in HOMES}

    def answer(to: BaseHTTPRequestHandler, asked: dict) -> None:
        its_words = next(words for home, words in its.items() if homes[home]["wishes"] in asked["messages"][1]["content"])
        send(to, 200, chat(its_words) if its_words.startswith("**") else json.dumps({"error": "x" * 240 + its_words}))

    with server(answer) as (url, _):
        _, said, _ = run("--api", url, "--model", "m", *its, "--words", "--keep", str(tmp_path), "--key-from", "API_KEY", API_KEY=KEY)
    kept = "".join(f.read_text(encoding="utf-8") for f in tmp_path.glob("*.txt"))
    assert "It fits. Bearer …" in said and "It fits. Bearer …" in kept and "something else than an answer: xxx" in said
    assert not any(KEY[:n] in said + kept for n in (6, 12, len(KEY))), "not a part of it either, where a long text is cut"
    with server(lambda to, _: send(to, 200, chat("**Opportunity, 84.** Your key is k7x."))) as (url, _):
        said = run("--api", url, "--model", "m", "en-buy", "--words", "--key-from", "API_KEY", API_KEY="k7x")[1]
    assert "opportunity 84" in said and "Your key is …." in said and "k7x" not in said, "however short it is"
    with server(lambda to, _: to.wfile.write(f"You sent {KEY}\r\n\r\n".encode())) as (url, _):
        said = run("--api", url, "--model", "m", "en-buy", "--key-from", "API_KEY", API_KEY=KEY)[1]
    assert "the connection broke after the question was sent" in said and "You sent …" in said and KEY not in said, "nor where it doesn't speak the language of the web"


@pytest.mark.parametrize("answer, says", [
    ("**Opportunity, 84.** Fits.", ("opportunity", 84)), ("**Opportunity, 75.** x", ("opportunity", 75)), ("**Maybe, 74.** x", ("maybe", 74)), ("**Maybe, 40.** x", ("maybe", 40)), ("**No, 39.** x", ("no", 39)),
    ("**No, 0.** x", ("no", 0)), ("**Opportunity, 100**", ("opportunity", 100)), ("**Opportunity, 84/100.** Fits.", ("opportunity", 84)), ("**Maybe**, 55. Ask.", ("maybe", 55)), ("Maybe, 55. Ask.", ("maybe", 55)),
    ("## No, 12\n\nToo dear.", ("no", 12)), ("**Home 3**\n\n**No, 20.** x", ("no", 20)), ("**Kans, 88.** De prijs is goed.", ("opportunity", 88)), ("**Misschien, 45.** x", ("maybe", 45)), ("**Opportunité, 75.** x", ("opportunity", 75)), ("**Nein, 5.** x", ("no", 5)),
    ("**Quizás, 41.** x", ("maybe", 41)), ("**Forse, 60.** x", ("maybe", 60)), ("**Não, 20.** x", ("no", 20)),
    ("**Peut-être, 55.** Le prix est ouvert.", ("maybe", 55)), ("**Tal vez, 55.** x", ("maybe", 55)), ("**Ehkä, 55.** Hinta puuttuu.", None), ("**Prijs, 85.** Te duur.", None), ("**Misschien, 85.** x", None),
    ("**Price, 85,000**", None), ("**Price, 85.** The flat costs €85,000.", None), ("**Price, 85.** Too expensive.", None), ("**Price, 85.**", None), ("**Size, 85** m²", None), ("**Yes, 88.** It fits you.", None), ("**Opportunity, 12.** Too dear.", None), ("**Maybe, 80.** x", None), ("**No, 40.** x", None), ("**Kans, 12.** Te duur.", None),
    ("**Nee, 85.** x", None), ("**Opportunity, 840.** x", None), ("**Opportunity, 84,5.** x", None), ("**Opportunity, 84.5** x", None), ("No, 3 bedrooms are too few.", None), ("No, **3** bedrooms are too few.", None), ("**No, 3** bedrooms are too few.", None), ("**No**, **3**: too dear.", ("no", 3)), ("No. 12 Made-up Lane is dear.", None),
    ("No 3-room flat fits.", None), ("**Opportunity.** 84", None), ("Opportunity, maybe 80", None), ("**Opportunity, 75 to 100:** it fits", None), ("It is an opportunity, 84.", None), ("", None)])
def test_a_verdict_counts_in_its_whole_form_and_with_a_score_that_goes_with_it(answer, says):
    assert ask.verdict(answer) == says


def test_a_server_that_babbles_blanks_is_read_in_no_time():
    began = time.process_time()
    assert all(ask.verdict(its) is None for its in ("\n" * 1_000_000, "a" + " " * 1_000_000, "**No" + " *" * 500_000, "No," + " " * 1_000_000 + "x")) and ask.its_error(b"<" * 1_000_000)
    assert time.process_time() - began < 10


def test_the_thinking_of_a_model_is_not_its_answer():
    assert abroad.verdict("<think>\nNo, 20. Or\nMaybe, 50.\n</think>\n\n**Opportunity, 84.** Fits.") == ("opportunity", 84)
    assert abroad.verdict("No, 20 would be too harsh.\n</think>\n**Maybe, 55.** Ask.") == ("maybe", 55), "some servers leave the first tag out"
    assert abroad.verdict("[THINK]Maybe, 50.[/THINK]**No, 12.** Too dear.") == ("no", 12)
    assert abroad.verdict("<think>\nNo, 20.") is None, "cut off while it was thinking"
    parts = json.dumps({"choices": [{"message": {"content": [{"type": "thinking", "thinking": [{"type": "text", "text": "No, 3"}]}, {"type": "text", "text": "**Maybe, 60.** Ask."}]}}], "usage": None})
    assert abroad.verdict(ask.of_chat(parts.encode(), None).words) == ("maybe", 60)


def test_the_cost_is_what_the_service_says_or_what_its_prices_make_of_the_tokens():
    used = {"prompt_tokens": 3000, "completion_tokens": 100, "total_tokens": 5000}       # Google's thinking stands in the total alone
    assert ask.of_chat(chat("No, 1", usage=used).encode(), (1.0, 10.0)).dollars == pytest.approx(0.023)
    assert ask.of_chat(chat("No, 1", usage=used | {"cost": 0.5}).encode(), (1.0, 10.0)).dollars == 0.5
    assert ask.of_chat(chat("No, 1", usage=None).encode(), None).dollars is None
    for unsaid in (None, {}, {"prompt_tokens": 0, "completion_tokens": 0}, {"prompt_tokens": 3000}, {"total_tokens": 5000}):
        assert ask.of_chat(chat("No, 1", usage=unsaid).encode(), (1.0, 10.0)).dollars is None, "unknown, and not nothing"


def test_a_service_that_counts_no_tokens_leaves_the_cost_unknown(run):
    with server(lambda to, asked: send(to, 200, chat(right_answer(asked), usage=None))) as (url, _):
        end, said, _ = run("--api", url, "--model", "m", "--price", "1", "5")
    assert end == 0 and "| 12 of 12 | none | cost unknown, 0 seconds |" in said and "$" not in said

def test_a_refusal_preserves_the_summary_for_finished_answers(run):
    def two(to, asked):
        if "Pennyfold" in asked["messages"][1]["content"]:
            send(to, 200, chat(right_answer(asked)))
        else:
            send(to, 503, "busy")

    with server(two) as (url, came):
        end, said, _ = run("--api", url, "--model", "m", "--at-once", "1", "--price", "10", "20", "en-buy", "sco-buy")
    assert len(came) == 2 and "Stopped the queue" in str(end)
    assert "1 of 1 verdicts are right. $0.03 at list price." in said
