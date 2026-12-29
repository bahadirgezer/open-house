"""What stands in the way of a site of one's own (house/doctor.py). The site and Cloudflare's program are stand-ins here, and no model and no service is asked:
each fault was also made on a real local site, by hand."""

import json
import re
import subprocess
import time

import httpx
import pytest

from house import doctor, setup, site
from tests.test_setup import ADDRESS, Account, copy, made, on  # noqa: F401

NOW = time.time()
WELL = {"name": "My hunt", "share": 100, "places": 1, "search": 1, "wishes": 1}
RUN = {"id": "r_1", "status": "done", "started": (NOW - 600) * 1000, "finished": NOW * 1000, "lease_until": 0, "summary": "judged 2", "sha": None}


class Worker:
    """What the site answers, as far as the doctor asks."""

    def __init__(self, token, **wrong):
        self.token, self.wrong = token, wrong

    def __call__(self, request):
        path = request.url.path
        if request.url.host == "api.github.com":
            return httpx.Response(self.wrong.get("github", 404))
        if self.wrong.get("down"):
            raise httpx.ConnectError("refused")
        if self.wrong.get("shut"):
            return httpx.Response(503, text="not configured")
        if self.wrong.get("other"):
            return httpx.Response(200, text="Hello")
        if path == "/":
            return httpx.Response(303, headers={"location": "/login/?next=%2F"})
        if path == "/login/":
            return httpx.Response(self.wrong.get("door", 200), text='<input type="password" name="password">')
        if request.headers.get("authorization") != f"Bearer {self.token}" and not self.wrong.get("open"):
            return httpx.Response(401, json={"error": "unauthorized"})
        if self.wrong.get("broken"):
            return httpx.Response(500, text="something went wrong")
        return httpx.Response(200, json={"contract": self.wrong.get("contract", site.CONTRACT)})


class Rows(Account):
    """An account, or this computer, whose database answers with these rows."""

    def __init__(self, root, hunts=(WELL,), runs=(RUN,), tables=(), error=None, **more):
        super().__init__(root, **more)
        self.rows, self.error = {"d1_migrations": [{"name": n} for n in tables], "FROM hunts": list(hunts), "FROM runs": list(runs)}, error

    def there(self, *args):
        return self.here(*args) if args[:2] == ("d1", "execute") else super().there(*args)

    def here(self, *args):
        if self.error:
            return self._said(args, code=1, out=self.error)
        sql = args[args.index("--command") + 1]
        return self._said(args, json.dumps([{"results": next(v for k, v in self.rows.items() if k in sql)}]))


def asked(root, here=True, cloud=None, token=None, **wrong):
    said = []
    if here:
        token = token or doctor.held(root / setup.LOCAL / setup.HELD)["INGEST_TOKEN"]
    code = doctor.cmd_doctor(here, root=root, say=said.append, transport=httpx.MockTransport(Worker(token, **wrong)), cloud=cloud or Rows(root), outside=False)
    return code, [line for line in "\n".join(said).splitlines() if line.startswith("NO")], "\n".join(said)


def one(answer, says):
    code, wrong, said = answer
    assert code == 1 and len(wrong) == 1 and says in wrong[0] and said.count("-> ") == 1 and said.endswith("1 thing to mend."), said


def test_all_well(copy):  # noqa: F811
    made(copy)
    code, wrong, said = asked(copy)
    assert (code, wrong) == (0, []) and said.endswith("All well.")
    assert "a share of 100, a search, wishes and 1 place" in said and re.search(r"1\d min ago, and ended well: judged 2", said)   # 10, and more on a busy computer


@pytest.mark.parametrize("fault, says", [
    ({"down": True}, "does not answer"), ({"shut": True}, "is shut"), ({"other": True}, "another program"), ({"door": 500}, "sign-in page does not come"),
    ({"open": True}, "without a token"), ({"token": "another"}, "refuses the token"), ({"broken": True}, "cannot say how things stand"), ({"contract": 1}, "contract 1")])
def test_each_fault_of_the_site_is_named_once_with_what_to_do(copy, fault, says):  # noqa: F811
    made(copy)
    one(asked(copy, **fault), says)


def test_a_secret_that_is_missing_or_empty_is_named_and_none_is_shown(copy):  # noqa: F811
    made(copy)
    file = copy / setup.LOCAL / setup.HELD
    has = doctor.held(file)
    file.write_text("".join(f"{k}='{'' if k == 'VAPID_KEY' else v}'\n" for k, v in has.items() if k != "SESSION_SECRET"), encoding="utf-8")
    answer = asked(copy)
    one(answer, "SESSION_SECRET, VAPID_KEY")
    assert not any(v in answer[2] for v in has.values()) and "delete" not in answer[2], "the smallest mend loses nothing"


