"""`house load`: one collect sent to the site (house/load.py), against the fake site."""

import dataclasses
import hashlib
import json
from pathlib import Path

from house import fetch, gone, run
from house.__main__ import main
from house.collect import collect
from house.config import Area, load as load_config
from house.listing import Listing
from house.site import Site
from house.sources.base import SourceError
from tests.fake_site import OWNER_HUNT, FakeSite
from tests.fx import Mailed
from tests.homes import T0, home, listing

NOW = T0 + 60_000


def new_id(key: str) -> str:
    return "p_" + hashlib.sha256(key.encode()).hexdigest()[:16]


def health(source="site-a", outcome="ok"):
    return {"source": source, "requests": 3, "results": 2, "seen": 2, "read": 1, "parse_failures": 0, "blocks": 0,
            "outcome": outcome, "detail": "", "fill": {}}


def collected(*listings, seen=None, out_of_scope=None, pages=None, healths=None, scope_version=None, mail=None):
    out = {"started": "2026-11-16T07:00:00Z", "finished": "2026-11-16T07:05:00Z", "listings": list(listings),
           "seen": [l["key"] for l in listings] if seen is None else seen,
           "row_hashes": {l["key"]: "r" + l["source_id"] for l in listings}, "out_of_scope": out_of_scope or {},
           "pages": pages or [], "health": [health()] if healths is None else healths}
    if scope_version is not None:      # the version of the hunt's search it read (house/__main__.py)
        out["scope_versions"] = {OWNER_HUNT: scope_version}
    if mail is not None:
        out["mail"] = mail
    return out


class World:
    def __init__(self, homes=(), tmp: Path | None = None):
        self.site = FakeSite(list(homes), now=lambda: NOW)
        for h in self.site.homes.values():   # each ad as the site holds it after it was loaded
            for l in h["listings"]:
                l.update(hash=Listing.from_dict(l["data"]).fingerprint(), row_hash="r" + l["data"]["source_id"])
        self.slept = []
        self.tmp = tmp

    def load(self, out: dict, *args, now: int = NOW) -> tuple[int, str]:
        path = self.tmp / "collect.json"
        path.write_text(json.dumps(out), encoding="utf-8")
        lines = []
        ctx = run.Ctx(out=self.tmp / "out", site=Site("https://house.test", "tok", transport=self.site.transport()),
                      now=lambda: now, sha=lambda: "abc1234", sleep=self.slept.append, say=lines.append)
        code = main(["load", str(path), *args], ctx)
        return code, "\n".join(lines)

    def batches(self):
        return [b for b in self.site.ingests() if b["run"].get("status") in (None, "running")]

    def listing_keys(self, home_id):
        return sorted(l["key"] for l in self.site.homes[home_id]["listings"])


AT_MODELSTRAAT = dict(postcode="2800", street="Modelstraat", number="5", lat=51.0270, lon=4.4800)


# ---------------------------------------------------------------- placing every listing

def test_a_listing_at_a_new_address_becomes_a_new_home(tmp_path):
    w = World([home(home_id="p_a", listings=[listing(source_id="1")])], tmp_path)
    ad = listing(source="site-b", source_id="X1", **AT_MODELSTRAAT)

    code, said = w.load(collected(ad))

    assert code == 0, said
    hid = new_id("site-b:X1")
    assert w.site.homes[hid]["property"]["street"] == "Modelstraat"
    assert w.listing_keys(hid) == ["site-b:X1"]
    assert [(e["property_id"], e["kind"]) for e in w.site.events] == [(hid, "new")]
    assert "1 new home" in said
    finished = [r for r in w.site.runs.values() if r["status"] == "done"]
    assert len(finished) == 1 and "1 new home" in finished[0]["summary"]


def test_a_new_ad_at_a_known_address_joins_that_home_without_touching_its_facts(tmp_path):
    w = World([home(home_id="p_a", listings=[listing(source_id="1")])], tmp_path)
    ad = listing(source="site-b", source_id="X2", price=430000)   # same address as p_a: the shared home's

    code, said = w.load(collected(ad))

    assert code == 0, said
    assert w.listing_keys("p_a") == ["site-a:1", "site-b:X2"]
    assert set(w.site.homes) == {"p_a"}
    assert w.site.homes["p_a"]["property"]["price"] == 445000          # another source's price is not this ad's to undo
    assert not any(b.get("properties") for b in w.batches())
    assert [(e["property_id"], e["kind"], e["new"]) for e in w.site.events] == [("p_a", "new", "430000")]


