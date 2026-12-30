"""A site of one's own (house/setup.py), on this computer and on an account. Cloudflare's program is a stand-in here, and no account is ever asked: a local
site that runs is in tests/test_here.py, and what an account answers is what wrangler's documents and code say."""

import json
import shutil
import stat
import sqlite3
import subprocess

import httpx
import pytest

from house import doctor, here, price, settings, setup
from house.listing import Listing

PACKAGES = setup.packages
NOTHING = httpx.MockTransport(lambda request: httpx.Response(404))
SAID = "echo \"$@\" >> \"$PWD/../asked.txt\"\nenv | cut -d= -f1 >> \"$PWD/../names.txt\"\n"


@pytest.fixture
def copy(tmp_path, monkeypatch):
    """A copy of the code as somebody has it who has just installed the packages. Its site is made, and not started."""
    (tmp_path / "site" / "node_modules" / ".bin").mkdir(parents=True)
    (tmp_path / "config").mkdir()
    for file in (setup.EXAMPLE, setup.MINE_EXAMPLE):
        shutil.copy(setup.ROOT / file, tmp_path / file)
    program(tmp_path, NO_TABLES)
    monkeypatch.setattr(setup, "push_key", lambda: '{"kty":"EC"}')
    monkeypatch.setattr(setup, "packages", lambda root, say: None)
    monkeypatch.setattr(here, "start", lambda root, cloud=None: True)
    return tmp_path


NO_TABLES = """case "$*" in *execute*) echo '[{"results": []}]';; esac\n"""


def program(root, then):
    file = root / "site" / "node_modules" / ".bin" / "wrangler"
    file.write_text("#!/bin/sh\n" + SAID + then, encoding="utf-8")
    file.chmod(0o755)


def made(root, port=setup.PORT):
    said = []
    code = setup.cmd_setup(True, port, root=root, say=said.append)
    return code, "\n".join(said)


def test_a_local_site_lies_in_one_folder_and_the_password_is_shown(copy, monkeypatch):
    monkeypatch.setenv("CLOUDFLARE_API_TOKEN", "x")
    code, said = made(copy, 8790)
    at = copy / setup.LOCAL
    has = doctor.held(at / setup.HELD)
    assert code == 0 and has["SITE_PASSWORD"] in said and "http://localhost:8790" in said
    assert has["INGEST_TOKEN"] not in said and has["SESSION_SECRET"] not in said
    assert len(has["SITE_PASSWORD"]) >= 32 and len(set(has.values())) == 4
    s = json.loads((at / setup.CONFIG).read_text(encoding="utf-8"))
    assert set(has) == set(s["secrets"]["required"])
    assert s["vars"]["SITE_URL"] == "http://localhost:8790" and s["dev"]["port"] == 8790
    assert (at / s["main"]).resolve() == (copy / "site" / "worker" / "index.ts").resolve()
    assert (at / setup.RUN).read_text(encoding="utf-8") == f"export HOUSE_SITE='http://localhost:8790'\nexport HOUSE_TOKEN='{has['INGEST_TOKEN']}'\n"
    assert {stat.S_IMODE((at / name).stat().st_mode) for name in (setup.HELD, setup.RUN)} == {0o600}
    assert not (copy / setup.REAL).exists() and not (copy / setup.MINE).exists(), "no settings of the real site are touched"
    asked = (copy / "asked.txt").read_text(encoding="utf-8").splitlines()
    assert asked and all(line.endswith(" --local") for line in asked), "nothing goes to an account"
    assert "CLOUDFLARE_API_TOKEN" not in (copy / "names.txt").read_text(encoding="utf-8").split()


def test_a_local_site_that_is_there_keeps_its_database_and_its_password(copy):
    made(copy, 8790)
    at = copy / setup.LOCAL
    (at / ".wrangler").mkdir()
    (at / ".wrangler" / "homes").write_text("every home", encoding="utf-8")
    before = (at / setup.HELD).read_text(encoding="utf-8")
    code, said = made(copy, None)
    assert code == 0 and "was there already" in said and "http://localhost:8790" in said and "Made anew" not in said
    assert (at / setup.HELD).read_text(encoding="utf-8") == before and (at / ".wrangler" / "homes").exists()
    code, said = made(copy, 8791)
    assert "http://localhost:8791" in said and "localhost:8791" in (at / setup.RUN).read_text(encoding="utf-8")


@pytest.mark.parametrize("name", ["SESSION_SECRET", "INGEST_TOKEN", "SITE_PASSWORD"])
def test_one_secret_that_is_gone_is_made_anew_and_nothing_else(copy, name):
    made(copy)
    at = copy / setup.LOCAL
    before = doctor.held(at / setup.HELD)
    (at / setup.HELD).write_text("".join(f"{k}='{'' if k == name else v}'\n" for k, v in before.items()), encoding="utf-8")
    code, said = made(copy, None)
    after = doctor.held(at / setup.HELD)
    assert code == 0 and f"as it was missing: {name}." in said and {k for k in before if before[k] != after[k]} == {name} and after[name]
    assert after["INGEST_TOKEN"] in (at / setup.RUN).read_text(encoding="utf-8")
    assert {stat.S_IMODE((at / file).stat().st_mode) for file in (setup.HELD, setup.RUN)} == {0o600}


