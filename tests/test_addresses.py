"""`python -m house addresses`: each home's address is looked up in the official register and
its id is stored on the home."""

from house import addresses
from house.__main__ import main
from house.identity import address_key, address_parts
from house.registers import FOUND, NOT_FOUND, UNREACHABLE, Official
from house.run import Ctx
from house.site import Site
from tests.fake_site import FakeSite
from tests.homes import WHERE, T0, home, listing


def KEY(home: dict) -> str:
    """A home's address key, as the site has it."""
    p = home["property"]
    return address_key(p["postcode"], *address_parts(p["street"], p["number"], p["box"]))


def a_home(home_id, street, number, box=None, **over):
    facts = dict(postcode="2800", street=street, number=number, box=box, type="apartment" if box else "house")
    facts.update(over)
    return home(home_id=home_id, listings=[listing(source_id=home_id, **facts)], **facts)


REGISTER = {("Modelstraat", "26", "0504"): "be-vl:7000001", ("Kladstraat", "42", None): "be-vl:700101"}


BUILDINGS: dict = {}        # (street, number) -> the point of a building whose flats the register numbers otherwise
pins: list = []


def register(asked, unreachable=(), moved_postcode=False, point=(None, None)):
    def building(postcode, street, number, box, near=None):
        asked.append((postcode, street, number, box))
        pins.append(near)
        if street in unreachable:
            return Official(UNREACHABLE)
        found = REGISTER.get((street, number, box))
        if (street, number) in BUILDINGS and not found:
            return Official(FOUND, None, street, number, box, postcode=postcode, lat=BUILDINGS[street, number][0], lon=BUILDINGS[street, number][1])
        true_postcode = "2801" if street == "Kladstraat" and moved_postcode else postcode
        return (Official(FOUND, found, street, number, box, postcode=true_postcode, lat=point[0], lon=point[1]) if found
                else Official(NOT_FOUND))
    return building


def world(homes, tmp_path, monkeypatch, **register_args):
    site = FakeSite(homes, now=lambda: T0 + 60_000)
    said, asked = [], []
    monkeypatch.setattr(addresses, "building", register(asked, **register_args))
    ctx = Ctx(tmp_path / "out", Site("https://site.test", "tok", transport=site.transport()), now=lambda: T0 + 60_000,
              sha=lambda: "abc1234", say=said.append, sleep=lambda seconds: None)
    return site, ctx, said, asked


def stored(site):
    return {i: h["property"].get("address_id") for i, h in site.homes.items()}


def three():
    return [a_home("p_flat", "Modelstraat 26", "0504"), a_home("p_house", "Kladstraat", "42"), a_home("p_new", "Nieuwbouwlaan", "1", "0101")]


def test_without_apply_it_asks_the_register_and_stores_nothing(tmp_path, monkeypatch):
    site, ctx, said, asked = world(three(), tmp_path, monkeypatch)
    assert main(["addresses"], ctx=ctx) == 0
    assert site.writes == []
    assert ("2800", "Modelstraat", "26", "0504") in asked, "asked in parts, as the address is, not as the portal wrote it"
    text = "\n".join(said)
    assert "2 found" in text and "1 not in the register" in text and "nothing sent" in text


def test_apply_stores_the_id_on_each_home_that_was_found_and_only_those(tmp_path, monkeypatch):
    site, ctx, said, _ = world(three(), tmp_path, monkeypatch)
    assert main(["addresses", "--apply"], ctx=ctx) == 0
    assert stored(site) == {"p_flat": "be-vl:7000001", "p_house": "be-vl:700101", "p_new": None}
    run = list(site.runs.values())[0]
    assert (run["kind"], run["status"]) == ("mac", "done") and "2" in run["summary"]


def test_only_the_id_is_sent_and_nothing_else_about_the_home(tmp_path, monkeypatch):
    homes = three()
    homes[1]["property"]["status"] = "gone"
    site, ctx, _, _ = world(homes, tmp_path, monkeypatch)
    assert main(["addresses", "--apply"], ctx=ctx) == 0
    bodies = site.ingests()
    assert not any("properties" in b for b in bodies), "no property row: that would set its status and move its clock"
    sent = [r for b in bodies for r in b.get("register_ids", [])]
    assert sorted(sent, key=lambda r: r["property_id"]) == [{"property_id": "p_flat", "address_id": "be-vl:7000001"},
                                                             {"property_id": "p_house", "address_id": "be-vl:700101"}]
    assert site.homes["p_house"]["property"]["status"] == "gone"


def test_the_register_is_told_where_the_listing_s_pin_is(tmp_path, monkeypatch):
    pins.clear()
    site, ctx, _, _ = world(three(), tmp_path, monkeypatch)
    assert main(["addresses"], ctx=ctx) == 0
    assert pins and all(p == (WHERE["lat"], WHERE["lon"]) for p in pins)


def test_a_home_that_has_its_id_and_its_point_or_was_merged_away_is_not_asked_about_again(tmp_path, monkeypatch):
    homes = three()
    homes[0]["property"].update(address_id="be-vl:7000001", register_checked=KEY(homes[0]))
    homes[1]["property"]["merged_into"] = "p_flat"
    site, ctx, said, asked = world(homes, tmp_path, monkeypatch)
    assert main(["addresses", "--apply"], ctx=ctx) == 0
    assert [a[1] for a in asked] == ["Nieuwbouwlaan"] and site.writes == []