def test_two_new_ads_of_one_new_home_in_one_collect_are_one_home(tmp_path):
    w = World([], tmp_path)
    a = listing(source="site-a", source_id="7", **AT_MODELSTRAAT)
    b = listing(source="site-b", source_id="8", **AT_MODELSTRAAT)

    code, said = w.load(collected(a, b))

    assert code == 0, said
    assert list(w.site.homes) == [new_id("site-a:7")]
    assert w.listing_keys(new_id("site-a:7")) == ["site-a:7", "site-b:8"]


def test_a_second_home_at_an_address_takes_the_next_slot_and_is_asked_about(tmp_path):
    w = World([home(home_id="p_a", listings=[listing(source_id="1")])], tmp_path)
    other = listing(source="site-b", source_id="X3", price=890000)   # same door, another price

    code, said = w.load(collected(other))

    assert code == 0, said
    hid = new_id("site-b:X3")
    assert w.site.homes[hid]["property"]["address_slot"] == 1
    assert [{c["a"], c["b"]} for c in w.site.candidates] == [{"p_a", hid}]
    assert "1 pair to decide" in said


# ---------------------------------------------------------------- what is sent about known ads

def test_a_known_ad_sends_its_home_row_only_when_it_is_the_homes_only_ad(tmp_path):
    alone = home(home_id="p_a", listings=[listing(source_id="1")])
    shared = home(home_id="p_b", street="Modellaan", number="1", listings=[
        listing(source_id="2", street="Modellaan", number="1"),
        listing(source="site-b", source_id="3", street="Modellaan", number="1")])
    w = World([alone, shared], tmp_path)

    code, said = w.load(collected(listing(source_id="1"), listing(source_id="2", street="Modellaan", number="1")))

    assert code == 0, said
    sent = [p["id"] for b in w.batches() for p in b.get("properties", [])]
    assert sent == ["p_a"]
    assert w.site.events == []          # nothing changed: nothing to say


def test_events_say_only_what_changed(tmp_path):
    before = listing(source_id="1", price=445000)
    gone = listing(source_id="9", street="Kladstraat", number="20", price=300000)
    h1 = home(home_id="p_a", listings=[before])
    h2 = home(home_id="p_g", street="Kladstraat", number="20", listings=[gone])
    w = World([h1, h2], tmp_path)
    w.site.homes["p_g"]["listings"][0]["gone"] = True

    now_cheaper = listing(source_id="1", price=419000, status="under_option")
    back = listing(source_id="9", street="Kladstraat", number="20", price=300000)
    code, said = w.load(collected(now_cheaper, back))

    assert code == 0, said
    said_of = sorted((e["property_id"], e["kind"], e["old"], e["new"]) for e in w.site.events)
    assert said_of == [("p_a", "price", "445000", "419000"), ("p_a", "status", "for_sale", "under_option"),
                       ("p_g", "relisted", None, "300000")]


def test_a_new_text_or_new_photos_are_events_too(tmp_path):
    before = listing(source_id="1")
    w = World([home(home_id="p_a", listings=[before])], tmp_path)
    after = listing(source_id="1", n_photos=40,
                    description="Volledig gerenoveerd in 2025. Nieuwe badkamer. Zonnepanelen. Garage voor twee wagens.")

    code, said = w.load(collected(after))

    assert code == 0, said
    assert sorted(e["kind"] for e in w.site.events) == ["description", "photos"]


