"""`house setup`: the site, from nothing to its first sign-in.

    python -m house setup --local [--example] [--port N]
    python -m house setup --local --take-down [--yes]
    python -m house setup [--name NAME]
    python -m house setup --task
    python -m house setup --take-down

Either way it first gets the site's packages, as site/pnpm-lock.yaml names them.

`--local` makes it on this computer alone, in Cloudflare's own runtime, with no account: a database with all its tables, the Worker's settings from
site/wrangler.example.jsonc, a password for you, a token for the run and two keys of the site's own. Then it starts it (house/here.py). `--example` puts a made-up
search and two made-up homes in, to see it work. Everything it makes lies in out/local/, which git ignores. It touches neither site/wrangler.jsonc nor
config/my.toml. Typed again it stops the site, applies new migrations, reads older ads for parking and extra costs, replaces missing secrets and starts it again.
With `--take-down` it deletes the site and all that its runs kept, and nothing else.

Without it the site is made on your own Cloudflare account. When nobody is signed in there, it opens wrangler's sign-in in your browser. Then it makes the
database, site/wrangler.jsonc, the tables, the four secrets and the Worker, and writes its address in config/my.toml. Cut off, it is typed again and goes on where
it was; typed again later, it sends the code as it is now, unless the database has tables from a newer version than this folder. `--name` is what the Worker and the
database are called, `house` unless you say otherwise. If the account has either by that name already, and the record below does not say that it was made here, it
stops: it never takes over what it did not make. The secrets lie in out/setup/ until you have said that you kept them, and then nowhere on this computer.

Two files say what you have on Cloudflare, and both are committed. site/wrangler.jsonc is what the site is made from at every deploy. site/made.json is the
record of what this command made: the name, the database by its id, the address, the timers, and the secrets by name and never by value. `house doctor` holds the
account to it.

`--task` prints every field of the scheduled task in the cloud, which only you can make. `--take-down` deletes what the record says was made here, and nothing
else: it stops when the record is missing, when neither thing is on the account that is signed in, when something of that name is another thing than the one recorded, and until you have typed the name.

The password is made here and never asked for: the site takes any password that is not empty, and only this makes sure that it is a long one.

Every call to Cloudflare goes through `Cloudflare`, in which a test puts another. What it does for an account was written from the documents of wrangler,
and from its own code, version 4.158.
"""

from __future__ import annotations

import json
import os
import re
import secrets
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Callable

from house import judge, parking, price, settings

ROOT = judge.ROOT
SITE = Path("site")
EXAMPLE, REAL = SITE / "wrangler.example.jsonc", SITE / "wrangler.jsonc"
MADE = SITE / "made.json"
MINE_EXAMPLE, MINE = Path("config") / "my.example.toml", Path("config") / "my.toml"
LOCAL, KEPT = Path("out") / "local", Path("out") / "setup" / "secrets.json"
CONFIG, HELD, RUN = "wrangler.jsonc", ".dev.vars", "run.env"      # the first two are the names that wrangler looks for: its settings, and beside them the secrets of a local site
NO_ID, NO_ADDRESS = "YOUR-DATABASE-ID", "YOUR-SITE-ADDRESS"      # as the example has them
PORT = 8787
APPLIED = "SELECT name FROM d1_migrations"        # the table files that a database was given, as wrangler notes them in it
MAKE_KEY = ("crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign']).then(k=>crypto.subtle.exportKey('jwk',k.privateKey))"
            ".then(({kty,crv,d,x,y})=>console.log(JSON.stringify({kty,crv,d,x,y})))")
START = "uv run python -m house site"             # house/here.py
KEPT_HERE = ("local", "run", "judge", "photos", "rooms", "collect", "examples.json")      # in out/: the local site, and what its runs keep
BEFORE = "before.json"                            # in out/local/: which of these were in out/ before this site was made, so not its own


class Stopped(Exception):
    """What stands in the way, in words for whoever typed the command."""