def test_cut_off_halfway_the_local_one_is_typed_again(copy):
    program(copy, "echo no space left >&2; exit 1\n")
    code, said = made(copy)
    assert code == 1 and "no space left" in said and not (copy / setup.LOCAL / setup.HELD).exists()
    program(copy, NO_TABLES)
    assert made(copy)[0] == 0


def test_without_the_packages_it_says_what_to_type(copy):
    (copy / "site" / "node_modules" / ".bin" / "wrangler").unlink()
    code, said = made(copy)
    assert code == 1 and "packages are not there yet" in said and "house setup --local" in said


@pytest.mark.parametrize("there, by", [(("node", "corepack", "npx"), "corepack pnpm"), (("node", "npx"), "npx --yes pnpm@")])
def test_it_gets_the_packages_itself(copy, monkeypatch, there, by):
    """By corepack, or by npx where Node came without it, as from Homebrew."""
    bin_ = copy / "bin"
    bin_.mkdir()
    for name in there:
        (bin_ / name).write_text(f"#!/bin/sh\n[ $1 = --version ] && echo v24.1.0 && exit\necho \"{name} $@, asks: $COREPACK_ENABLE_DOWNLOAD_PROMPT, in $PWD\" >> {copy}/got.txt\n", encoding="utf-8")
        (bin_ / name).chmod(0o755)
    shutil.copy(setup.ROOT / "site" / "package.json", copy / "site" / "package.json")
    monkeypatch.setenv("PATH", f"{bin_}:/usr/bin:/bin")
    said = []
    PACKAGES(copy, said.append)
    assert (copy / "got.txt").read_text(encoding="utf-8").startswith(by) and "install --frozen-lockfile, asks: 0" in (copy / "got.txt").read_text(encoding="utf-8")
    assert said == [], "there were some already"
    (bin_ / there[1]).write_text("#!/bin/sh\necho no network; exit 1\n", encoding="utf-8")
    with pytest.raises(setup.Stopped, match="did not come. Is this computer online.*\n.*no network"):
        PACKAGES(copy, said.append)
    (bin_ / "node").write_text("#!/bin/sh\necho v20.1.0\n", encoding="utf-8")
    with pytest.raises(setup.Stopped, match="Node is too old: 20.1.0: get Node 22 or 24"):
        PACKAGES(copy, said.append)


def test_the_examples_are_settings_that_can_be_read():
    s = setup.without_comments((setup.ROOT / setup.EXAMPLE).read_text(encoding="utf-8"))
    assert s["d1_databases"][0]["database_id"] == setup.NO_ID and s["vars"] == {"SITE_URL": setup.NO_ADDRESS}
    assert "routes" not in s and s["workers_dev"] is True
    mine = settings.read(setup.ROOT / setup.MINE_EXAMPLE)
    assert mine == settings.Settings("https://house.example", (), "you@example.com"), "no reader is on until somebody names it"


# ---------------------------------------------------------------- on an account

ADDRESS = "https://house.somebody.workers.dev"


# What wrangler 4.158 prints for `secret list` of a Worker that is not there, its colours too
NO_WORKER = """\x1b[31m✘ \x1b[41;31m[\x1b[41;97mERROR\x1b[41;31m]\x1b[0m \x1b[1mWorker "{}" not found.\x1b[0m

  If this is a new Worker, run `wrangler deploy` first to create it.
  Otherwise, check that the Worker name is correct and you're logged into the right account.
"""


# And for `d1 create`
CREATED = """✅ Successfully created DB '{0}'
Created your new D1 database.

To access your new D1 Database in your Worker, add the following snippet to your configuration file:
{{
  "d1_databases": [
    {{
      "binding": "house",
      "database_name": "{0}",
      "database_id": "{1}"
    }}
  ]
}}
"""