def test_the_first_text_of_an_ad_is_not_called_a_new_one(tmp_path):
    """An ad may be stored without its words, or with a dash for them. When they are read later, nobody rewrote it."""
    ads = {"mute": None, "dash": "-", "told": "Een ruim huis. Met een tuin."}
    w = World([home(home_id=f"p_{n}", street="Kladstraat", number=str(i), listings=[listing(source_id=n, street="Kladstraat", number=str(i), description=text)])
               for i, (n, text) in enumerate(ads.items(), 1)], tmp_path)
    full = "Volledig gerenoveerd in 2025. Nieuwe badkamer. Zonnepanelen."

    code, said = w.load(collected(*(listing(source_id=n, street="Kladstraat", number=str(i), description=full) for i, n in enumerate(ads, 1))), "--kind", "mac")

    assert code == 0, said
    assert [(e["property_id"], e["kind"], e["old"], e["new"]) for e in w.site.events] == [
        ("p_mute", "description", None, "first"), ("p_dash", "description", None, "first"), ("p_told", "description", None, None)]


# ---------------------------------------------------------------- batches

def test_batches_hold_at_most_48_rows_and_never_split_a_home(tmp_path):
    w = World([], tmp_path)
    ads = [listing(source_id=str(100 + n), street="Modelstraat", number=str(n + 1), lat=51.02 + n / 10_000, lon=4.48)
           for n in range(40)]

    code, said = w.load(collected(*ads))

    assert code == 0, said
    assert len(w.site.requests_of("POST")) == len(w.site.writes)   # the site refused no batch as too large
    batches = w.batches()
    assert all(sum(len(v) for v in b.values() if isinstance(v, list)) <= 48 for b in batches)
    for b in batches:   # every home with its listing and its event, in one batch
        homes = {p["id"] for p in b.get("properties", [])}
        assert homes == {l["property_id"] for l in b.get("listings", [])} == {e["property_id"] for e in b.get("events", [])}
    assert len(w.site.homes) == 40


def test_what_was_read_outside_the_search_health_and_failing_pages_are_sent(tmp_path):
    w = World([], tmp_path)
    page = {"source": "site-b", "url": "https://site-b.example/x", "outcome": "parse_error", "detail": "no data", "body": "aGk="}
    out = collected(listing(source_id="5", **AT_MODELSTRAAT), out_of_scope={"site-a:77": "r77", "site-a:78": "r78"},
                    pages=[page], healths=[health("site-a"), health("site-b", "parse_error")])

    code, said = w.load(out)

    assert code == 0, said
    assert w.site.skipped == {"site-a:77": "r77", "site-a:78": "r78"}
    assert sorted(h["source"] for _, h in w.site.health) == ["site-a", "site-b"]
    assert [p["url"] for _, p in w.site.pages] == ["https://site-b.example/x"]
    started = next(iter(w.site.runs.values()))
    assert started["kind"] == "normal"


def test_a_mac_pass_says_nothing_of_the_sources(tmp_path):
    """It only adds listings: health would make the site take it for a collecting run in which the
    other sources were silent."""
    w = World([], tmp_path)
    out = collected(listing(source="site-b", source_id="6", **AT_MODELSTRAAT), healths=[health("site-b")],
                    pages=[{"source": "site-b", "url": "u", "outcome": "parse_error", "detail": "", "body": "aGk="}],
                    scope_version=5)

    code, said = w.load(out, "--kind", "mac")

    assert code == 0, said
    assert w.site.health == [] and w.site.pages == []
    r = next(iter(w.site.runs.values()))
    assert r["kind"] == "mac" and r["hunts"] == [] and not any(run_id == r["id"] for run_id, _ in w.site.run_hunts), "no hunt's search said"


def test_the_run_says_which_version_of_the_search_it_collected_with(tmp_path):
    w = World([], tmp_path)

    code, said = w.load(collected(listing(source_id="5", **AT_MODELSTRAAT), scope_version=5))

    assert code == 0, said
    assert [(hunt, said.get("scope_version")) for (_, hunt), said in w.site.run_hunts.items()] == [(OWNER_HUNT, 5)]


def test_mail_read_in_the_collect_is_recorded_so_it_is_read_once(tmp_path):
    w = World([], tmp_path)
    mail = [{"id": "1794841784291004200", "source": "site-e", "outcome": "ok", "listings": 10}]

    code, said = w.load(collected(listing(source_id="5", **AT_MODELSTRAAT), mail=mail))

    assert code == 0, said
    assert [m["id"] for m in w.site.mail_seen] == ["1794841784291004200"]


# ---------------------------------------------------------------- the site saying no, or not answering

