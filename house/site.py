"""The site, as the run calls it, in contract 2: every read and write of a hunt names it.

Every call returns an Answer whose `outcome` says what happened: the site said yes, another run
holds the lease (409), the batch lost a race and is to be sent again (409 with `again`), the site
refused what was sent and said why (400, 413), the token was not accepted (401), there is no such
thing (404), the site broke (5xx), or the connection died. None of them is an exception that
hides which.

A yes to a batch may still list things under `held`: a merge that was not made, or an ad left in
the home it is in, because an answer of somebody's stands over it. That is not a refusal: everything else
of the batch is stored. `Answer.held` gives them, each with its `reason`.

Its address is `site` in config/my.toml, or HOUSE_SITE. The token comes from HOUSE_TOKEN. When it is not set no Authorization header is sent at all: in
the cloud a network secret adds it after the request leaves the run. The token is never printed,
logged or written, and is kept out of this object's repr.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Any, Mapping

import httpx

from house import settings
from house.fetch import USER_AGENT

CONTRACT = 2
PHOTO_KEYS = 25                    # ads a read of their photos asks about: the site takes 25

OK = "ok"
BUSY = "busy"                      # 409: another run holds the lease, or this run already ended
AGAIN = "again"                    # 409 with `again`: nothing of the batch is stored; sent again it is judged on what is so then
REFUSED = "refused"                # 400 or 413: the site refused what was sent, and said why
UNAUTHORIZED = "unauthorized"      # 401: no token, or the wrong one
NOT_FOUND = "not_found"            # 404
SERVER_ERROR = "server_error"      # 5xx
CONNECTION_ERROR = "connection_error"  # DNS, refused, reset, timeout, TLS
HTTP_ERROR = "http_error"          # any other answer, or one that is not JSON


@dataclass
class Answer:
    outcome: str
    status: int | None = None
    data: Any = field(default=None, repr=False)
    detail: str = ""

    @property
    def ok(self) -> bool:
        return self.outcome == OK

    @property
    def held(self) -> list:
        """What of a stored batch was not done because an answer of somebody's stands over it."""
        held = self.data.get("held") if self.ok and isinstance(self.data, dict) else None
        return held if isinstance(held, list) else []

    def __str__(self) -> str:
        code = f" (HTTP {self.status})" if self.status else ""
        return f"{self.outcome}{code}: {self.detail}" if self.detail else f"{self.outcome}{code}"


