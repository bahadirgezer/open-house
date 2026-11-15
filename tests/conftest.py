"""Local stand-ins for the outside world: an origin site, an authenticating proxy, a proxy that
refuses tunnels the way a cloud egress proxy does, and a port with nothing listening."""

import base64
import socket
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpx
import pytest

from house import run, sources


def _no_real_service(request):
    raise AssertionError(f"a test asked a real service: {request.url.host}")


@pytest.fixture(autouse=True)
def no_real_services(monkeypatch):
    """No test asks the real register or maps."""
    monkeypatch.setattr(run, "_services", httpx.Client(transport=httpx.MockTransport(_no_real_service)))


@pytest.fixture(autouse=True)
def two_sites_are_on(monkeypatch):
    """The readers that are on, whatever this copy's own settings say: a test that wants others names them."""
    monkeypatch.setattr(sources, "on", lambda: ("site-a", "site-b"))


# Just enough of a site's search page: its links to ads, and the flag that it was made on the server.
LISTING_PAGE = """<html><head><title>Huis te koop in Mechelen (2800)</title></head><body>
<a href="/nl/mechelen-2800/te-koop/huis/MK40A">Modelstraat 5</a>
<a href="/nl/mechelen-2800/te-koop/huis/MK3KD">Voorbeeldlaan 1</a>
<a href="/nl/mechelen-2800/te-koop/huis/MK40A">again, same listing</a>
<script id="ng-state" type="application/json">{"listingResultsSSR":true}</script>
</body></html>"""

CHALLENGE_PAGE = "<html><head><title>Just a moment...</title></head><body>cf-chl</body></html>"
DATADOME_PAGE = '<html><script src="https://geo.captcha-delivery.com/captcha/"></script></html>'
EMPTY_PAGE = "<html><head><title>Te koop</title></head><body>Onderhoud</body></html>"

ROUTES = {
    "/listing": (200, {}, LISTING_PAGE),
    "/challenge": (403, {"cf-mitigated": "challenge", "Server": "cloudflare"}, CHALLENGE_PAGE),
    "/datadome": (403, {"Server": "nginx"}, DATADOME_PAGE),
    "/login": (401, {}, "<html>log in</html>"),
    "/forbidden": (403, {"Server": "awselb/2.0"}, "<html>403 Forbidden</html>"),
    "/empty": (200, {}, EMPTY_PAGE),
}


def _serve(handler) -> tuple[ThreadingHTTPServer, str]:
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}"


class _Quiet(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _send(self, status, headers, body: bytes):
        self.send_response(status)
        for k, v in headers.items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class Origin(_Quiet):
    def do_GET(self):
        status, headers, body = ROUTES.get(self.path, (404, {}, "not here"))
        self._send(status, {"Content-Type": "text/html; charset=utf-8", **headers}, body.encode())


PROXY_USER, PROXY_PASS = "house", "s3cret"


class AuthProxy(_Quiet):
    """A forward proxy for plain-HTTP targets that wants Basic credentials."""

    def do_GET(self):
        want = "Basic " + base64.b64encode(f"{PROXY_USER}:{PROXY_PASS}".encode()).decode()
        if self.headers.get("Proxy-Authorization") != want:
            self._send(407, {"Proxy-Authenticate": 'Basic realm="test"'}, b"auth please")
            return
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        try:
            with opener.open(self.path, timeout=10) as r:
                status, headers, body = r.status, dict(r.headers), r.read()
        except urllib.error.HTTPError as e:
            status, headers, body = e.code, dict(e.headers), e.read()
        headers.pop("Content-Length", None)
        headers.pop("Transfer-Encoding", None)
        self._send(status, headers, body)


class RefusingEgress(_Quiet):
    """Refuses every CONNECT, as a cloud egress proxy does for a host off its allowlist."""

    def do_CONNECT(self):
        self._send(403, {}, b"host not allowed")


@pytest.fixture(scope="session")
def origin():
    srv, url = _serve(Origin)
    yield url
    srv.shutdown()


@pytest.fixture(scope="session")
def auth_proxy():
    srv, url = _serve(AuthProxy)
    yield url.replace("http://", f"http://{PROXY_USER}:{PROXY_PASS}@"), url
    srv.shutdown()


@pytest.fixture(scope="session")
def refusing_egress():
    srv, url = _serve(RefusingEgress)
    yield url
    srv.shutdown()


@pytest.fixture
def closed_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port