class Account(setup.Cloudflare):
    """An account, as far as the set-up asks it. `breaks`: the call that fails once, by its first words. `runs`: the settings of the Worker that is there."""

    def __init__(self, root, databases=(), worker=None, signed_in=True, breaks=None):
        super().__init__(root)
        self.databases, self.secrets, self.signed_in, self.breaks = {n: f"id-of-{n}" for n in databases}, worker, signed_in, breaks
        self.did, self.sent, self.runs, self.tables = [], [], None, []

    def _said(self, args, out="", code=0, err=""):
        return subprocess.CompletedProcess(args, code, out, err)

    def broken(self, what):
        if self.breaks and what.startswith(self.breaks):
            self.breaks = None
            return True
        return False

    def here(self, *args):
        raise AssertionError("not the local one")

    def there(self, *args):
        what = " ".join(args)
        self.did.append(what)
        if self.broken(what):
            return self._said(args, code=1, err="the line was cut")
        if args[0] == "whoami":
            return self._said(args, json.dumps({"loggedIn": self.signed_in, "accounts": [{"id": "a", "name": "Somebody's account"}]}), 0 if self.signed_in else 1)
        if args[:2] == ("secret", "list"):
            return self._said(args, code=1, err=NO_WORKER.format(args[3])) if self.secrets is None else self._said(args, json.dumps([{"name": n, "type": "secret_text"} for n in self.secrets]))
        if args[:2] == ("d1", "list"):
            return self._said(args, json.dumps([{"name": n, "uuid": i} for n, i in self.databases.items()]))
        if args[:2] == ("d1", "create"):
            self.databases[args[2]] = "00000000-1111-4111-8111-111111111111"
            return self._said(args, CREATED.format(args[2], self.databases[args[2]]))
        if args[:2] == ("d1", "execute"):
            return self._said(args, json.dumps([{"results": [{"name": n} for n in self.tables if args[-1] == setup.APPLIED], "success": True}]))
        if args[:2] == ("deployments", "status"):
            return self._said(args, json.dumps({"versions": [{"version_id": "v1", "percentage": 100}]}))
        if args[:2] == ("versions", "view"):
            s = self.runs or (self.sent[-1][0] if self.sent else {"d1_databases": [{"database_id": "somebody-elses"}], "vars": {"SITE_URL": "x"}})
            return self._said(args, json.dumps({"resources": {"bindings": [{"type": "d1", "name": "DB", "id": s["d1_databases"][0]["database_id"]}, {"type": "plain_text", "name": "SITE_URL", "text": s["vars"]["SITE_URL"]}]}}))
        return self._said(args)

    def deploy(self, secrets_file):
        self.did.append("deploy")
        if self.broken("deploy"):
            raise setup.Stopped("the site was not sent")
        held = json.loads(secrets_file.read_text(encoding="utf-8")) if secrets_file else None
        self.secrets = list(held or self.secrets)
        self.sent.append((setup.without_comments((self.root / setup.REAL).read_text(encoding="utf-8")), held))
        return ADDRESS

    def delete(self, *args):
        what = " ".join(args)
        self.did.append(what)
        if self.broken(what):
            raise setup.Stopped("that did not work")
        if args[0] == "delete":
            self.secrets = None
        else:
            del self.databases[args[2]]


def on(root, account, answer="", **how):
    said = []

    def ask(question):
        said.append(question)
        return answer
    code = setup.cmd_setup(root=root, say=said.append, ask=ask, cloud=account, **how)
    return code, "\n".join(said)


def test_on_an_account_it_makes_the_whole_site_and_keeps_no_secret(copy):
    there = Account(copy, databases=("another",))
    code, said = on(copy, there)
    assert code == 0, said
    assert [d.split(" --")[0] for d in there.did] == ["whoami", "secret list", "d1 list", "d1 create house", "d1 list", "secret list", "d1 migrations apply house", "deploy", "deploy"]
    s, held = there.sent[-1]
    assert s["d1_databases"][0]["database_id"] == "00000000-1111-4111-8111-111111111111" and s["vars"]["SITE_URL"] == ADDRESS, "sent once more, with its address"
    assert set(held) == set(s["secrets"]["required"])
    made_ = json.loads((copy / setup.MADE).read_text(encoding="utf-8"))
    assert (made_["name"], made_["database_id"], made_["address"], made_["timers"]) == ("house", "00000000-1111-4111-8111-111111111111", ADDRESS, s["triggers"]["crons"])
    assert set(made_["secrets"]) == set(held), "by name"
    assert settings.read(copy / setup.MINE) == settings.Settings(ADDRESS, (), "you@example.com")
    for shown in ("SITE_PASSWORD", "INGEST_TOKEN"):
        assert said.count(held[shown]) == 1
    assert said.index(held["SITE_PASSWORD"]) < said.index("Kept it?") < said.index(held["INGEST_TOKEN"]), "one after the other"
    assert held["SESSION_SECRET"] not in said and held["VAPID_KEY"] not in said
    left = "".join(p.read_text(encoding="utf-8") for p in copy.rglob("*") if p.is_file())
    assert not any(value in left for name, value in held.items() if name != "VAPID_KEY"), "and then nowhere on this computer"


