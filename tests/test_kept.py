"""The run asks the register and the map services over connections it keeps (`run.services`). Opening a new
connection for every request risks repeated timeouts. A local HTTP/1.1 server lets us count connections."""

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from house import registers, run
from house.fetch import USER_AGENT
from house.registers import NOT_FOUND

ANSWER = {"result": [], "features": []}


class Service(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    connections: list = []
    asked: list = []

    def setup(self):
        super().setup()
        Service.connections.append(self.client_address)

    def log_message(self, *args):
        pass

    def _answer(self):
        Service.asked.append((self.command, self.path.split("?")[0], self.headers.get("User-Agent")))
        body = json.dumps(ANSWER).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self._answer()

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        self._answer()


@pytest.fixture
def service(monkeypatch):
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
        monkeypatch.delenv(name, raising=False)        # a local server: no proxy of this machine in the way
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Service)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    Service.connections.clear()
    Service.asked.clear()
    monkeypatch.setattr(run, "_services", None)
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    if run._services is not None:
        run._services.close()
    srv.shutdown()
    srv.server_close()


def test_the_register_and_the_maps_are_asked_over_one_kept_connection(service, monkeypatch):
    monkeypatch.setattr(registers, "BRUSSELS", f"{service}/localize")
    assert run._resolve("1000", "Rue de la Loi", "16", None).outcome == NOT_FOUND     # asked in Dutch, then French
    assert run._resolve("1040", "Rue du Modèle", "20", None).outcome == NOT_FOUND
    assert run._ask_place(f"{service}/noise", {"LAYERS": "x"}) == ANSWER
    assert run._ask_place(f"{service}/flood", {"f": "json"}, post=True) == ANSWER
    assert [(method, path) for method, path, _ in Service.asked] == [("GET", "/localize")] * 4 + [("GET", "/noise"), ("POST", "/flood")]
    assert {agent for _, _, agent in Service.asked} == {USER_AGENT}
    assert len(Service.connections) == 1


def test_the_run_s_own_questions_are_the_kept_ones():
    fields = run.Ctx.__dataclass_fields__
    assert fields["resolve"].default is run._resolve and fields["place_get"].default is run._ask_place