def test_a_refused_batch_is_sent_again_one_home_at_a_time(tmp_path):
    w = World([], tmp_path)
    good = listing(source_id="11", **AT_MODELSTRAAT)
    bad = listing(source_id="12", street="Voorbeeldlaan", number="9", postcode="2820", lat=250.0, lon=4.48)   # off the globe

    code, said = w.load(collected(good, bad))

    assert code == 1
    assert new_id("site-a:11") in w.site.homes and new_id("site-a:12") not in w.site.homes
    assert "REFUSED" in said and new_id("site-a:12") in said
    r = next(iter(w.site.runs.values()))
    assert r["status"] == "done" and "1 refused" in r["summary"]


def test_an_ad_an_answer_keeps_in_its_home_is_said(tmp_path):
    w = World([home(home_id="p_a", listings=[listing(source_id="1")]),
               home(home_id="p_b", street="Modellaan", number="1",
                    listings=[listing(source="site-b", source_id="2", street="Modellaan", number="1")])], tmp_path)
    w.site.hold_listings["site-b:2"] = "an answer says where this ad belongs"

    code, said = w.load(collected(listing(source="site-b", source_id="2", street="Modellaan", number="1", price=1)))

    assert code == 0, said
    assert "held" in said and "site-b:2" in said
    assert w.listing_keys("p_b") == ["site-b:2"]


def test_a_site_that_is_busy_is_asked_again_after_a_wait(tmp_path):
    w = World([], tmp_path)
    w.site.fail_ingests = 2

    code, said = w.load(collected(listing(source_id="5", **AT_MODELSTRAAT)))

    assert code == 0, said
    assert w.slept[:2] == [2, 5]
    assert new_id("site-a:5") in w.site.homes


def test_another_run_holding_the_lease_stops_it_before_anything_is_sent(tmp_path):
    w = World([], tmp_path)
    w.site.runs["r_other"] = {"id": "r_other", "status": "running", "lease_until": NOW + 600_000, "started": NOW - 1}

    code, said = w.load(collected(listing(source_id="5", **AT_MODELSTRAAT)))

    assert code == 1
    assert [path for path, _ in w.site.requests_of("POST")] == ["/api/run/start"]   # not one batch tried
    assert "r_other" in said


def test_dry_says_what_it_would_send_and_sends_nothing(tmp_path):
    w = World([], tmp_path)

    code, said = w.load(collected(listing(source_id="5", **AT_MODELSTRAAT)), "--dry")

    assert code == 0
    assert w.site.writes == []
    assert "1 new home" in said and "nothing sent" in said
    plan = json.loads((tmp_path / "collect.json.plan.json").read_text())
    assert len(plan["batches"]) == 1


def test_it_prints_no_address(tmp_path):
    w = World([], tmp_path)

    _, said = w.load(collected(listing(source_id="5", **AT_MODELSTRAAT)))

    assert "Modelstraat" not in said


# ---------------------------------------------------------------- gone

def _counts(out, missed, gone=None):
    out.update(missed=missed, gone=gone or {})
    return out


def _two_homes(tmp_path, missed_b=2):
    a = listing(source_id="1")
    b = listing(source="site-b", source_id="B2", **AT_MODELSTRAAT)
    w = World([home(home_id="p_a", listings=[a]), home(home_id="p_b", listings=[b], **{**AT_MODELSTRAAT, "number": "5"})], tmp_path)
    w.site.homes["p_b"]["listings"][0]["missed_runs"] = missed_b
    return w


def test_missed_runs_go_with_their_home_and_a_gone_ad_with_its_event(tmp_path):
    w = _two_homes(tmp_path)
    code, said = w.load(_counts(collected(seen=[]), {"site-a:1": 1, "site-b:B2": 3}, {"site-b:B2": "missing"}))

    assert code == 0, said
    rows = sorted((r for b in w.batches() for r in b.get("missed", [])), key=lambda r: r["key"])
    assert rows == [{"key": "site-a:1", "property_id": "p_a", "missed_runs": 1},
                    {"key": "site-b:B2", "property_id": "p_b", "missed_runs": 3, "gone": "missing"}]
    assert [(e["property_id"], e["listing_key"], e["kind"], e["new"]) for e in w.site.events] == [
        ("p_b", "site-b:B2", "gone", "missing")]
    assert w.site.homes["p_b"]["property"]["status"] == "gone"        # its one ad is gone
    assert w.site.homes["p_a"]["property"]["status"] == "for_sale"
    assert "2 ads absent from their search, 1 gone" in said


