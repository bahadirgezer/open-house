"""The searches beside Lena and Tom's (examples/searches/): they are read as the program reads a hunt, their results are of the wishes as they stand, and the page that sets the three side by side says what the judges said."""

import json

import pytest

from bench import example_hunt, example_table, examples
from house import hunts, judge, schema

HOMES, SEARCHES = examples.homes(), examples.searches()


def results(search: str) -> dict[str, dict]:
    return {f.stem: json.loads(f.read_text(encoding="utf-8")) for f in sorted((examples.EXAMPLES / "searches" / search / "results").glob("*.json"))}


@pytest.mark.parametrize("search", SEARCHES)
def test_the_run_can_read_the_hunt_as_the_site_sends_one(search):
    h, row = examples.hunt(search), next(r for r in example_hunt.searches() if r["folder"] == search)
    places = [{"id": p["id"], "name": p["name"], "limit_km": p["limitKm"], "added": p["added"], "points": p["points"]} for p in json.loads(row["hunt"]["places"])]
    read = hunts.from_row({"id": h.id, "name": h.name, "members": [{"id": m.id, "name": m.name, "for_them": True, "removed": False} for m in h.members],
                           "guidance": {"version": 1, "text": h.guidance}, "search": {"version": 1, "scope": row["search"]},
                           "numbers": {"stations": [], "ride_km": h.ride_km, "price_centre": h.price_centre, "price_per_km": h.price_per_km, "share": 100, "places": places, "places_version": 1, "alert_floor": h.alert_floor}})
    assert (read.id, read.name, read.people, read.places, read.guidance, read.alert_floor) == (h.id, h.name, h.people, h.places, h.guidance, h.alert_floor)
    assert row["hunt"]["push_share"] in (1, 3, 7, 100)
    assert all(p["key"] for place in json.loads(row["hunt"]["places"]) for p in place["points"]), "public stations and squares, and nobody's address"


def test_a_comment_on_the_first_line_is_for_whoever_edits_the_file_and_reaches_no_judge_and_no_page(tmp_path, monkeypatch):
    for search in SEARCHES:
        assert examples.wishes(search).startswith("# What ") and "<!--" not in examples.wishes(search)
    assert "<!--" not in json.dumps(example_hunt.searches())
    (tmp_path / "searches" / "robin").mkdir(parents=True)
    (tmp_path / "searches" / "robin" / "wishes.md").write_text("<!-- For whoever edits this. -->\n# What Robin is looking for\n", encoding="utf-8")
    monkeypatch.setattr(examples, "EXAMPLES", tmp_path)
    assert examples.wishes("robin") == "# What Robin is looking for\n"


@pytest.mark.parametrize("search", SEARCHES)
def test_every_home_has_a_verdict_of_the_wishes_as_they_stand(search):
    h, its = examples.hunt(search), results(search)
    counted = json.loads((examples.EXAMPLES / "look/hunt.json").read_text())["counted"]
    assert set(its) == {*HOMES, *(f"{n}.answered" for n in examples.said(search))}
    for name, r in its.items():
        home, answered = name.removesuffix(".answered"), name.endswith(".answered")
        assert r["home"] == HOMES[home].id
        read = json.loads((examples.EXAMPLES / "results" / f"{home}.json").read_text(encoding="utf-8"))["reading"]
        its_home = {**HOMES[home].state(), "id": r["home"], "reading": read, **(examples.said(search)[home] if answered else {})}
        # The saved answers predate settlement and the ads' forms. Look adds the same facts to every search.
        before = judge._without_form(judge.build_input(its_home, h, plain=True))
        assert r["input"] in [i.text for i in (before, judge._by_reading(its_home, before)) if i], name
        shown = json.loads(r["input"])
        if facts := counted.get(r["home"]):
            shown["home"].update(facts["home"])
            shown["settled"] = facts["settled"]
        assert judge.canonical(shown) in [i.text for i in judge.inputs(its_home, h)], name
        above = None
        for v in r["verdicts"]:
            problems = schema.check_verdict(v["verdict"], v["stage"], above)
            assert all(p.startswith("facts.parking_kind: is missing;") for p in problems), name
            above = v["verdict"]["tier"]


@pytest.mark.parametrize("search", SEARCHES)
def test_the_judges_of_a_search_are_the_same_for_every_home(search):
    """A verdict carries the version of its judges and the wishes. One in this repository may be another than the program makes of its judges' files now: an example in them has other words here."""
    judges = {(json.loads(r["input"])["v"], r["judge"]) for r in results(search).values()}
    assert len(judges) == len({kind for kind, _ in judges}), "one for each kind of input: with the photos, or from what was read of them"


def test_what_people_say_is_told_to_the_judges_of_that_home_with_their_name():
    told = json.loads(results("nele-and-wout")["09-house-with-garden.answered"]["input"])
    assert [(a["by"], a["thumb"]) for a in told["answers"]] == [("Nele", 1)] and [n["by"] for n in told["notes"]] == ["Wout"]
    before = json.loads(results("nele-and-wout")["09-house-with-garden"]["input"])
    assert before["answers"] == [] and "notes" not in before


def test_the_page_says_what_the_judges_said():
    text = example_table.README.read_text(encoding="utf-8")
    assert example_table.page(text) == text, "examples/README.md is old: run bench/example_table.py"


def test_the_home_named_under_the_wishes_shows_the_trade():
    lena, robin, nele = (example_table.verdict("10-too-far", s) for s in example_table.CALLED)
    says = f"It is {lena['tier']} {lena['score']} for Lena and Tom, {robin['tier']} {robin['score']} for Robin, and {nele['tier']} {nele['score']} for Nele and Wout."
    assert says in example_table.README.read_text(encoding="utf-8")


def test_the_searches_disagree_which_is_what_they_are_for():
    tiers = {n: [example_table.verdict(n, s)["tier"] for s in example_table.CALLED] for n in HOMES}
    assert sum(len(set(t)) > 1 for t in tiers.values()) >= 10 and any(len(set(t)) == 3 for t in tiers.values())
    assert all("opportunity" in [t[i] for t in tiers.values()] for i in range(3)), "and each finds a home"