class Cloudflare:
    """Cloudflare's own program, wrangler, in the site's folder. The one door to an account: nothing else in the set-up or in the doctor reaches one."""

    def __init__(self, root: Path):
        self.root, self.program = root, root / "site" / "node_modules" / ".bin" / "wrangler"

    def _env(self, drop: tuple[str, ...]) -> dict[str, str]:
        if not self.program.exists():
            raise Stopped("the site's packages are not there yet. Type:\n\n    uv run python -m house setup --local\n\nIt gets them, and makes the site on this computer")
        return {k: v for k, v in os.environ.items() if not k.startswith(drop)} | {"WRANGLER_SEND_METRICS": "false"}

    def _run(self, args: tuple[str, ...], drop: tuple[str, ...], shown: bool = False, **more: str) -> subprocess.CompletedProcess:
        env = self._env(drop) | more
        if shown:      # wrangler may ask something: it talks to you, at this terminal
            return subprocess.run([str(self.program), *args], cwd=self.root / "site", env=env, text=True)
        return subprocess.run([str(self.program), *args], cwd=self.root / "site", env={**env, "CI": "1"}, stdin=subprocess.DEVNULL, capture_output=True, text=True)

    def here(self, *args: str) -> subprocess.CompletedProcess:
        """On this computer alone: every call says --local, and nothing of an account is handed on."""
        return self._run((*args, "--local"), ("CLOUDFLARE_", "CF_", "HOUSE_"))

    def serve(self, config: Path, log: Path) -> int:
        """The local site as a program that goes on when this one ends: its number. It is the first of a group of its own, so whoever stops the group stops all that it started."""
        env = self._env(("CLOUDFLARE_", "CF_", "HOUSE_"))
        with open(log, "wb") as said:
            return subprocess.Popen([str(self.program), "dev", "--local", "--config", str(config)], cwd=self.root / "site", env=env,
                                    stdin=subprocess.DEVNULL, stdout=said, stderr=subprocess.STDOUT, start_new_session=True).pid

    def there(self, *args: str) -> subprocess.CompletedProcess:
        """On the account that is signed in."""
        return self._run(args, ("HOUSE_",))

    def login(self) -> None:
        """Wrangler opens a browser, and waits for your yes there."""
        self._run(("login",), ("HOUSE_",), shown=True)

    def delete(self, *args: str) -> None:
        """Something on the account taken away for good. Wrangler asks once more, at this terminal."""
        if self._run(args, ("HOUSE_",), shown=True).returncode:
            raise Stopped("that did not work: what wrangler says of it stands above. Type this command again once it is mended")

    def deploy(self, secrets_file: Path | None) -> str:
        """The Worker as it stands in site/, sent to the account, and the address that it then has. A new account is asked for its workers.dev name."""
        said = self.root / KEPT.parent / "deploy.ndjson"
        said.parent.mkdir(parents=True, exist_ok=True)
        said.unlink(missing_ok=True)
        done = self._run(("deploy", *(("--secrets-file", str(secrets_file)) if secrets_file else ())), ("HOUSE_",), shown=True, WRANGLER_OUTPUT_FILE_PATH=str(said))
        text = said.read_text(encoding="utf-8") if said.exists() else ""
        said.unlink(missing_ok=True)
        if done.returncode:
            raise Stopped("the site was not sent: what wrangler says of it stands above. Type this command again once that is mended: it goes on from here")
        for line in text.splitlines():
            entry = json.loads(line)
            if entry.get("type") == "deploy" and (found := re.search(r"https://[a-z0-9.-]+\.workers\.dev", json.dumps(entry.get("targets")))):
                return found[0]
        raise Stopped("the site was sent, but wrangler did not say at which workers.dev address")


def said_of(done: subprocess.CompletedProcess) -> str:
    return (done.stderr.strip() or done.stdout.strip())[-1500:]


def must(done: subprocess.CompletedProcess, what: str) -> str:
    if done.returncode:
        raise Stopped(f"{what} did not work. Wrangler said:\n{said_of(done)}")
    return done.stdout


def packages(root: Path, say: Callable[[str], None]) -> None:
    """The site's packages, as its lock file names them. A second time there is nothing to get. It is asked for by corepack, or by npx where Node came without corepack."""
    from house import doctor
    if (node := doctor.node()).do:
        raise Stopped(f"{node.what}: {node.do}. Then type this again")
    at = root / "site"
    if not (at / "node_modules").exists():
        say("Getting the site's packages …")
    pnpm = ["corepack", "pnpm"] if shutil.which("corepack") else ["npx", "--yes", json.loads((at / "package.json").read_text(encoding="utf-8"))["packageManager"]]
    try:
        done = subprocess.run([*pnpm, "install", "--frozen-lockfile"], cwd=at, stdin=subprocess.DEVNULL, capture_output=True, text=True,
                              env={**os.environ, "CI": "1", "COREPACK_ENABLE_DOWNLOAD_PROMPT": "0"})
    except OSError as e:
        raise Stopped(f"{pnpm[0]} cannot be started ({e.strerror}). It comes with Node: get Node 22 or 24 at https://nodejs.org") from None
    if done.returncode:
        raise Stopped(f"the site's packages did not come. Is this computer online? The end of what was said:\n{(done.stdout + done.stderr).strip()[-1500:]}")