class Site:
    def __init__(self, base: str, token: str | None = None, transport: httpx.BaseTransport | None = None,
                 timeout: float = 30):
        self.base = base.rstrip("/")
        headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        self.has_token = bool(token)
        self._client = httpx.Client(base_url=self.base, headers=headers, transport=transport, timeout=timeout)

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None, transport: httpx.BaseTransport | None = None) -> Site:
        env = os.environ if env is None else env
        return cls(env.get("HOUSE_SITE") or settings.read().site or "", env.get("HOUSE_TOKEN") or None, transport=transport,
                   timeout=float(env.get("HOUSE_SITE_TIMEOUT") or 30))

    def __repr__(self) -> str:
        return f"<Site {self.base} token={'set' if self.has_token else 'not set'}>"

    # ------------------------------------------------------------ the calls

    def start(self, head: dict, lease_minutes: int) -> Answer:
        """Take the lease, or renew it: the same run id again renews. `head` is run.lease_head's: the
        run, and each hunt's versions (`hunts`). With it goes what config/my.toml says of the buyer, by
        which the site counts the VAT of a new home."""
        return self._call("POST", "/api/run/start", body={**head, "contract": CONTRACT, "lease_minutes": lease_minutes, "only_home": settings.read().only_home})

    def meta(self) -> Answer:
        return self._call("GET", "/api/state", params={"kind": "meta"})

    def hunts(self) -> Answer:
        """Every hunt the key may read, oldest first, each as kind=hunts gives it: its members, its
        guidance, its search and its numbers. house/hunts.py reads them."""
        return self._pages("/api/state", {"kind": "hunts"})

    def skipped(self) -> Answer:
        """Rows read once and found outside every search, every page of them: `key`, `row_hash`."""
        return self._pages("/api/state", {"kind": "skipped"})

    def mail(self) -> Answer:
        """The alert mails already read, newest first: `id`."""
        a = self._call("GET", "/api/state", params={"kind": "mail"})
        return Answer(OK, a.status, a.data.get("rows", [])) if a.ok and isinstance(a.data, dict) else a

    def properties(self) -> Answer:
        """Every home, every page of them; `data` is the list of rows."""
        return self._pages("/api/state", {"kind": "properties"})

    def listings(self) -> Answer:
        """Every listing: its key, the home it belongs to, its hashes and its EPC certificate number."""
        return self._pages("/api/state", {"kind": "listings"})

    def candidates(self) -> Answer:
        """Pairs that may be one home, with what was decided about each ("same", "different" or None)."""
        return self._pages("/api/state", {"kind": "candidates"})

    def actions(self) -> Answer:
        """Everything done on the site, oldest first."""
        return self._pages("/api/actions", {})

    def _pages(self, path: str, params: dict) -> Answer:
        rows: list = []
        after = None
        while True:
            a = self._call("GET", path, params=params if after is None else {**params, "after": after})
            if not a.ok:
                return a
            rows += a.data.get("rows", [])
            after = a.data.get("next")
            if not after:
                return Answer(OK, a.status, rows)

    def home(self, property_id: str, hunt: str, reading: bool = False) -> Answer:
        """One home, for its judge in one hunt: that hunt's verdict, answers and notes. With `reading`, what was read once
        from its photos too (`at`, `ads`, `reading`), or null; a site from before it says nothing of it."""
        return self._call("GET", "/api/state", params={"kind": "home", "id": property_id, "hunt": hunt, **({"reading": "1"} if reading else {})})

    def answers(self, hunt: str) -> Answer:
        """A hunt's answers that stand, one a home, every page of them: `property_id`, `answer` (`id`,
        `at`, `thumb`, `reason`, `because`, `verdict_id`, `by`) and the `verdict` it was given on (`id`,
        `stage`, `tier`, `score`, `judge_version`, `input_hash`), or null. For `house eval`."""
        return self._pages("/api/state", {"kind": "answers", "hunt": hunt})

    def judged_input(self, input_hash: str) -> Answer:
        """A judge's input exactly as the site stores it under its hash: `hash`, `json`, `at`."""
        return self._call("GET", "/api/state", params={"kind": "input", "hash": input_hash})

    def places(self) -> Answer:
        """Every home that may be looked up (with coordinates, not merged away, not gone), every page of
        them: `property_id`, `lat`, `lon`, `type`, `has_number`, and of its place `looked_up_at` (or null:
        never), `error`, the point it was read at (`read_lat`, `read_lon`) and its `precision`."""
        rows: list = []
        after = None
        while True:
            a = self._call("GET", "/api/state", params={"kind": "places"} if after is None else {"kind": "places", "after": after})
            if not a.ok:
                return a
            rows += a.data.get("rows", [])
            after = a.data.get("next")
            if not after:
                return Answer(OK, a.status, rows)

    def photos(self, keys: list[str]) -> Answer:
        """Each of these ads' photos, its first 40 in its order, with what the site holds of each: `key`,
        `photos` (each `url`, `print` and `error`, the two null when nothing is held). PHOTO_KEYS ads a
        request; an ad the site does not have is left out."""
        rows: list = []
        a = Answer(OK, 200, [])
        for i in range(0, len(keys), PHOTO_KEYS):
            a = self._call("GET", "/api/state", params={"kind": "photos", "key": keys[i:i + PHOTO_KEYS]})
            if not a.ok:
                return a
            rows += a.data.get("rows", []) if isinstance(a.data, dict) else []
        return Answer(OK, a.status, rows)

    def sun_to_do(self, version: int, only: str | None = None, region: str | None = None) -> Answer:
        """The homes whose sun is to be worked out by the sums of this number, the best 500 first (`rows`), and how many there are
        (`waiting`). `only`: that home, whatever its state. `region`: the homes of `be-vl` or `be-bru` alone."""
        return self._call("GET", "/api/state", params={"kind": "sun", "version": version, **({"id": only} if only else {}),
                                                       **({"region": region} if region else {})})

    def suns(self, run_id: str, rows: list[dict], rescore: bool | str = False) -> Answer:
        """A batch of homes worked out, under the run that holds the lease. `rescore`: a few scores that no longer stand are made anew
        too, from the first home (True) or after the one it names, which the answer gives as `next` while there are more."""
        return self._call("POST", "/api/sun", body={"contract": CONTRACT, "run": run_id, "rows": rows, **({"rescore": rescore} if rescore else {})})

    def readings_to_do(self, reader: str, most: int) -> Answer:
        """The homes whose photos are to be read room by room, the best `most` first (`rows`: each home with its ads, and the prints of the photos of the
        reading it has), and how many there are (`waiting`). `reader`: the edition of the reading; a home read by another is read again."""
        return self._call("GET", "/api/state", params={"kind": "readings", "reader": reader, "most": most})

    def readings(self, run_id: str, rows: list[dict]) -> Answer:
        """The rooms of some homes as their photos were read, a row a home, under the run that holds the lease. `stale` names those whose photos are not all
        in their ads any more: they are not stored, the others are."""
        return self._call("POST", "/api/readings", body={"contract": CONTRACT, "run": run_id, "rows": rows})

    def rooms_to_do(self, version: int, reader: str, most: int) -> Answer:
        """The homes whose rooms are to be read from their photos, the best `most` first (`rows`: each home with its ads and its sun row), and
        how many there are (`waiting`). `version`: of the sums its sides are from; `reader`: a home read by another is read again."""
        return self._call("GET", "/api/state", params={"kind": "rooms", "version": version, "reader": reader, "most": most})

    def rooms(self, run_id: str, rows: list[dict]) -> Answer:
        """What the readers said of some homes' rooms, a row a home, under the run that holds the lease."""
        return self._call("POST", "/api/rooms", body={"contract": CONTRACT, "run": run_id, "rows": rows})

    def ingest(self, batch: dict) -> Answer:
        return self._call("POST", "/api/ingest", body={"contract": CONTRACT, **batch})

    def finish(self, run: dict, status: str, summary: str, finished: int, reports: list | None = None) -> Answer:
        """End the run as done or failed: that lets the lease go. Its report of each hunt it judged (`reports`)
        goes in the same batch; refused by a message that names them, the run ends again without
        them, so a report never keeps its end from landing. Any other answer is the caller's, as before."""
        if status not in ("done", "failed"):
            raise ValueError(f"a run finishes as done or failed, not {status!r}")
        end = {"run": {**run, "status": status, "finished": finished, "summary": summary}}
        if reports:
            a = self.ingest({**end, "reports": reports})
            if a.outcome != REFUSED or "reports" not in (a.detail or ""):
                return a
        return self.ingest(end)

    # ------------------------------------------------------------ the wire

    def _call(self, method: str, path: str, params: dict | None = None, body: dict | None = None) -> Answer:
        if not self.base:
            return Answer(CONNECTION_ERROR, detail='no address: name your site in config/my.toml, site = "https://…"')
        try:
            r = self._client.request(method, path, params=params, json=body)
        except httpx.TransportError as e:
            return Answer(CONNECTION_ERROR, None, None, f"{type(e).__name__}: {e}"[:300])
        try:
            data = r.json()
        except ValueError:
            data = None
        said = data.get("error") if isinstance(data, dict) and isinstance(data.get("error"), str) else ""
        if r.status_code == 409 and isinstance(data, dict) and data.get("again") is True:
            return Answer(AGAIN, 409, data, said or "nothing of it is stored: send it again")
        if r.status_code == 409:
            holder = data.get("run") if isinstance(data, dict) else None
            who = f" ({holder['id']})" if isinstance(holder, dict) and holder.get("id") else ""
            return Answer(BUSY, 409, data, (said or "another run holds the lease") + who)
        if r.status_code in (400, 413):
            return Answer(REFUSED, r.status_code, data, said or f"HTTP {r.status_code}")
        if r.status_code == 401:
            return Answer(UNAUTHORIZED, 401, data, said or "HTTP 401")
        if r.status_code == 404:
            return Answer(NOT_FOUND, 404, data, said or "HTTP 404")
        if r.status_code >= 500:
            return Answer(SERVER_ERROR, r.status_code, data, said or f"HTTP {r.status_code}")
        if not 200 <= r.status_code < 300:
            return Answer(HTTP_ERROR, r.status_code, data, said or f"HTTP {r.status_code}")
        if data is None:
            return Answer(HTTP_ERROR, r.status_code, None, f"HTTP {r.status_code}, but the answer is not JSON")
        return Answer(OK, r.status_code, data)