def test_whatever_fails_just_after_the_database_is_made_a_second_run_knows_its_own(copy, monkeypatch):
    there = Account(copy)
    whole = there.there

    def cut_after_create(*args):
        if args[:2] == ("d1", "list") and "house" in there.databases:
            there.there = whole
            return there._said(args, code=1, err="the line was cut")
        return whole(*args)
    there.there = cut_after_create
    code, said = on(copy, there)
    assert code == 1 and "the line was cut" in said
    assert json.loads((copy / setup.MADE).read_text(encoding="utf-8"))["database_id"] == there.databases["house"]
    code, said = on(copy, there)
    assert code == 0, said
    assert there.did.count("d1 create house") == 1


def test_cut_off_between_the_record_and_the_settings(copy):
    there = Account(copy, breaks="d1 migrations")
    on(copy, there)
    (copy / setup.REAL).unlink()
    code, said = on(copy, there, name=None)
    assert code == 0 and there.sent[-1][0]["d1_databases"][0]["database_id"] == there.databases["house"], said


@pytest.mark.parametrize("breaks", ["d1 migrations", "deploy"])
def test_cut_off_on_an_account_it_goes_on_with_the_same_database_and_secrets(copy, breaks):
    there = Account(copy, breaks=breaks)
    code, said = on(copy, there)
    assert code == 1 and "stopped" in said
    kept = json.loads((copy / setup.KEPT).read_text(encoding="utf-8"))
    assert stat.S_IMODE((copy / setup.KEPT).stat().st_mode) == 0o600
    code, said = on(copy, there)
    assert code == 0 and kept["SITE_PASSWORD"] in said and there.sent[-1][1] == kept
    assert there.did.count("d1 create house") == 1 and not (copy / setup.KEPT).exists()


def test_nobody_signed_in(copy, monkeypatch):
    """It opens the sign-in by itself, once. Without a yes there, it says what to type, and has made nothing."""
    there, opened = Account(copy, signed_in=False), []
    monkeypatch.setattr(there, "login", lambda: opened.append(1))
    code, said = on(copy, there)
    assert code == 1 and opened == [1] and "Your browser opens now" in said and "wrangler login" in said and there.did == ["whoami --json"] * 2
    monkeypatch.setattr(there, "login", lambda: setattr(there, "signed_in", True))
    code, said = on(copy, there)
    assert code == 0 and (copy / setup.MADE).exists(), said
    program(copy, "exit 0\n")
    setup.Cloudflare(copy).login()
    assert (copy / "asked.txt").read_text(encoding="utf-8").strip() == "login"


@pytest.mark.parametrize("account, thing", [({"databases": ("house",)}, "a database called house already"), ({"worker": ["KEY"]}, "a Worker called house already")])
def test_what_has_the_name_already_and_was_not_made_here_is_never_taken_over(copy, account, thing):
    there = Account(copy, **account)
    code, said = on(copy, there)
    assert code == 1 and thing in said and "nothing in this folder says that it was made here. Choose another name" in said and "--name house-2" in said
    assert not there.sent and not any(d.startswith(("d1 create", "d1 migrations", "delete", "d1 delete")) for d in there.did)
    assert not (copy / setup.REAL).exists() and not (copy / setup.MADE).exists()


def test_a_second_hunt_stands_beside_the_first_by_another_name(copy):
    there = Account(copy, databases=("house",))
    code, said = on(copy, there, name="house-2")
    assert code == 0, said
    s = there.sent[-1][0]
    assert s["name"] == s["d1_databases"][0]["database_name"] == "house-2" and there.databases["house"] == "id-of-house"
    assert not any(d.split()[-1] == "house" or " house " in d for d in there.did), "nothing is asked of the first"
    code, said = on(copy, there, name="house-3")
    assert code == 1 and "called house-2. A second one needs a folder of its own" in said
    assert on(copy, Account(copy), name="House 3")[0] == 1


class Side(Account):
    """The account as one of several folders sees it: `its` holds the databases and the Workers of them all, by their names."""

    def __init__(self, root, its):
        super().__init__(root)
        self.its = its
        self.databases = its["databases"]

    def there(self, *args):
        if args[:2] == ("d1", "create"):
            self.did.append(" ".join(args))
            self.databases[args[2]] = f"0000000{len(self.databases)}-1111-4111-8111-111111111111"
            return self._said(args, CREATED.format(args[2], self.databases[args[2]]))
        worker = self.its["workers"].get(args[args.index("--name") + 1]) if "--name" in args else None
        self.secrets, self.runs = (worker["secrets"], worker["runs"]) if worker else (None, None)
        return super().there(*args)

    def deploy(self, secrets_file):
        name = setup.settings_at(self.root, setup.REAL)["name"]
        self.secrets = self.its["workers"].get(name, {}).get("secrets")
        super().deploy(secrets_file)
        self.its["workers"][name] = {"secrets": self.secrets, "runs": self.sent[-1][0], "sent": self.its["workers"].get(name, {}).get("sent", 0) + 1}
        return ADDRESS.replace("house", name)

    def delete(self, *args):
        self.did.append(" ".join(args))
        del (self.its["workers"] if args[0] == "delete" else self.databases)[args[2]]