def without_comments(text: str) -> dict:
    """A settings file of wrangler's, whose comments stand on lines of their own."""
    return json.loads(re.sub(r"^\s*//.*$", "", text, flags=re.M))


def push_key() -> str:
    """The key that signs the site's pushes: a P-256 private key as JWK (site/worker/webpush.ts). Node makes it, as Python has nothing for it."""
    try:
        return subprocess.run(["node", "-e", MAKE_KEY], capture_output=True, text=True, check=True, timeout=60).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        raise Stopped("Node could not make a key. Does `node --version` say 22 or 24?") from None


def new_secrets() -> dict[str, str]:
    return {"SITE_PASSWORD": secrets.token_urlsafe(24), "SESSION_SECRET": secrets.token_hex(32), "INGEST_TOKEN": secrets.token_hex(32), "VAPID_KEY": push_key()}


def private(file: Path, text: str) -> None:
    """Written so that only you can read it, from its first byte."""
    file.parent.mkdir(parents=True, exist_ok=True)
    with os.fdopen(os.open(file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as f:
        f.write(text)


def settings_at(root: Path, file: Path) -> dict:
    """A settings file of wrangler's, read."""
    try:
        return without_comments((root / file).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise Stopped(f"{file} cannot be read ({e}). Put it back as it was") from None


def database_of(s: dict) -> dict:
    [db] = s["d1_databases"]
    return db


# ---------------------------------------------------------------- on this computer

def local_settings(root: Path, port: int) -> dict:
    """The example's settings, for a site that runs from out/local/: paths from there, no database of anybody's, and this computer's address."""
    s = settings_at(root, EXAMPLE)
    del s["$schema"]
    s["main"] = os.path.relpath(root / "site" / s["main"], root / LOCAL)
    db = database_of(s)
    db.update(database_id="local", migrations_dir=os.path.relpath(root / "site" / db["migrations_dir"], root / LOCAL))
    s["vars"]["SITE_URL"] = f"http://localhost:{port}"
    s["dev"] = {"ip": "localhost", "port": port}
    return s


def not_older(root: Path, done: subprocess.CompletedProcess) -> bool:
    """True for an existing database. Stop if it has migrations missing from this folder."""
    if done.returncode and "no such table: d1_migrations" in plain(done):      # an empty database: it was given none yet
        return False
    try:
        given = {row["name"] for row in json.loads(must(done, "asking which tables the database has"))[0]["results"]}
    except (ValueError, LookupError, TypeError):
        raise Stopped("which tables the database has could not be read") from None
    if newer := sorted(given - {f.name for f in (root / "site" / "migrations").glob("*.sql")}):
        raise Stopped(f"this folder is older than what runs: the database has {', '.join(newer)}, and the folder does not. Nothing is sent. Get the newer code first "
                      "(git pull), then type this again")
    return bool(given)


def read_ads(execute: Callable, name: str, *options: str) -> None:
    """Refresh older readings, including ads the run may never see again."""
    missing = f"""(json_type(data, '$.parking_said') IS NULL OR json_type(data, '$.on_top') IS NULL
                   OR COALESCE(json_extract(data, '$.price_reading'), 0) < {price.READING})"""
    after = 0
    while True:
        query = f"""SELECT rowid AS id, last_seen, price, substr(json_extract(data, '$.description'), 1, {parking.WHOLE}) AS words
                    FROM listings WHERE rowid > {after} AND {missing}
                    AND json_type(data, '$.description') = 'text' ORDER BY rowid LIMIT 100"""
        done = execute("d1", "execute", name, *options, "--json", "--command", query)
        try:
            rows = json.loads(must(done, "reading stored ads"))[0]["results"]
            if not rows:
                break
            # Only numbers and the reader's own values go into SQL.
            values = []
            for row in rows:
                words, box = row["words"], row["price"]
                said, extras = price.read_ad(f"listing {row['id']}", words, box)
                place, sold = json.dumps(said), json.dumps(extras or None)
                values.append(f"({int(row['id'])},{int(row['last_seen'])},'{place}','{sold}')")
            after = int(rows[-1]["id"])
        except (ValueError, LookupError, TypeError):
            raise Stopped("the stored ads could not be read") from None
        update = f"""WITH readings(id, seen, place, sold) AS (VALUES {",".join(values)})
                     UPDATE listings SET data = json_set(data, '$.parking_said', json(place), '$.on_top', json(sold), '$.price_reading', {price.READING})
                     FROM readings WHERE listings.rowid = readings.id AND last_seen = seen AND {missing};
                     UPDATE data_version SET data = data + 1 WHERE changes() > 0;"""
        must(execute("d1", "execute", name, *options, "--command", update), "saving parking and extra costs")

    # Run even after an interrupted update where all ads have already been read.
    script = "import { EXTRAS } from './worker/lib/price.ts'; console.log(EXTRAS('SELECT id FROM properties'))"
    try:
        sql = subprocess.run(["node", "--import", "./worker/lib/text-modules.mjs", "--input-type=module", "-e", script],
                             cwd=ROOT / "site", capture_output=True, text=True, check=True, timeout=60).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        raise Stopped("Node could not load the site's price calculation") from None
    update = f"{sql}; UPDATE data_version SET data = data + 1 WHERE changes() > 0;"
    must(execute("d1", "execute", name, *options, "--command", update), "updating prices")


def own(root: Path) -> tuple[list[str], list[str]]:
    """What is in out/ of the local site and its runs: what this set-up made, and what it leaves alone, since it was there before, or is a link to somewhere else. A
    site that was made before this was written down has only its own folder."""
    try:
        before = set(json.loads((root / LOCAL / BEFORE).read_text(encoding="utf-8")))
    except (OSError, ValueError):
        before = set(KEPT_HERE[1:])
    there = [name for name in KEPT_HERE if (root / "out" / name).exists() or (root / "out" / name).is_symlink()]
    its = [name for name in there if name not in before and not (root / "out" / name).is_symlink()]
    return its, [name for name in there if name not in its]


def for_you_alone(root: Path) -> None:
    """The folders that hold a hunt's homes, wishes and names, closed to everybody else who uses this computer. What is made in them under `here.alone` is closed too."""
    for name in KEPT_HERE:
        folder = root / "out" / name
        if folder.is_dir() and not folder.is_symlink():
            folder.chmod(0o700)


def held_in(file: Path) -> dict[str, str]:
    """The secrets of a local site, as wrangler reads them from its file: one a line, in quotes or bare."""
    out = {}
    for line in file.read_text(encoding="utf-8").splitlines() if file.exists() else ():
        name, is_one, value = line.partition("=")
        if is_one and not line.lstrip().startswith("#"):
            out[name.strip()] = value.strip().strip("'\"").strip()
    return out


def still(root: Path, port: int | None = None) -> None:
    """The local site stopped. Whoever calls this holds the lock (`here.alone`) until all is done that needs it still: a run would start it again."""
    from house import here
    h = here.here(root)
    here.stop(root)
    if here.taken(h.port) and port in (None, h.port):
        raise Stopped(f"something that this command did not start answers at {h.base}. If it is this site in a terminal, stop it there with Ctrl-C, and type this again. If it is "
                      f"another program, stop that one, or give the site another port:\n\n    {here.TYPE} setup --local --port {here.free(h.port + 1)}")


def local(root: Path, port: int | None, example: bool, say: Callable[[str], None], cloud: Cloudflare) -> None:
    """Made, or made whole, and started: what is there already is kept, the database above all. No run begins until it is done."""
    from house import here
    with here.alone(root):
        _local(root, port, example, say, cloud)


def _local(root: Path, port: int | None, example: bool, say: Callable[[str], None], cloud: Cloudflare) -> None:
    from house import here
    at = root / LOCAL
    before, had = held_in(at / HELD), (at / HELD).exists()
    updating = False
    if had and (at / CONFIG).exists():
        still(root, port)
        name = database_of(settings_at(root, LOCAL / CONFIG))["database_name"]
        updating = not_older(root, cloud.here("d1", "execute", name, "--config", str(at / CONFIG), "--json", "--command", APPLIED))
    if port is None:
        port = settings_at(root, LOCAL / CONFIG)["dev"]["port"] if (at / CONFIG).exists() else here.free(PORT)
    if not at.exists():
        others = own(root)[1]
        at.mkdir(parents=True)
        (at / BEFORE).write_text(json.dumps(others) + "\n", encoding="utf-8")
    for_you_alone(root)
    s = local_settings(root, port)
    (at / CONFIG).write_text(json.dumps(s, indent=2) + "\n", encoding="utf-8")
    must(cloud.here("d1", "migrations", "apply", database_of(s)["database_name"], "--config", str(at / CONFIG)), "making the tables")
    if updating:
        read_ads(cloud.here, database_of(s)["database_name"], "--config", str(at / CONFIG))
    new = [name for name in s["secrets"]["required"] if not before.get(name)]
    made = new_secrets() if new else {}
    held = {**before, **{name: made[name] for name in new}}
    for file, text in ((RUN, f"export HOUSE_SITE='{s['vars']['SITE_URL']}'\nexport HOUSE_TOKEN='{held['INGEST_TOKEN']}'\n"),
                       # Last, since it says that all the rest is there: cut off before this, the command is simply typed again.
                       (HELD, "".join(f"{name}='{value}'\n" for name, value in held.items()))):
        draft = at / f"{file}.new"
        draft.unlink(missing_ok=True)
        private(draft, text)
        draft.replace(at / file)
    here.start(root, cloud)
    put, unseen = here.example(root) if example else (None, False)
    say((f"The local site was there already, in {LOCAL}/. What is in its database is kept, and its tables are as this code has them."
         + (f" Made anew, as it was missing: {', '.join(new)}." if new else "") if had else f"The site is made, on this computer alone: {LOCAL}/ holds all of it.")
        + f" It runs, and goes on when you close this window: {here.door(here.here(root))}\n")
    if put:
        say(f"{put} " + (f"No judge has seen the two yet. This lets them: it takes some two minutes, and counts for your Claude plan.\n\n    {here.TYPE} run" if unseen
                         else "The judges have seen the two: look at Today."))
    elif not had:
        say(f"Say there what you look for, under Settings: The search, with at least one place, and Guidance. Then switch on a property site, as docs/hunt.md says under Real ads, "
            f"and let a run begin:\n\n    {here.TYPE} run")
    if shutil.which("claude") is None:
        say("\nA run needs Claude Code, and it is not here yet. Get it at https://code.claude.com/docs/en/setup, type `claude` and sign in.")


def take_away(root: Path, yes: bool, say: Callable[[str], None], ask: Callable[[str], str] | None) -> None:
    """The local site deleted, with all that its runs kept, and its run of every day. A site on an account is another matter (`take_down`)."""
    from house import daily, here
    if not (root / LOCAL).exists():
        raise Stopped(f"there is no {LOCAL}/, so there is nothing to take away")
    for link in (root / "out", root / LOCAL):
        if link.is_symlink():
            raise Stopped(f"{link.relative_to(root)} is a link to {link.resolve()}, and nothing is deleted through a link. Delete there yourself what you don't need. Nothing is changed")
    its, others = own(root)
    there = [f"out/{name}" for name in its]
    if not yes:
        if ask is None:
            raise Stopped("this deletes every home, answer and note of the site on this computer. Type it yourself at a terminal, where it asks first, or add --yes")
        say(f"This deletes, for good, the site on this computer with every home, answer and note in it, and what its runs kept: {', '.join(there)}.")
        if ask("Type yes to delete it: ").strip().lower() != "yes":
            raise Stopped("nothing is deleted")
    with here.alone(root):      # to the end: a run that begins now would find half a site, or make a new one
        daily.off(root)
        if (root / LOCAL / CONFIG).exists() and (root / LOCAL / HELD).exists():
            still(root)
        for path in (root / name for name in there):
            shutil.rmtree(path) if path.is_dir() else path.unlink(missing_ok=True)
    say(f"Gone: {', '.join(there)}." + (f" Left as it is, since nothing says that this set-up made it: {', '.join(f'out/{name}' for name in others)}." if others else "")
        + f" To make a new site: {here.TYPE} setup --local")


# ---------------------------------------------------------------- on an account

def signed_in(cloud: Cloudflare) -> str:
    """The account that is signed in, as wrangler names it; more than one, when the sign-in reaches several."""
    done = cloud.there("whoami", "--json")
    try:
        said = json.loads(done.stdout)
        if said["loggedIn"]:
            return ", ".join(str(a.get("name")) for a in said.get("accounts") or []) or "one that wrangler does not name"
    except (ValueError, LookupError, TypeError, AttributeError):
        pass
    raise Stopped("nobody is signed in to Cloudflare here. Type:\n\n    (cd site && corepack pnpm exec wrangler login)\n\nand then this again")


def plain(done: subprocess.CompletedProcess) -> str:
    """All that wrangler said, without its colours."""
    return re.sub(r"\x1b\[[0-9;]*m", "", done.stdout + done.stderr)


def secret_names(cloud: Cloudflare, name: str) -> set[str] | None:
    """The names of the Worker's secrets, never what they hold; None when there is no such Worker."""
    done = cloud.there("secret", "list", "--name", name, "--format", "json")
    if done.returncode:
        if f'Worker "{name}" not found.' in plain(done):      # wrangler's own words for it, with no number (4.158)
            return None
        raise Stopped(f"asking Cloudflare for the names of the site's secrets did not work. Wrangler said:\n{said_of(done)}")
    return {row["name"] for row in json.loads(done.stdout)}


def databases(cloud: Cloudflare) -> dict[str, str]:
    """The account's databases: each one's id, by its name."""
    return {row["name"]: row["uuid"] for row in json.loads(must(cloud.there("d1", "list", "--json"), "asking for your databases"))}


def bound(cloud: Cloudflare, name: str) -> dict[str, str]:
    """What the Worker that runs has: its database's id and its variables, by the names it knows them by."""
    try:
        now = json.loads(must(cloud.there("deployments", "status", "--name", name, "--json"), "asking which version runs"))
        version = max(now["versions"], key=lambda v: v["percentage"])["version_id"]
        seen = json.loads(must(cloud.there("versions", "view", version, "--name", name, "--json"), "asking what that version has"))
        return {b["name"]: b.get("id") or b.get("database_id") or b.get("text") for b in seen["resources"]["bindings"]}
    except (ValueError, LookupError, TypeError) as e:
        raise Stopped(f"what the Worker {name} has could not be read back ({type(e).__name__})") from None


# ---------------------------------------------------------------- the record of what was made here

def recorded(root: Path) -> dict | None:
    """site/made.json, or None when nothing was made from this folder."""
    file = root / MADE
    if not file.exists():
        return None
    try:
        made = json.loads(file.read_text(encoding="utf-8"))
        whole = (all(isinstance(made[k], str) and made[k] for k in ("name", "database_id")) and all(isinstance(made[k], list) for k in ("timers", "secrets"))
                 and (made["address"] is None or isinstance(made["address"], str)))
    except (OSError, ValueError, LookupError, TypeError):
        whole = False
    if not whole:
        raise Stopped(f"{MADE} is not as `house setup` wrote it, so nothing can be told from it, and nothing is changed. Put it back: git log -- {MADE}")
    return made


def write_record(root: Path, name: str, database: str, address: str | None) -> dict:
    s = settings_at(root, REAL if (root / REAL).exists() else EXAMPLE)
    made = {"about": "What `house setup` made on Cloudflare. It writes this file, and `house doctor` and `house setup --take-down` go by it. Commit it, and do not edit it.",
            "name": name, "database_id": database, "address": address, "timers": s["triggers"]["crons"], "secrets": s["secrets"]["required"]}
    (root / MADE).write_text(json.dumps(made, indent=2) + "\n", encoding="utf-8")
    return made


def write_settings(root: Path, made: dict) -> None:
    """site/wrangler.jsonc from its example, for the database that was made."""
    text, name = (root / EXAMPLE).read_text(encoding="utf-8"), made["name"]
    for old, new in ((NO_ID, made["database_id"]), ('"name": "house"', f'"name": "{name}"'), ('"database_name": "house"', f'"database_name": "{name}"')):
        text = text.replace(old, new)
    (root / REAL).write_text(text, encoding="utf-8")


def still_ours(root: Path, cloud: Cloudflare, made: dict) -> tuple[bool, set[str] | None]:
    """Whether the recorded database is on the account, and the names of the secrets of the recorded Worker (None: no such Worker). Stops when something of
    that name is another thing than was made here: nothing may be sent to it, and nothing of it deleted."""
    name, ident = made["name"], made["database_id"]
    s = settings_at(root, REAL) if (root / REAL).exists() else {}
    db = database_of(s) if s else {}
    if (s.get("name"), db.get("database_name"), db.get("database_id")) != (name, name, ident):
        raise Stopped(f"{REAL} does not name the Worker and the database that {MADE} says were made here ({name}, {ident}). Put it back as it was: git log -- {REAL}")
    there = databases(cloud).get(name)
    if there not in (None, ident):
        raise Stopped(f"the database {name} on your account is not the one that was made here: {MADE} says {ident}, and it is {there}. It is left alone")
    secrets_there = secret_names(cloud, name)
    if secrets_there is not None and bound(cloud, name).get(db["binding"]) != ident:
        raise Stopped(f"the Worker {name} on your account is not the one that was made here: it has another database than {MADE} says. It is left alone")
    return there is not None, secrets_there


def write_mine(root: Path, address: str) -> None:
    """The site's address in config/my.toml, which is made from its example when it is not there. Nothing else in it is touched."""
    file = root / MINE
    text = (file if file.exists() else root / MINE_EXAMPLE).read_text(encoding="utf-8")
    line = f'site = "{address}"'
    text, found = re.subn(r"^site\s*=.*$", lambda _: line, text, count=1, flags=re.M)
    file.write_text(text if found else f"{line}\n{text}", encoding="utf-8")


def begin(root: Path, name: str, say: Callable[[str], None], cloud: Cloudflare) -> dict:
    """A new database, the settings and the record. Never beside something of the same name: it may be another program's, or another hunt's."""
    if not re.fullmatch(r"[a-z][a-z0-9-]{0,40}[a-z0-9]", name):
        raise Stopped(f"{name} cannot be a name: small letters, digits and hyphens, a letter first")
    if (root / REAL).exists():
        raise Stopped(f"{REAL} is there, and no {MADE} says that this command made it. It is left as it is")
    other = f"already, and nothing in this folder says that it was made here. Choose another name: uv run python -m house setup --name {name}-2"
    if secret_names(cloud, name) is not None:
        raise Stopped(f"your account has a Worker called {name} {other}")
    if name in databases(cloud):
        raise Stopped(f"your account has a database called {name} {other}")
    say(f"Making the database {name} …")
    # Its id is read from the answer itself and written down before anything else is asked: whatever fails after this, a second run knows its own.
    said = re.search(r"\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b", must(cloud.there("d1", "create", name), "making the database"))
    if said is None:
        raise Stopped(f"the database {name} was made, but wrangler did not say its id, so it cannot be written down as yours. Begin with another name")
    made = write_record(root, name, said[0], None)
    write_settings(root, made)
    return made


def on_account(root: Path, name: str | None, say: Callable[[str], None], ask: Callable[[str], str], cloud: Cloudflare) -> None:
    try:
        account = signed_in(cloud)
    except Stopped:
        say("Nobody is signed in to Cloudflare here. Your browser opens now: sign in and say yes there.")
        cloud.login()
        account = signed_in(cloud)
    made = recorded(root) or begin(root, name or "house", say, cloud)
    if not (root / REAL).exists():      # cut off between the two files
        write_settings(root, made)
    if name and name != made["name"]:
        raise Stopped(f"the hunt of this folder is called {made['name']}. A second one needs a folder of its own")
    name = made["name"]
    has_database, there = still_ours(root, cloud, made)
    if not has_database:
        raise Stopped(f"the database {name} that was made here is not on the account that is signed in ({account}). Is it the right one? If the database was deleted, delete {REAL} and {MADE} too, and begin anew")
    kept, needed = root / KEPT, set(made["secrets"])
    if there is not None and not kept.exists() and (gone := sorted(needed - there)):
        raise Stopped(f"the site has no secret {', '.join(gone)}. Put it back first: (cd site && corepack pnpm exec wrangler secret put {gone[0]})")
    updating = there is not None and not_older(root, cloud.there("d1", "execute", name, "--remote", "--json", "--command", APPLIED))
    if there is None and not kept.exists():
        private(kept, json.dumps(new_secrets()))
    say("Making its tables …")
    must(cloud.there("d1", "migrations", "apply", name, "--remote"), "making the tables")
    if updating:
        read_ads(cloud.there, name, "--remote")
    say("Sending the site …")
    address = cloud.deploy(kept if kept.exists() else None)
    text = (root / REAL).read_text(encoding="utf-8")
    if NO_ADDRESS in text:      # its address is known only now, and a push needs it: sent once more, with it
        (root / REAL).write_text(text.replace(NO_ADDRESS, address), encoding="utf-8")
        cloud.deploy(kept if kept.exists() else None)
    write_record(root, name, made["database_id"], address)
    write_mine(root, address)
    if not kept.exists():
        say(f"\nThe hunt {name}, at {address}, has the code of this folder now.")
        return
    held = json.loads(kept.read_text(encoding="utf-8"))
    say(f"\nYour site is at {address}\n\nTwo things are shown now, once each. Put both in your password manager.\n\nThe password, to sign in with:\n\n    {held['SITE_PASSWORD']}\n")
    ask("Kept it? Press Return. ")
    say(f"\nThe run's token, for the network secret of the cloud task:\n\n    {held['INGEST_TOKEN']}\n")
    ask("Kept it? Press Return. ")
    kept.unlink()
    say(f"""
Neither is on this computer any more. Next:

1. Sign in at {address}. Under Settings, fill in The search, with at least one place, and Guidance.
2. In {MINE}: the readers that you switch on, and your contact. Then commit {MINE}, {REAL} and {MADE}, and push them to a PRIVATE repository of your own.
   {MADE} is the record of what you now have on Cloudflare. No secret stands in it.
3. Make the task in the cloud. This prints every field of it:

    uv run python -m house setup --task

docs/hunt.md goes on from here.""")


# ---------------------------------------------------------------- the scheduled task

PROMPT = ("You are the scheduled session of Open House. Read ROUTINE.md in this repository and follow it exactly, from the repository root. "
          "Stop when `next` prints a line that starts with `done`. Never commit, push or open a pull request.")
MODEL = "claude-sonnet-5-6"


def origin(root: Path) -> str | None:
    """`owner/name` of this folder's repository on GitHub, or None."""
    done = subprocess.run(["git", "config", "--get", "remote.origin.url"], cwd=root, capture_output=True, text=True)
    found = re.search(r"github\.com[:/]([\w.-]+/[\w.-]+?)(?:\.git)?/?$", done.stdout.strip()) if done.returncode == 0 else None
    return found[1] if found else None


def task(root: Path, say: Callable[[str], None]) -> None:
    address = settings.read(root / MINE).site
    if not address or address == settings.read(root / MINE_EXAMPLE).site:
        raise Stopped(f"{MINE} does not say where your site is yet: first `uv run python -m house setup`")
    host = address.split("://", 1)[1].rstrip("/")
    say(f"""At https://claude.ai/code, a new cloud environment:

    Name             open-house
    Network access   Full
    Setup script     (empty)

Save it, then open it again to edit it:

    Network secrets  Add secret:
                       Secret type       Bearer
                       Allowed websites  {host}
                       Header name       Authorization
                       Prefix            Bearer
                       Value             the run's token, alone, without the word Bearer

At https://claude.ai/code/routines, a new scheduled task:

    Name         Open House
    Repository   {origin(root) or 'your private repository'}
    Environment  open-house
    Schedule     every day. For 8:07 and 13:07, edit it, choose Custom, and give: CRON_TZ=Europe/Brussels 7 8,13 * * *
    Model        {MODEL}
    Connectors   none: take each one out
    Prompt       {PROMPT}

Then choose Run now, wait until it has ended, and ask: uv run python -m house doctor""")


# ---------------------------------------------------------------- the way back

def take_down(root: Path, say: Callable[[str], None], ask: Callable[[str], str], cloud: Cloudflare) -> None:
    """Deletes the Worker and the database that the record names, after each was seen to be the one recorded and its name was typed."""
    made = recorded(root)
    if made is None:
        raise Stopped(f"there is no {MADE}, so nothing here says what was made on an account, and nothing is deleted. What --local made goes with the folder {LOCAL}/")
    account = signed_in(cloud)
    name, ident = made["name"], made["database_id"]
    has_database, there = still_ours(root, cloud, made)
    if not has_database and there is None:
        raise Stopped(f"neither the Worker {name} nor its database is on the account that is signed in ({account}). Nothing is changed, and {MADE} is kept: sign in to the "
                      f"account they are on, and type this again. If you deleted both yourself, delete {REAL} and {MADE} too")
    say("This deletes, for good:\n")
    if there is not None:
        say(f"    the Worker {name}, at {made['address'] or 'an address not yet known'}, with its {len(made['timers'])} timers and its secrets {', '.join(sorted(there))}")
    if has_database:
        say(f"    the database {name} ({ident}), with every home, answer and note\n\nA copy of the database first? Then stop here and type:\n\n"
            f"    (cd site && corepack pnpm exec wrangler d1 export {name} --remote --output ../out/{name}.sql)\n")
    if ask(f"Type the name, {name}, to delete it: ").strip() != name:
        raise Stopped("that is not its name, so nothing is deleted")
    if there is not None:
        cloud.delete("delete", "--name", name)
        if secret_names(cloud, name) is not None:
            raise Stopped(f"the Worker {name} is still there, and the database was not touched")
    if has_database:      # site/wrangler.jsonc, held to the record above, gives wrangler the id that goes with this name
        cloud.delete("d1", "delete", name)
        if ident in databases(cloud).values():
            raise Stopped(f"the database {name} is still there")
    for file in (KEPT, REAL, MADE):
        (root / file).unlink(missing_ok=True)
    say(f"""
Gone from Cloudflare, and {REAL} and {MADE} with it: commit that.
By hand, at https://claude.ai/code: the scheduled task, and the environment with its network secret.""")


def cmd_setup(here: bool = False, port: int | None = None, fields: bool = False, down: bool = False, name: str | None = None, root: Path = ROOT, say: Callable[[str], None] = print,
              ask: Callable[[str], str] | None = None, cloud: Cloudflare | None = None, example: bool = False, yes: bool = False) -> int:
    if ask is None and sys.stdin.isatty() and sys.stdout.isatty():
        ask = input
    try:
        if fields:
            task(root, say)
        elif here and down:
            take_away(root, yes, say, ask)
        elif here:
            packages(root, say)
            local(root, port, example, say, cloud or Cloudflare(root))
        elif ask is None:
            raise Stopped("this asks you something, and may show a password once: type it yourself, at a terminal")
        else:
            packages(root, say)
            if down:
                take_down(root, say, ask, cloud or Cloudflare(root))
            else:
                on_account(root, name, say, ask, cloud or Cloudflare(root))
    except (Stopped, settings.ConfigError) as why:
        say(f"stopped: {why}")
        return 1
    return 0