def test_a_home_is_gone_only_when_every_ad_of_it_is(tmp_path):
    two = home(home_id="p_t", listings=[listing(source_id="1"), listing(source="site-b", source_id="V1")])
    w = World([two], tmp_path)
    for ad in w.site.homes["p_t"]["listings"]:
        ad["missed_runs"] = 2
    code, said = w.load(_counts(collected(seen=[]), {"site-a:1": 3}, {"site-a:1": "sold"}))
    assert code == 0 and w.site.homes["p_t"]["property"]["status"] == "for_sale", said
    code, said = w.load(_counts(collected(seen=[]), {"site-b:V1": 3}, {"site-b:V1": "missing"}), now=NOW + 3_600_000)
    assert code == 0 and w.site.homes["p_t"]["property"]["status"] == "gone", said


def test_an_ad_read_in_full_carries_its_own_count_and_is_not_sent_twice(tmp_path):
    w = _two_homes(tmp_path)
    code, said = w.load(_counts(collected(listing(source_id="1")), {"site-a:1": 0}))
    assert code == 0, said
    assert [r for b in w.batches() for r in b.get("missed", [])] == []
    sent = [l for b in w.batches() for l in b.get("listings", [])]
    assert [(l["key"], l["missed_runs"], l["gone"]) for l in sent] == [("site-a:1", 0, False)]


def test_no_count_is_sent_for_an_ad_the_site_does_not_hold_or_holds_as_gone(tmp_path):
    w = _two_homes(tmp_path)
    w.site.homes["p_b"]["listings"][0]["gone"] = True
    code, said = w.load(_counts(collected(seen=[]), {"site-a:404": 1, "site-b:B2": 4}))
    assert code == 0, said
    assert [r for b in w.batches() for r in b.get("missed", [])] == []


def test_gone_is_never_sent_of_an_ad_no_run_missed(tmp_path):
    w = _two_homes(tmp_path)
    code, said = w.load(_counts(collected(seen=[]), {"site-b:B2": 0}, {"site-b:B2": "missing"}))
    assert code == 0, said
    assert [r for b in w.batches() for r in b.get("missed", [])] == [{"key": "site-b:B2", "property_id": "p_b", "missed_runs": 0}]
    assert w.site.events == [] and w.site.homes["p_b"]["property"]["status"] == "for_sale"


def test_an_ad_its_search_shows_under_option_goes_with_its_event_and_takes_its_home_along(tmp_path):
    two = home(home_id="p_t", listings=[listing(source_id="1"), listing(source="site-b", source_id="V1")])
    w = World([two], tmp_path)
    w.site.homes["p_t"]["listings"][0]["missed_runs"] = 2
    out = {**collected(seen=["site-a:1"]), "missed": {"site-a:1": 0}, "gone": {}, "options": ["site-a:1", "site-a:404"]}
    code, said = w.load(out)
    assert code == 0, said
    assert [r for b in w.batches() for r in b.get("missed", [])] == [{"key": "site-a:1", "property_id": "p_t", "missed_runs": 0, "status": "under_option"}]
    assert [(e["listing_key"], e["kind"], e["old"], e["new"]) for e in w.site.events] == [("site-a:1", "status", "for_sale", "under_option")]
    assert w.site.homes["p_t"]["property"]["status"] == "under_option" and "1 ad under option by its search" in said
    code, said = w.load({**collected(seen=["site-a:1"]), "missed": {}, "gone": {}, "options": ["site-a:1"]}, now=NOW + 3_600_000)
    assert code == 0 and len(w.site.events) == 1, "said once"


def test_an_option_said_of_an_ad_with_no_count_to_send_sends_the_count_it_has(tmp_path):
    w = _two_homes(tmp_path, missed_b=0)
    code, said = w.load({**collected(seen=["site-b:B2"]), "missed": {}, "gone": {}, "options": ["site-b:B2"]})
    assert code == 0, said
    assert [r for b in w.batches() for r in b.get("missed", [])] == [{"key": "site-b:B2", "property_id": "p_b", "missed_runs": 0, "status": "under_option"}]
    assert w.site.homes["p_b"]["property"]["status"] == "under_option"