def test_two_sites_on_one_account_leave_each_other_alone(copy, tmp_path_factory):
    """Whatever is typed in a folder reaches the site that this folder made, and never the other one."""
    second, its = tmp_path_factory.mktemp("two") / "hunt", {"databases": {}, "workers": {}}
    shutil.copytree(copy, second)
    sides = {"house": Side(copy, its), "house-2": Side(second, its)}
    for name, side in sides.items():
        assert on(side.root, side, name=name)[0] == 0
    assert set(its["databases"]) == set(its["workers"]) == set(sides) and len(set(its["databases"].values())) == 2
    for name, other in (("house", "house-2"), ("house-2", "house")):
        side, before = sides[name], json.dumps([its["databases"][other], its["workers"][other]])
        side.did.clear()
        assert on(side.root, side)[0] == 0, "sent again"
        said = []
        doctor.cmd_doctor(False, root=side.root, say=said.append, cloud=side, outside=False, transport=NOTHING)
        assert f"your account has what {setup.MADE} says: the Worker {name}, its database and its address" in "\n".join(said)
        assert json.dumps([its["databases"][other], its["workers"][other]]) == before
        assert not [d for d in side.did if other in d.split()], "it is not even asked about"
    assert on(copy, sides["house"], "house", down=True)[0] == 0
    assert set(its["databases"]) == set(its["workers"]) == {"house-2"} and on(second, sides["house-2"])[0] == 0


def test_no_script_of_the_site_has_a_name_written_in():
    """What is typed in site/ goes by that folder's own wrangler.jsonc, whatever its site is called. Others have one way to deploy, `house setup`."""
    s = setup.without_comments((setup.ROOT / setup.EXAMPLE).read_text(encoding="utf-8"))
    scripts = json.loads((setup.ROOT / "site" / "package.json").read_text(encoding="utf-8"))["scripts"]
    assert set(scripts) == {"test", "typecheck", "ship"}
    assert scripts["ship"] == "cd .. && uv run python -m house setup" or f"d1 migrations apply {s['d1_databases'][0]['binding']} --remote && wrangler deploy" in scripts["ship"]
    assert not any(word in (s["name"], s["d1_databases"][0]["database_name"]) for script in scripts.values() for word in script.replace("python -m house", "").split())


def test_typed_again_it_sends_the_code_and_leaves_the_secrets(copy):
    there = Account(copy)
    on(copy, there)
    code, said = on(copy, there)
    assert code == 0 and there.sent[-1][1] is None and "has the code of this folder now" in said and "password" not in said
    assert there.did.count("d1 create house") == 1 and not (copy / setup.KEPT).exists()
    there.secrets.remove("VAPID_KEY")
    sent = len(there.sent)
    code, said = on(copy, there)
    assert code == 1 and "no secret VAPID_KEY" in said and len(there.sent) == sent


def table_files(root, *names):
    (root / "site" / "migrations").mkdir(exist_ok=True)
    for name in names:
        (root / "site" / "migrations" / name).touch()


def test_an_older_folder_sends_nothing_over_a_newer_site(copy):
    there = Account(copy)
    table_files(copy, "0051_init.sql")
    on(copy, there)
    there.tables, sent = ["0051_init.sql", "0052_more.sql"], len(there.sent)
    there.did.clear()
    code, said = on(copy, there)
    assert code == 1 and "older than what runs: the database has 0052_more.sql" in said and "git pull" in said
    assert len(there.sent) == sent and not any(d.startswith("d1 migrations") or d == "deploy" for d in there.did)
    table_files(copy, "0052_more.sql", "0053_yet_more.sql")
    assert on(copy, there)[0] == 0 and len(there.sent) == sent + 1, "a newer folder goes through"
    there.breaks = "d1 execute"
    code, said = on(copy, there)
    assert code == 1 and "asking which tables" in said and len(there.sent) == sent + 1


def test_an_older_folder_leaves_a_newer_local_site_as_it_is(copy):
    table_files(copy, "0051_init.sql")
    program(copy, """case "$*" in *execute*) echo '[{"results": [{"name": "0051_init.sql"}, {"name": "0052_more.sql"}]}]';; esac\n""")
    assert made(copy)[0] == 0
    (copy / "asked.txt").unlink()
    code, said = made(copy, 8790)
    assert code == 1 and "0052_more.sql" in said and "migrations apply" not in (copy / "asked.txt").read_text(encoding="utf-8")
    assert "8787" in (copy / setup.LOCAL / setup.CONFIG).read_text(encoding="utf-8")