@pytest.mark.parametrize("fault, says", [
    ({"hunts": [{**WELL, "share": 0}]}, "share of a run is 0"), ({"hunts": [{**WELL, "search": 0}]}, "no search"), ({"hunts": [{**WELL, "wishes": 0}]}, "no wishes"),
    ({"hunts": [{**WELL, "places": 0}]}, "no place"), ({"hunts": []}, "no hunt"), ({"runs": []}, "no run has ever"),
    ({"runs": [{**RUN, "status": "failed", "summary": "the line was cut"}]}, "failed: the line was cut"), ({"runs": [{**RUN, "status": "running"}]}, "never ended"),
    ({"runs": [{**RUN, "sha": "0" * 40}]}, "a commit that this folder does not have"),
    ({"error": '{"error": {"text": "no such table: d1_migrations"}}'}, "no tables")])
def test_each_fault_of_the_database_and_the_last_run_is_named(copy, fault, says):  # noqa: F811
    made(copy)
    one(asked(copy, cloud=Rows(copy, **fault)), says)


def test_a_run_under_way_is_no_fault(copy):  # noqa: F811
    made(copy)
    code, _, said = asked(copy, cloud=Rows(copy, runs=[{**RUN, "status": "running", "lease_until": (NOW + 600) * 1000}]))
    assert code == 0 and "still going" in said


def test_a_database_that_was_not_asked_is_never_a_reason_to_make_it_anew(copy):  # noqa: F811
    made(copy)
    answer = asked(copy, cloud=Rows(copy, error="this wrangler needs a newer Node"))
    one(answer, "could not be asked: this wrangler needs a newer Node")
    assert "delete" not in answer[2]


def test_tables_that_are_still_to_be_made_are_named(copy):  # noqa: F811
    made(copy)
    (copy / "site" / "migrations").mkdir()
    (copy / "site" / "migrations" / "0052_more.sql").touch()
    one(asked(copy), "0052_more.sql is still to be done")
    assert asked(copy, cloud=Rows(copy, tables=["0052_more.sql"]))[0] == 0
    one(asked(copy, cloud=Rows(copy, tables=["0052_more.sql", "0053_newer.sql"])), "older than what runs: the database has 0053_newer.sql")


def test_with_no_site_it_says_how_to_make_one(copy):  # noqa: F811
    one(asked(copy, token="x"), "no local site")
    code, wrong, said = asked(copy, here=False)
    assert code == 1 and said.startswith("No hunt on an account yet.") and "no site yet" in said and "house setup" in said


# ---------------------------------------------------------------- an account

@pytest.fixture
def pushed(copy, tmp_path_factory):  # noqa: F811
    """A site on an account, its settings pushed to a repository that stands in for GitHub."""
    hub = tmp_path_factory.mktemp("hub") / "hub.git"
    on(copy, Account(copy))
    mine = copy / setup.MINE
    mine.write_text(mine.read_text(encoding="utf-8").replace("you@example.com", "me@example.com").replace("on = []", f'on = ["{next(iter(doctor.sources.NAMES))}"]'), encoding="utf-8")
    for args in (["init", "-q", "-b", "main"], ["config", "user.name", "t"], ["config", "user.email", "t@example.com"], ["remote", "add", "origin", "https://github.com/you/my-hunt.git"],
                 ["config", f"url.{hub}.insteadOf", "https://github.com/you/my-hunt.git"], ["init", "-q", "--bare", "-b", "main", str(hub)]):
        subprocess.run(["git", *args], cwd=copy, check=True)
    push(copy)
    return copy


def push(root):
    for args in (["add", "config", str(setup.REAL), str(setup.MADE)], ["commit", "-q", "-m", "x"], ["push", "-q", "origin", "main"]):
        subprocess.run(["git", *args], cwd=root, check=True)


@pytest.fixture(autouse=True)
def a_reader(monkeypatch):
    """The registry's first name has a reader here, also in a copy without any."""
    monkeypatch.setattr(doctor.sources, "SOURCES", {next(iter(doctor.sources.NAMES), "site-a"): None})
    monkeypatch.setattr(doctor.sources, "NAMES", doctor.sources.NAMES or ("site-a",))


def theirs(root, runs_with=None, **more):
    """An account that has what the record says. `runs_with`: words of the record that the Worker which runs has otherwise."""
    there = Rows(root, **{"worker": ["SITE_PASSWORD", "SESSION_SECRET", "INGEST_TOKEN", "VAPID_KEY"], **more})
    there.databases.setdefault("house", "00000000-1111-4111-8111-111111111111")
    text = json.dumps(setup.without_comments((root / setup.REAL).read_text(encoding="utf-8")))
    for old, new in (runs_with or {}).items():
        text = text.replace(old, new)
    there.runs = json.loads(text)
    return there


