"""Fetch a page and say plainly what happened.

``direct``: httpx defaults, HTTP/1.1, our own user-agent, and the environment's proxy settings honoured
(a cloud sandbox routes everything through its egress proxy). One request at a time.

It never hides that this is automation: no spoofed user-agent or fingerprint, no challenge solving. A
refusal or a challenge is reported, and not asked again another way.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Callable, Mapping

import httpx

from house import settings, sources
from house.settings import ConfigError

USER_AGENT = settings.agent()
HEADERS = {"User-Agent": USER_AGENT, "Accept-Language": "nl-BE,nl;q=0.9,en;q=0.8,fr;q=0.7"}


def once_more(send: Callable[[], httpx.Response]) -> httpx.Response:
    """A question to a public service (the register, the maps): `send()`, made once more, on a new
    connection, when no answer came back at all. A fresh connection may work after a timeout or reset.
    An answer, any answer, is not asked again: a 503 is the service's
    word. Not for a source's pages, which say what happened and are not asked twice."""
    try:
        return send()
    except httpx.TransportError:
        return send()

OK = "ok"
CHALLENGE = "challenge"  # a bot check: Cloudflare, DataDome
UNAUTHORIZED = "unauthorized"  # 401 from the site, 407 from a proxy
FORBIDDEN = "forbidden"  # a 403 with no challenge in it
HTTP_ERROR = "http_error"  # any other non-2xx
CONNECTION_ERROR = "connection_error"  # DNS, refused, reset, timeout, TLS
ENDPOINT_UNREACHABLE = "endpoint_unreachable"  # what was configured to fetch through is not there
EGRESS_BLOCKED = "egress_blocked"  # this environment's own proxy refused: network policy, not a bug
PARSE_ERROR = "parse_error"  # fetched, but the parser found no data or crashed
GONE = "gone"  # the page says the ad is not there any more: an offline page, a redirect to a search
NOT_CONFIGURED = "not_configured"  # something the configured way needs is not installed


@dataclass
class FetchResult:
    url: str
    transport: str
    outcome: str
    status: int | None = None
    detail: str = ""
    html: str | None = field(default=None, repr=False)

    @property
    def ok(self) -> bool:
        return self.outcome == OK


def classify(status: int, headers: Mapping[str, str], body: str) -> tuple[str, str]:
    """Outcome and a one-line reason for an HTTP response that did arrive."""
    h = {k.lower(): (v or "").lower() for k, v in headers.items()}
    head = body[:20000].lower()
    if h.get("cf-mitigated") == "challenge":
        return CHALLENGE, f"Cloudflare challenge (cf-mitigated), HTTP {status}"
    if "captcha-delivery.com" in head or ("x-datadome" in h and status in (403, 429)):
        return CHALLENGE, f"DataDome challenge, HTTP {status}"
    if status in (403, 429, 503) and "just a moment" in head:
        return CHALLENGE, f"Cloudflare interstitial, HTTP {status}"
    if status in (401, 407):
        return UNAUTHORIZED, f"HTTP {status}" + (" from the proxy" if status == 407 else "")
    if status == 403:
        return FORBIDDEN, f"HTTP 403, server {h.get('server', '?')}"
    if 200 <= status < 300:
        return OK, ""
    return HTTP_ERROR, f"HTTP {status}"


# A saved ad can still point at a site after its reader was switched off.
# Check the host on every request, including redirects and photo downloads.
_HOSTS = {f"{name}.be": name for name in sources.NAMES}
_HOSTS.update({"immowebstatic.be": "immoweb", "notaire.be": "notaris", "d3bxv7ictuaqp8.cloudfront.net": "immoscoop"})


def _check_reader(request: httpx.Request) -> None:
    host = request.url.host.rstrip(".")
    for domain, name in _HOSTS.items():
        if host == domain or host.endswith("." + domain):
            sources.require_on((name,))
            request.headers["User-Agent"] = settings.agent()
            break


def property_client(timeout: float = 30, **options) -> httpx.Client:
    return httpx.Client(headers=HEADERS, follow_redirects=True, timeout=timeout,
                        event_hooks={"request": [_check_reader]}, **options)


class DirectTransport:
    name = "direct"

    def __init__(self, timeout: float = 30, trust_env: bool = True):
        self._client = property_client(timeout, trust_env=trust_env)  # http2 stays off: HTTP/1.1

    def fetch(self, url: str) -> FetchResult:
        try:
            r = self._client.get(url)
        except ConfigError as e:
            return FetchResult(url, self.name, NOT_CONFIGURED, detail=str(e))
        except httpx.ProxyError as e:
            return self._proxy_failed(url, e)
        except (httpx.ConnectError, httpx.ConnectTimeout) as e:
            return self._connect_failed(url, e)
        except httpx.TransportError as e:  # read timeouts, resets, protocol errors
            return FetchResult(url, self.name, CONNECTION_ERROR, detail=_err(e))
        outcome, detail = classify(r.status_code, r.headers, r.text)
        return FetchResult(url, self.name, outcome, r.status_code, detail, r.text)

    # A ProxyError comes from the environment's proxy.
    def _proxy_failed(self, url, e):
        return FetchResult(url, self.name, EGRESS_BLOCKED,
                           detail=f"this environment's proxy refused the connection: {_err(e)}")

    def _connect_failed(self, url, e):
        return FetchResult(url, self.name, CONNECTION_ERROR, detail=_err(e))

    def __repr__(self):
        return f"<{type(self).__name__}>"


def transport_from_env(env: Mapping[str, str] | None = None):
    """The way ``HOUSE_TRANSPORT`` names; with nothing set, the direct one. A way this program does not
    have is said, and nothing is fetched: it never takes another by itself."""
    env = os.environ if env is None else env
    kind = env.get("HOUSE_TRANSPORT", "direct").strip().lower()
    if kind == "direct":
        return DirectTransport()
    try:
        from house.transports import from_env
    except ModuleNotFoundError as e:
        if e.name != "house.transports":
            raise
        raise ConfigError(f"HOUSE_TRANSPORT={kind} asks for a way to fetch that this program does not have: "
                          "leave it out, or set it to direct") from None
    return from_env(kind, env)


def _err(e: Exception) -> str:
    return f"{type(e).__name__}: {e}"[:300]