def test_a_local_database_that_is_gone_is_made_again(copy):
    made(copy)
    before = (copy / setup.LOCAL / setup.HELD).read_text(encoding="utf-8")
    (copy / "asked.txt").unlink()
    program(copy, """case "$*" in *execute*) echo '{"error": {"text": "no such table: d1_migrations: SQLITE_ERROR"}}'; exit 1;; esac\n""")      # wrangler's own words, with --json
    code, said = made(copy)
    assert code == 0, said
    assert "migrations apply" in (copy / "asked.txt").read_text(encoding="utf-8") and (copy / setup.LOCAL / setup.HELD).read_text(encoding="utf-8") == before
    program(copy, "echo no such table: homes; exit 1\n")
    assert made(copy)[0] == 1, "any other answer still stops it"


def test_settings_that_it_did_not_make_are_left_alone(copy):
    """As in a folder whose site was set up by hand: no record, so nothing of it is touched."""
    text = (copy / setup.EXAMPLE).read_text(encoding="utf-8").replace(setup.NO_ID, "id-of-house")
    (copy / setup.REAL).write_text(text, encoding="utf-8")
    there = Account(copy, databases=("house",), worker=["KEY"])
    code, said = on(copy, there)
    assert code == 1 and "left as it is" in said and there.did == ["whoami --json"]
    code, said = on(copy, there, "house", down=True)
    assert code == 1 and "nothing is deleted" in said and there.databases == {"house": "id-of-house"} and there.secrets == ["KEY"]
    assert (copy / setup.REAL).read_text(encoding="utf-8") == text


def test_only_a_worker_that_is_not_there_counts_as_none(copy):
    there = Account(copy)
    assert setup.secret_names(there, "house") is None
    for said in ("Authentication error [code: 10000]", "the line was cut", NO_WORKER.format("another")):
        there._said = lambda args, out="", code=0, err="", said=said: subprocess.CompletedProcess(args, 1, "", said)
        with pytest.raises(setup.Stopped, match="did not work"):
            setup.secret_names(there, "house")


# ---------------------------------------------------------------- the way back

@pytest.fixture
def standing(copy):
    """A site that was made here, beside another database."""
    there = Account(copy, databases=("another",))
    assert on(copy, there)[0] == 0
    there.did.clear()
    return copy, there


def gone(there):
    return [d for d in there.did if d.startswith(("delete", "d1 delete"))]


def test_taking_down_deletes_what_was_made_here_and_nothing_else(standing):
    copy, there = standing
    code, said = on(copy, there, "house", down=True)
    assert code == 0, said
    assert gone(there) == ["delete --name house", "d1 delete house"] and there.databases == {"another": "id-of-another"} and there.secrets is None
    assert said.index("00000000-1111-4111-8111-111111111111") < said.index("Type the name") and "d1 export house" in said
    assert not (copy / setup.MADE).exists() and not (copy / setup.REAL).exists() and (copy / setup.MINE).exists()
    assert on(copy, there)[0] == 0, "and it can be made anew"


@pytest.mark.parametrize("answer", ["", "yes", "House", "house-2"])
def test_without_its_name_typed_nothing_is_deleted(standing, answer):
    copy, there = standing
    code, said = on(copy, there, answer, down=True)
    assert code == 1 and "nothing is deleted" in said and gone(there) == [] and (copy / setup.MADE).exists()


def test_with_another_account_signed_in_the_record_is_kept(standing):
    copy, there = standing
    another = Account(copy, databases=("something",))
    files = {f: (copy / f).read_bytes() for f in (setup.MADE, setup.REAL)}
    code, said = on(copy, another, "house", down=True)
    assert code == 1 and "neither the Worker house nor its database is on the account that is signed in (Somebody's account)" in said and "Gone" not in said
    assert "Type the name" not in said and gone(another) == [] and {f: (copy / f).read_bytes() for f in files} == files
    code, said = on(copy, another)
    assert code == 1 and "is not on the account that is signed in (Somebody's account)" in said and not another.sent


@pytest.mark.parametrize("text", ["{", "[]", "{}", '{"name": "house", "database_id": null, "address": null, "timers": [], "secrets": []}'])
def test_a_broken_record_is_one_plain_sentence_and_changes_nothing(standing, text):
    copy, there = standing
    (copy / setup.MADE).write_text(text, encoding="utf-8")
    for how in ({"down": True}, {}):
        code, said = on(copy, there, "house", **how)
        assert code == 1 and "is not as `house setup` wrote it" in said
    assert gone(there) == [] and len(there.sent) == 2
    said = []
    assert doctor.cmd_doctor(False, root=copy, say=said.append, cloud=there, outside=False) == 1 and "is not as `house setup` wrote it" in said[0]


def test_without_the_record_nothing_is_deleted(standing):
    copy, there = standing
    (copy / setup.MADE).unlink()
    code, said = on(copy, there, "house", down=True)
    assert code == 1 and "nothing is deleted" in said and there.did == []