def test_a_register_that_does_not_answer_is_said_and_is_not_not_found(tmp_path, monkeypatch):
    site, ctx, said, _ = world(three(), tmp_path, monkeypatch, unreachable=("Kladstraat",))
    assert main(["addresses", "--apply"], ctx=ctx) == 0
    assert stored(site)["p_house"] is None
    text = "\n".join(said)
    assert "1 found" in text and "1 the register did not answer" in text and "1 not in the register" in text


def test_two_homes_at_one_register_address_are_a_question_and_the_rest_still_lands(tmp_path, monkeypatch):
    # The register knows what the text did not: both rows are Modelstraat 26 bus 0504.
    homes = three() + [a_home("p_twin", "Modelstraat", "26", "0504")]
    homes[0]["property"].update(street="Modelstr. 26", number="0504")       # spelled so that the key did not match
    monkeypatch.setitem(REGISTER, ("Modelstr.", "26", "0504"), "be-vl:7000001")
    site, ctx, said, _ = world(homes, tmp_path, monkeypatch, point=(51.0263841, 4.4671952))
    assert main(["addresses", "--apply"], ctx=ctx) == 0
    ids = stored(site)
    assert [ids["p_flat"], ids["p_twin"]].count("be-vl:7000001") == 1 and ids["p_house"] == "be-vl:700101"
    sent = [c for body in site.ingests() for c in body.get("candidates", [])]
    assert len(sent) == 1 and {sent[0]["a"], sent[0]["b"]} == {"p_flat", "p_twin"} and sent[0]["reason"] == "same register address"
    assert "1 to decide" in "\n".join(said)
    at = {i: (site.homes[i]["property"]["lat"], site.homes[i]["property"]["lon"], site.homes[i]["property"].get("placed_key")) for i in ("p_flat", "p_twin")}
    assert all(v[:2] == (51.0263841, 4.4671952) and v[2] for v in at.values()), "both stand at the register's point, the one without the id too"


def test_the_register_s_postcode_is_said_and_never_stored(tmp_path, monkeypatch):
    # Stored, it would re-key the home, and the portals' own spelling of it would get in as a second home.
    site, ctx, said, _ = world(three(), tmp_path, monkeypatch, moved_postcode=True)
    assert main(["addresses", "--apply"], ctx=ctx) == 0
    assert site.homes["p_house"]["property"]["postcode"] == "2800"
    assert not any("postcode" in r for b in site.ingests() for r in b.get("register_ids", []))
    assert "2801" in "\n".join(said)


def test_a_home_merged_away_meanwhile_is_skipped_and_the_rest_still_lands(tmp_path, monkeypatch):
    site, ctx, said, _ = world(three(), tmp_path, monkeypatch)
    site.merge_before_ingest = ("p_flat", "p_house")           # another run merges it between the read and the write
    assert main(["addresses", "--apply"], ctx=ctx) == 0
    assert stored(site)["p_house"] == "be-vl:700101" and stored(site)["p_flat"] is None
    assert "1 not stored" in "\n".join(said)


def test_apply_sends_the_ids_25_a_batch(tmp_path, monkeypatch):
    # The site scans every home for each batch, so sending one id at a time repeats the whole scan.
    homes = [a_home(f"p_{i:02d}", "Teststraat", str(i)) for i in range(1, 31)]
    for i in range(1, 31):
        monkeypatch.setitem(REGISTER, ("Teststraat", str(i), None), f"be-vl:{i}")
    site, ctx, said, _ = world(homes, tmp_path, monkeypatch)

    assert main(["addresses", "--apply"], ctx=ctx) == 0

    assert [len(b["register_ids"]) for b in site.ingests() if b.get("register_ids")] == [25, 5]
    assert all(h["property"]["address_id"] == f"be-vl:{int(i[2:])}" for i, h in site.homes.items())


def test_a_home_stands_where_the_register_puts_its_address_whatever_its_pin_was(tmp_path, monkeypatch):
    homes = three()
    homes[0]["property"]["lat"] = homes[0]["property"]["lon"] = None        # read from an alert mail: no pin
    site, ctx, _, _ = world(homes, tmp_path, monkeypatch, point=(51.0263841, 4.4671952))
    assert main(["addresses", "--apply"], ctx=ctx) == 0
    sent = {r["property_id"]: r for b in site.ingests() for r in b.get("register_ids", [])}
    assert sent["p_flat"] == {"property_id": "p_flat", "address_id": "be-vl:7000001", "lat": 51.0263841, "lon": 4.4671952}
    assert sent["p_house"] == {"property_id": "p_house", "address_id": "be-vl:700101", "lat": 51.0263841, "lon": 4.4671952}
    flat, house = site.homes["p_flat"]["property"], site.homes["p_house"]["property"]
    assert (flat["lat"], flat["lon"]) == (51.0263841, 4.4671952)
    assert (house["lat"], house["lon"]) == (51.0263841, 4.4671952)


def test_a_home_whose_building_alone_is_in_the_register_is_placed_there_by_hand_too(tmp_path, monkeypatch):
    monkeypatch.setitem(BUILDINGS, ("Nieuwbouwlaan", "1"), (51.0150, 4.4690))
    homes = three()
    homes[2]["property"]["register_checked"] = KEY(homes[2])          # asked when only the flat's own number would do
    site, ctx, said, _ = world(homes, tmp_path, monkeypatch)
    assert main(["addresses"], ctx=ctx) == 0 and site.writes == []
    assert main(["addresses", "--apply"], ctx=ctx) == 0
    p = site.homes["p_new"]["property"]
    assert (p["lat"], p["lon"], p["placed_key"], p.get("address_id")) == (51.0150, 4.4690, KEY(homes[2]), None)
    assert "1 by their building alone" in "\n".join(said) and "1 placed at their building" in "\n".join(said)