def test_a_gone_ad_read_again_is_relisted_and_its_home_is_for_sale_again(tmp_path):
    two = home(home_id="p_t", status="gone", listings=[listing(source_id="1"), listing(source="site-b", source_id="V1")])
    w = World([two], tmp_path)
    for ad in w.site.homes["p_t"]["listings"]:
        ad.update(gone=True, missed_runs=3)
    code, said = w.load(collected(listing(source="site-b", source_id="V1")))
    assert code == 0, said
    assert [(e["kind"], e["listing_key"]) for e in w.site.events] == [("relisted", "site-b:V1")]
    assert w.site.homes["p_t"]["property"]["status"] == "for_sale"


class Emptied:
    """A site whose search is read to the end and shows nothing, and whose pages say the ad is not there."""

    def search(self, cfg, get):
        get.covered |= gone.cells(cfg)
        return []

    def detail(self, stub, get):
        raise SourceError(fetch.GONE, "404")


def test_a_mailed_ad_goes_with_its_homes_others_and_a_later_mail_brings_the_home_back(tmp_path, monkeypatch):
    """Whole rounds, from what the site holds through the collect to the load."""
    monkeypatch.setattr(gone, "UNCOUNTED", ("mailed",))
    ads = [listing(source_id="1"), listing(source="mailed", source_id="MK40A"), listing(source="mailed", source_id="MK99Z")]
    w = World([home(home_id="p_t", listings=ads[:2]), home(home_id="p_mail", number="14", listings=ads[2:])], tmp_path)
    w.site.homes["p_t"]["listings"][0]["missed_runs"] = 2
    cfg = dataclasses.replace(load_config("config/search.example.toml"), sources=("site-a", "mailed"),
                              areas=(Area("2800", "mechelen"),))
    mails = [tmp_path / "none new", tmp_path / "one new"]
    for folder in mails:
        folder.mkdir()
    (mails[1] / "m1.txt").write_text("MK40A\n", encoding="utf-8")

    def a_run(folder, now):
        held = Site("https://house.test", "tok", transport=w.site.transport()).listings().data
        out = collect(cfg, None, {}, sources={"site-a": Emptied(), "mailed": Mailed}, held=held, mail_dir=folder, sleep=lambda s: None)
        before = len(w.site.events)
        code, text = w.load(out, now=now)
        assert code == 0, text
        return ({i: h["property"]["status"] for i, h in w.site.homes.items()},
                [(e["listing_key"], e["kind"], e["new"]) for e in w.site.events[before:] if e["kind"] in ("gone", "relisted")])

    assert a_run(mails[0], NOW) == ({"p_t": "gone", "p_mail": "for_sale"}, [("mailed:MK40A", "gone", "others"), ("site-a:1", "gone", "missing")])
    assert a_run(mails[0], NOW + 3_600_000) == ({"p_t": "gone", "p_mail": "for_sale"}, [])
    status, events = a_run(mails[1], NOW + 7_200_000)
    assert status["p_t"] == "for_sale" and [e[:2] for e in events] == [("mailed:MK40A", "relisted")]
    assert a_run(mails[0], NOW + 10_800_000) == ({"p_t": "for_sale", "p_mail": "for_sale"}, [])      # mailed after the others went: it stays


def test_counts_ride_in_batches_of_at_most_48_rows(tmp_path):
    homes = [home(home_id=f"p_{n:03}", street="Modelstraat", number=str(n + 1), lat=51.02 + n / 10_000,
                  listings=[listing(source_id=str(500 + n), street="Modelstraat", number=str(n + 1))]) for n in range(100)]
    w = World(homes, tmp_path)
    code, said = w.load(_counts(collected(seen=[]), {f"site-a:{500 + n}": 1 for n in range(100)}))
    assert code == 0, said
    sizes = [sum(len(v) for k, v in b.items() if isinstance(v, list)) for b in w.batches()]
    assert max(sizes) <= 48 and sum(len(b.get("missed", [])) for b in w.batches()) == 100