def test_a_thing_of_that_name_that_is_another_is_neither_deleted_nor_written_to(standing):
    copy, there = standing
    there.databases["house"] = "made-by-hand-since"
    for how in ({"down": True}, {}):
        code, said = on(copy, there, "house", **how)
        assert code == 1 and "is not the one that was made here" in said and "made-by-hand-since" in said
    there.databases["house"] = "00000000-1111-4111-8111-111111111111"
    there.runs = {"d1_databases": [{"database_id": "somebody-elses"}], "vars": {"SITE_URL": ADDRESS}}
    for how in ({"down": True}, {}):
        code, said = on(copy, there, "house", **how)
        assert code == 1 and "the Worker house on your account is not the one that was made here" in said
    assert gone(there) == [] and not any("migrations" in d for d in there.did) and len(there.sent) == 2


@pytest.mark.parametrize("file, old, new", [(setup.REAL, "00000000-1111-4111-8111-111111111111", "id-of-another"), (setup.REAL, '"database_name": "house"', '"database_name": "another"'),
                                            (setup.MADE, "00000000-1111-4111-8111-111111111111", "id-of-another"), (setup.MADE, '"name": "house"', '"name": "another"')])
def test_a_record_and_settings_that_do_not_agree_delete_nothing(standing, file, old, new):
    copy, there = standing
    (copy / file).write_text((copy / file).read_text(encoding="utf-8").replace(old, new), encoding="utf-8")
    for answer in ("house", "another"):
        code, said = on(copy, there, answer, down=True)
        assert code == 1 and "does not name the Worker and the database" in said and gone(there) == []


def test_a_worker_that_would_not_go_keeps_its_database(standing):
    copy, there = standing
    there.breaks = "delete"
    code, _ = on(copy, there, "house", down=True)
    assert code == 1 and gone(there) == ["delete --name house"] and "house" in there.databases and (copy / setup.MADE).exists()
    assert on(copy, there, "house", down=True)[0] == 0


def test_secrets_are_shown_only_at_a_terminal(copy):
    there, said = Account(copy), []
    for down in (False, True):
        assert setup.cmd_setup(root=copy, say=said.append, cloud=there, down=down) == 1
        assert "at a terminal" in said[-1] and there.did == []


def test_the_address_is_read_from_what_wrangler_writes_of_a_deploy(copy):
    entry = json.dumps({"type": "deploy", "targets": [ADDRESS, "schedule: 17 * * * *"]})
    program(copy, f"echo '{entry}' > \"$WRANGLER_OUTPUT_FILE_PATH\"\n")
    assert setup.Cloudflare(copy).deploy(copy / "s.json") == ADDRESS
    assert (copy / "asked.txt").read_text(encoding="utf-8").strip() == f"deploy --secrets-file {copy / 's.json'}"
    program(copy, "exit 1\n")
    with pytest.raises(setup.Stopped, match="not sent"):
        setup.Cloudflare(copy).deploy(None)


def test_the_address_goes_into_my_settings_and_nothing_else_changes(copy):
    (copy / setup.MINE).write_text('# mine\nsite = "https://old.example"   # here\non = ["site-a"]\n', encoding="utf-8")
    setup.write_mine(copy, ADDRESS)
    assert (copy / setup.MINE).read_text(encoding="utf-8") == f'# mine\nsite = "{ADDRESS}"\non = ["site-a"]\n'


def test_the_fields_of_the_task_name_the_site_and_the_repository(copy):
    said = []
    assert setup.cmd_setup(fields=True, root=copy, say=said.append) == 1 and "does not say where your site is" in said[0]
    setup.write_mine(copy, ADDRESS)
    subprocess.run(["git", "init", "-q", str(copy)], check=True)
    subprocess.run(["git", "remote", "add", "origin", "https://github.com/you/my-hunt.git"], cwd=copy, check=True)
    assert setup.cmd_setup(fields=True, root=copy, say=said.append) == 0
    assert "Allowed websites  house.somebody.workers.dev\n" in said[1] and "you/my-hunt" in said[1] and setup.MODEL in said[1]


def test_local_and_cloud_updates_read_ads_after_migrating(copy):
    table_files(copy, "0051_init.sql")
    assert made(copy)[0] == 0
    program(copy, """case "$*" in *d1_migrations*) echo '[{"results": [{"name": "0051_init.sql"}]}]';; *execute*) echo '[{"results": []}]';; esac""")
    assert made(copy)[0] == 0
    asked = (copy / "asked.txt").read_text()
    assert asked.rindex("migrations apply") < asked.index("on_top") < asked.index("extra_must")
    assert asked.strip().endswith("--local")

    there = Account(copy)
    assert on(copy, there)[0] == 0
    there.did.clear()
    there.tables = ["0051_init.sql"]
    assert on(copy, there)[0] == 0
    steps = " ".join(there.did)
    assert steps.index("migrations apply") < steps.index("on_top") < steps.index("extra_must") < steps.index("deploy", steps.index("parking_said"))
    assert any("parking_said" in call and "--remote" in call for call in there.did)


