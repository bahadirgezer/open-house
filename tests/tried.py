"""For the tests of `house try`: `claude` as a stand-in that writes what agents once wrote (tests/fixtures/try/), and the made-up street of an example home behind the
addresses of the official services, in the shape of their answers."""

import json
import subprocess
from pathlib import Path

import httpx
import pytest

from bench import places
from house import agents, registers, run, try_home
from house.sun import maps

FIXTURES = Path(__file__).parent / "fixtures" / "try"
READERS = ("reader", "checker", "examiner")


class Claude:
    """Each agent writes what it wrote then, where it is told to. What it was started with is kept, and for a judge the wishes and the input it was given."""

    def __init__(self, answers: dict):
        self.answers, self.started, self.wishes, self.tasks, self.inputs = answers, [], [], [], []

    def __call__(self, argv, cwd, env, **more):
        cwd, task = Path(cwd), argv[argv.index("-p") + 1]
        judges = "--agent" in argv
        who = argv[argv.index("--agent") + 1] if judges else cwd.name if cwd.name in READERS else "orienter"
        self.started.append((who, env))
        if judges:
            self.tasks.append(task)
            self.wishes += [f.read_text(encoding="utf-8") for f in cwd.glob("out/judge/*/guidance.md")]
            self.inputs += [json.loads(f.read_text(encoding="utf-8")) for f in cwd.glob("out/judge/*/*/input.json")]
        answer = self.answers[f"{who}.{sum(w == who for w, _ in self.started)}"]
        # Replay older final calls in the shorter form the second judge writes now.
        if who == "final-call" and "fit" in (old := json.loads(answer["wrote"])):
            answer = {**answer, "wrote": json.dumps({k: old[k] for k in ("tier", "score", "why")})}
        (cwd / task.split(" to ")[-1].split(". Then")[0]).write_text(answer["wrote"], encoding="utf-8")
        return subprocess.CompletedProcess(argv, 0, json.dumps(answer["said"]), "")


def kept(name: str) -> dict:
    return json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))


def left(out: Path, name: str) -> str:
    """What a try left of the one home of that name."""
    file, = out.glob(f"{name}-*.json")
    return file.read_text(encoding="utf-8")


@pytest.fixture
def out(monkeypatch, tmp_path):
    """Where a result goes; with nothing of this process's own left behind, and no way out but the stand-ins."""
    def no(*a, **k):
        raise AssertionError("a request left this computer")
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", no)
    monkeypatch.setattr(try_home.shutil, "which", lambda name: f"/usr/bin/{name}")
    monkeypatch.setattr(try_home, "OUT", tmp_path / "out")
    monkeypatch.setattr(agents, "calls", None)
    monkeypatch.setattr(agents, "_key", False)
    monkeypatch.delenv(agents.KEY, raising=False)
    monkeypatch.setattr(subprocess, "run", None)      # no agent, unless a test puts a Claude there
    return tmp_path / "out"


class Services:
    """The register and the maps, for the one address of an example home. `down`: what is in the address of a service that gives no answer."""

    def __init__(self, monkeypatch, home, down: str | None = None):
        self.town, self.asked, self.down = places.Town(home), [], down
        monkeypatch.setattr(run, "_services", httpx.Client(transport=httpx.MockTransport(self)))

    def __call__(self, request: httpx.Request) -> httpx.Response:
        url, params = str(request.url.copy_with(query=None)), request.url.params.multi_items()
        self.asked.append((url, tuple(params)))
        if self.down and self.down in url:
            return httpx.Response(503)
        its, at = self.town.where, {"gml": f"<gml:pos>{self.town.x:.3f} {self.town.y:.3f}</gml:pos>"}
        if url == registers.FLANDERS:
            same = dict(params) | {"busnummer": None} == {"postcode": its["postcode"], "straatnaam": its["street"], "huisnummer": its["number"], "busnummer": None}
            return httpx.Response(200, json={"adresMatches": [{
                "identificator": {"objectId": "1"}, "straatnaam": {"straatnaam": {"geografischeNaam": {"spelling": its["street"]}}}, "huisnummer": its["number"], "busnummer": its["box"],
                "postinfo": {"objectId": its["postcode"]}, "adresStatus": "inGebruik", "adresPositie": {"geometrie": at}}] if same else []})
        if url == maps.ADDRESS + "1":
            return httpx.Response(200, json={"adresPositie": {"geometrie": at, "positieSpecificatie": "gebouweenheid"}})
        return self.town(url, params)