def test_all_well_on_an_account(pushed):
    code, wrong, said = asked(pushed, False, theirs(pushed))
    assert (code, wrong) == (0, []), said
    assert said.startswith(f"The hunt house, at {ADDRESS}.")
    assert "you/my-hunt on GitHub is not public" in said and "as pushed: 1 reader is on" in said


def test_a_public_repository_is_named(pushed):
    one(asked(pushed, False, theirs(pushed), github=200), "you/my-hunt on GitHub is public")


def test_a_secret_that_the_account_does_not_have_is_named(pushed):
    one(asked(pushed, False, theirs(pushed, worker=["SITE_PASSWORD", "SESSION_SECRET", "INGEST_TOKEN"])), "no secret VAPID_KEY")


def test_an_account_that_is_not_as_the_record_says(pushed):
    one(asked(pushed, False, theirs(pushed, runs_with={"00000000-1111-4111-8111-111111111111": "another"})), "has another database than site/made.json says")
    one(asked(pushed, False, theirs(pushed, runs_with={ADDRESS: "https://elsewhere.example"})), "takes its address for https://elsewhere.example")
    there = theirs(pushed)
    there.databases = {"house": "made-anew"}
    one(asked(pushed, False, there), "says 00000000-1111-4111-8111-111111111111, and it is made-anew")
    there.databases = {}
    one(asked(pushed, False, there), "no database called house")
    one(asked(pushed, False, theirs(pushed, breaks="versions view")), "asking what that version has")
    (pushed / setup.MADE).unlink()
    one(asked(pushed, False, theirs(pushed)), "nothing says that `house setup` made this site")


def test_nobody_signed_in_and_no_worker(pushed):
    code, wrong, _ = asked(pushed, False, theirs(pushed, signed_in=False))
    assert code == 1 and "nobody is signed in" in wrong[0]
    code, wrong, said = asked(pushed, False, theirs(pushed, worker=None))
    assert code == 1 and "no Worker called house" in said


def test_settings_only_on_this_computer_are_named(pushed):
    mine = pushed / setup.MINE
    text = mine.read_text(encoding="utf-8")
    mine.write_text(text + "# more\n", encoding="utf-8")
    one(asked(pushed, False, theirs(pushed)), "differs from the one that was pushed")
    mine.write_text(text.replace(ADDRESS, "https://elsewhere.example"), encoding="utf-8")
    push(pushed)
    one(asked(pushed, False, theirs(pushed)), "says that the site is at https://elsewhere.example")
    subprocess.run(["git", "rm", "-q", "--cached", str(setup.MINE)], cwd=pushed, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "x"], cwd=pushed, check=True)
    subprocess.run(["git", "push", "-q", "origin", "main"], cwd=pushed, check=True)
    one(asked(pushed, False, theirs(pushed)), "never pushed")


@pytest.mark.parametrize("old, new, says", [
    ("me@example.com", "you@example.com", "still the example's"), ("on = [", 'on = ["nosuch", ', "no reader is called nosuch"), ("contact = ", "# contact = ", "needs a contact")])
def test_readers_and_contact_as_pushed(pushed, old, new, says):
    mine = pushed / setup.MINE
    mine.write_text(mine.read_text(encoding="utf-8").replace(old, new), encoding="utf-8")
    push(pushed)
    one(asked(pushed, False, theirs(pushed)), says)


def test_when_no_run_came_it_names_the_three_reasons_in_order(pushed):
    code, wrong, said = asked(pushed, False, theirs(pushed, runs=[]))
    assert code == 1 and said.index("not Full") < said.index("network secret is missing") < said.index("another repository than you/my-hunt")
    assert "one should come every day" in asked(pushed, False, theirs(pushed, runs=[{**RUN, "started": (NOW - 3 * 86400) * 1000}]))[1][0]


def test_every_agent_names_its_model():
    assert {a for who in doctor.named_models(setup.ROOT).values() for a in who} >= {"screener", "assessor", "final-call"}


def test_it_says_what_the_models_answers_cost_before_it_asks_them(tmp_path, monkeypatch):
    said = []
    for name in ("programs", "services"):
        monkeypatch.setattr(doctor, name, lambda: iter(()))
    monkeypatch.setattr(doctor, "models", lambda root: said.append("asked") or iter(()))
    monkeypatch.setattr(doctor.shutil, "which", lambda name: name)
    doctor.cmd_doctor(True, root=tmp_path, say=said.append, cloud=object())
    at = said.index("asked")
    assert "asked for one word" in said[at - 1] and "$0.10 at list price" in said[at - 1] and "--no-models" in said[at - 1], said
    said.clear()
    doctor.cmd_doctor(True, False, root=tmp_path, say=said.append, cloud=object())
    assert said and not any("asked" in line for line in said)