def test_setup_reads_old_ads_once_and_leaves_new_or_changed_ads_alone():
    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    db.executescript("""
        CREATE TABLE listings(data TEXT, last_seen INTEGER, price INTEGER, property_id TEXT, gone INTEGER, key TEXT UNIQUE);
        CREATE TABLE properties(id TEXT PRIMARY KEY, price INTEGER DEFAULT 310000, living_m2 INTEGER);
        CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        INSERT INTO properties(id) VALUES ('one'), ('two'), ('three'), ('four');
        CREATE TABLE data_version(data INTEGER);
        INSERT INTO data_version VALUES (1);
    """)
    db.executescript((setup.ROOT / "site/migrations/0054_price_we_pay.sql").read_text())
    db.executescript((setup.ROOT / "site/migrations/0055_ad_vat.sql").read_text())
    old = {"description": "Staanplaats in de kelderverdieping voor € 19.000."}
    current = {**old, "parking_said": None, "on_top": None, "price_reading": price.READING}
    ads = [old] * 101 + [{"description": "Bicycle garage.", "garage_said": "yes"}, current, {}]
    db.executemany("INSERT INTO listings VALUES (?, 1, 310000, 'one', 0, NULL)", [(json.dumps(ad),) for ad in ads])
    db.executemany("INSERT INTO listings VALUES (?, 1, 310000, ?, ?, NULL)", [
        (json.dumps({"description": words, "parking_said": None}), home, gone)
        for words, home, gone in [
            ("Garage must be bought for €19,000.", "one", 1),
            ("Verplicht: garage (€ 26.000) en kelder (€ 5.000).", "two", 0),
            ("Garage in the price (€290,000 for the flat, €20,000 for the garage).", "three", 0),
        ]
    ])
    words = "De garage moet niet verplicht mee aangekocht worden: € 24.000."
    stale = {"description": words, "parking_said": None, "on_top": [{"what": "place", "kind": "closed", "price": 24000, "must": True}]}
    db.execute("INSERT INTO listings VALUES (?, 1, 310000, 'four', 0, NULL)", (json.dumps(stale),))

    def execute(*args):
        assert args[:4] == ("d1", "execute", "example", "--remote")
        sql = args[-1]
        if "--json" in args:
            rows = [dict(r) for r in db.execute(sql)]
            if "FROM listings" in sql:
                db.execute("UPDATE listings SET data = '{}', last_seen = 2 WHERE rowid = 1 AND last_seen = 1")
            return subprocess.CompletedProcess(args, 0, json.dumps([{"results": rows}]))
        assert "Staanplaats" not in sql
        db.executescript(sql)
        return subprocess.CompletedProcess(args, 0, "")

    setup.read_ads(execute, "example", "--remote")
    saved = [json.loads(row[0]) for row in db.execute("SELECT data FROM listings ORDER BY rowid")]
    assert db.execute("SELECT COUNT(*) FROM ad_on_top").fetchone()[0] == 0
    assert saved[0] == {}
    place = {"kind": "closed", "how": "extra", "price": 19000}
    sold = [{"what": "place", "kind": "closed", "price": 19000, "must": None}]
    assert saved[1:101] == [{**old, "parking_said": place, "on_top": sold, "price_reading": price.READING}] * 100
    assert saved[101:104] == [{**ads[101], "parking_said": None, "on_top": None, "price_reading": price.READING}, current, {}]
    assert saved[104]["on_top"][0]["must"] is True
    assert saved[106]["parking_said"]["how"] == "included" and saved[106]["on_top"][0]["held"] is True
    fresh = Listing(source="site-a", source_id="1", url="https://x", detail="full", price=310_000, description=words).to_dict()
    assert saved[107] == {key: fresh[key] for key in ("description", "parking_said", "on_top", "price_reading")}
    assert [tuple(r) for r in db.execute("SELECT extra, extra_must FROM properties ORDER BY rowid")] == [(19000, 0), (31000, 31000), (0, 0), (24000, 0)]
    before = db.total_changes
    setup.read_ads(execute, "example", "--remote")
    assert db.total_changes == before
    assert db.execute("SELECT data FROM data_version").fetchone()[0] > 1
    # The ads were saved but setup stopped before updating prices.
    db.execute("UPDATE properties SET extra = 0 WHERE id = 'two'")
    version = db.execute("SELECT data FROM data_version").fetchone()[0]
    setup.read_ads(execute, "example", "--remote")
    assert db.execute("SELECT extra FROM properties WHERE id = 'two'").fetchone()[0] == 31000
    assert db.execute("SELECT data FROM data_version").fetchone()[0] == version + 1
