"""What of a home's facts to count on where its ads contradict themselves or each other (house/settle.py, house/words.py). Every home and every
sentence is made up, in the ways ads have of saying it."""
import pytest

from house import parking, words
from house.judge import ENERGY_SCALES
from house.settle import settle

FL, BR = ENERGY_SCALES["flanders"], ENERGY_SCALES["brussels"]


def ad(source="site-a", gone=False, key=None, **data):
    return {"source": source, "key": key or f"{source}:1", "gone": gone, "price": data.get("price"), "data": data}


def of(*ads, scale=FL, **home):
    return settle({"id": "p", **home}, list(ads), scale)


def test_an_ad_on_its_site_beats_one_that_was_taken_off_it():
    s = of(ad(epc_label="D", epc_kwh=174), ad("site-b", gone=True, epc_label="C", epc_kwh=118), scale=BR)
    assert (s["facts"]["epc_label"], s["facts"]["epc_kwh"]) == ("D", 174)
    assert s["settled"] == ["old ads: 1 of its ads was taken off its site. Where it says otherwise, count on the ads still there."] and not s["material"]
    assert of(ad(gone=True, epc_label="C"))["facts"]["epc_label"] == "C", "once none is on its site, the last one speaks"
    s = of(ad(price=272_000), ad("site-e", detail="mail", price=259_000, bedrooms=2))
    assert s["facts"]["price"] == 272_000 and s["settled"] == [], "an alert mail says what was asked that day"
    assert of(ad("site-e", detail="mail", price=259_000))["facts"]["price"] == 259_000


def test_a_failed_pattern_keeps_the_price_box_and_the_other_ads_words(monkeypatch, capsys):
    read = parking.mentions

    def mentions(text):
        if text == "Unreadable":
            raise ValueError("bad amount")
        return read(text)

    monkeypatch.setattr(parking, "mentions", mentions)
    s = of(ad(price=310_000, description="Unreadable"), ad("site-b", description="Mandatory garage at €22,000."))
    assert s["facts"]["price"] == 332_000
    assert [line.split(": ")[0] for line in capsys.readouterr().err.splitlines()] == ["site-a:1"]


def test_a_non_text_description_does_not_hide_another_ads_price(capsys):
    s = of(ad(price=315_000, description=["Flat"]), ad("site-b", description="The parking space at €21,000 is not optional."))
    assert s["facts"]["price"] == 336_000
    assert [line.split(": ")[0] for line in capsys.readouterr().err.splitlines()] == ["site-a:1"]


def test_both_texts_say_c_and_a_form_says_a_so_the_label_is_c():
    s = of(ad(epc_label="A", epc_kwh=14, description="Flat op de tweede verdieping. EPC C."), ad("site-c", epc_label="C", description="Verwarming op gas, EPC-label C"))
    assert (s["facts"]["epc_label"], s["facts"].get("epc_kwh")) == ("C", None)
    assert s["settled"] == ["energy label: C, in the text; Site A's form says A.", "energy use: not known. Site A's form says 14 kWh/m², which does not go with label C."] and s["material"]


def test_two_texts_that_differ_are_both_told_where_no_form_gives_the_fact():
    said = of(ad(description="Flat with 2 bedrooms."), ad("site-b", description="Flat with 3 bedrooms."))
    assert said["facts"]["bedrooms"] == {"site-a": 2, "site-b": 3}
    assert of(ad(description="Flat with 2 bedrooms."), ad("site-b", description="Flat with 2 bedrooms."))["facts"]["bedrooms"] == 2
    one_site = of(ad(key="k1", description="Flat with 2 bedrooms."), ad(key="k2", description="Flat with 3 bedrooms."))
    assert one_site["facts"]["bedrooms"] == {"k1": 2, "k2": 3}


def test_the_price_is_the_box_and_what_must_be_bought_with_the_home():
    s = of(ad(price=312_000, description="Price: €338,000, with the mandatory parking space and cellar (+ €26,000)."))
    assert (s["facts"]["price"], s["alone"]) == (338_000, 312_000) and s["material"]
    assert s["settled"] == ["price: €338,000 to pay. The home is €312,000, in the price box. With it must be bought: the place for a car for €26,000."], "the text's sum says nothing else"
    s = of(ad(price=287_000, description="The garage must be bought too, for €28.000"), ad("site-b", price=315_000))
    assert (s["facts"]["price"], s["alone"]) == (315_000, 287_000), "one site's box holds the garage, the other's does not"
    assert s["settled"] == ["price: €315,000 to pay. The home is €287,000, in the price box. With it must be bought: the place for a car for €28,000."]
    s = of(ad(price=250_000, description="Furniture: obligatory flat fee of €7,900 on top of the price. A cellar must be bought for €5,000."))
    assert s["facts"]["price"] == 262_900 and s["settled"] == ["price: €262,900 to pay. The home is €250,000, in the price box. With it must be bought: the cellar or store room for €5,000 and the furniture for €7,900."]
    may = of(ad(price=287_000, garage_box=1, description="Garage optioneel te koop voor € 28.000."))
    assert (may["facts"]["price"], may["material"]) == (287_000, False), "one he may leave: the judge hears of it, and it weighs nothing"
    held = of(ad(price=310_000, description="A garage and a cellar are in the price (€290,000 for the flat and the cellar, €20,000 for the garage)."))
    assert (held["facts"]["price"], held["alone"], held["settled"]) == (310_000, 310_000, []), "the box holds it already"


def test_of_two_boxes_the_lowest_and_a_guide_price_nothing_explains_is_told_beside_it():
    s = of(ad(price=274_000, description="Richtprijs: €291.000 Garagebox: €32.000"), ad("site-b", price=274_000))
    assert s["facts"]["price"] == 274_000
    assert s["settled"][0] == "price: €274,000, in the price box. The text names €291,000."
    two = of(ad(price=318_000), ad("site-b", price=311_000))
    assert two["facts"]["price"] == 311_000 and two["settled"] == ["price: €311,000, the lowest it is offered for, on Site B; €318,000 on Site A."]
    confirmed = of(ad(price=318_000, description="Vraagprijs: €318.000"), ad("site-b", price=311_000))
    assert confirmed["settled"] == two["settled"], "the text repeats the higher asking price"
    old = of(ad(price=274_000, description="Vraagprijs: €291.000"), ad("site-b", price=274_000, description="Vraagprijs: €274.000"))
    assert old["settled"] == [], "one ad's text names the box's price: the other's is from before a cut"


def test_a_price_box_with_a_typing_error_is_not_the_lowest_price():
    s = of(ad(price=236_000), ad("site-b", price=324_000, description="Vraagprijs: € 324.000."))
    assert s["facts"]["price"] == 324_000 and s["material"]
    assert s["settled"] == ["price: €324,000. Site A's form says €236,000, which is taken for a typing error: more than a fifth under an amount that a text names, while no text names it."]
    for ads, asked in (((ad(price=236_000, description="Nu voor 236 000 euro!"), ad("site-b", price=324_000, description="Vraagprijs: € 324.000.")), 236_000),      # a text stands by it
                       ((ad(price=236_000), ad("site-b", price=324_000, description="Ruime flat.")), 236_000),                                                      # no text says which
                       ((ad(price=289_000), ad("site-b", price=324_000, description="Vraagprijs: € 324.000.")), 289_000),                                            # a cut, and an ad not brought up to date
                       ((ad(price=236_000), ad("site-b", gone=True, price=324_000, description="Vraagprijs: € 324.000.")), 236_000)):                                # the other is off its site
        assert of(*ads)["facts"]["price"] == asked, ads
    held = of(ad(price=31_200), ad("site-b", price=338_000, description="Prijs: € 338.000, garage in the price (€312,000 for the flat, €26,000 for the garage)."))
    assert (held["facts"]["price"], held["alone"]) == (338_000, 338_000), "what the box of the price that counts holds is not added, whatever the slip says"


def test_a_renovation_and_this_year_as_the_building_year():
    s = of(ad(build_year=2026, condition="AS_NEW", description="Volledig gerenoveerde flat op wandelafstand van het station."))
    assert "build_year" not in s["facts"] and s["settled"] == ["building year: not known. Site A's form says 2026, but the text speaks of a renovation: that is its year, and the building is older."]
    s = of(ad(build_year=2027, description="A fully renovated town house dating from 1911."))
    assert s["facts"]["build_year"] == 1911 and s["settled"] == ["building year: 1911, in the text; Site A's form says 2027, the year of its renovation."]
    assert of(ad(build_year=2026, condition="Nieuwbouw", description="Nieuwbouwappartement, klaar in 2026."))["facts"]["build_year"] == 2026, "a new home is as new as its form says"
    assert of(ad(epc_label="E", epc_kwh=38_640, description="Energy consumption: 420 kWh/m²"))["settled"] == ["energy use: 420 kWh/m², in the text; Site A's form says 38,640, which can be no use a m²."]
    old = of(ad(build_year=1899), ad("site-c", build_year=1875))
    assert old["facts"]["build_year"] == 1899 and not old["material"], "two sites' own marks for an old building"


def test_the_year_of_a_renovated_house_is_the_building_s():
    assert words.of("A fully renovated town house dating from 1911.")["build_year"]["is"] == 1911
    assert words.of("A fully renovated town house dating from 1911.")["renovated"]["is"] is None
    both = words.of("This town house was built in 1911 and fully renovated in 2024.")
    assert (both["build_year"]["is"], both["renovated"]["is"]) == (1911, 2024)


def test_a_number_or_a_letter_of_the_words_and_what_goes_with_it():
    assert of(ad(epc_label="C", epc_kwh=121, description="EPC: D- (205 kWh/m²)"), scale=BR)["facts"]["epc_kwh"] == 205
    s = of(ad(epc_label="E", epc_kwh=226, description="PEB E+"), scale=BR)
    assert s["facts"]["epc_label"] == "E+" and not s["settled"], "the exact letter is no other one"
    s = of(ad(epc_label="B", epc_kwh=140), ad("site-b", epc_label="C", epc_kwh=140))
    assert s["facts"]["epc_label"] == "B" and s["settled"] == ["energy label: B, which goes with its energy use; Site B's form says C."]
    s = of(ad(epc_label="D", epc_kwh=41))
    assert (s["facts"]["epc_label"], s["facts"]["epc_kwh"], s["settled"]) == ("D", 41, []), "a form that contradicts itself, and no word on it: nothing here says which"
    assert of(ad(epc_label="C"), ad("site-b", epc_label="F"))["facts"]["epc_label"] == {"site-a": "C", "site-b": "F"}, "still two answers: open, each with who gives it"


def test_a_form_whose_own_value_stands_in_the_text_is_not_contradicted():
    """The form agrees with one of the values that the text names."""
    assert of(ad(epc_label="B", epc_kwh=92, description="Every flat here will have EPC A or B."))["settled"] == []
    assert of(ad(epc_label="B", description="PEB A- tot B+"))["settled"] == []
    assert of(ad(epc_label="E", epc_kwh=239, description="PEB F: 239 kWh/m²"), scale=BR)["facts"]["epc_label"] == "E", "a letter that does not go with its own number"
    assert of(ad(epc_label="D", description="La nouvelle toiture permettra d'obtenir un PEB C."))["facts"]["epc_label"] == "D"
    assert of(ad(epc_label="B", epc_kwh=127, description="EPC rating: B (127)"))["settled"] == []
    s = of(ad(bedrooms=2, description="Two-bedroom flats and a single three-bedroom penthouse."))
    assert s["facts"]["bedrooms"] == 2 and s["settled"] == []
    assert of(ad(bedrooms=2, description="By the permit: 3 bedrooms. As it stands: 2 bedrooms."))["settled"] == []
    assert of(ad(epc_label="E", epc_kwh=216, description="PEB B : : 216 kwh/an"), scale=BR)["settled"] == []
    assert of(ad(epc_label="E", epc_kwh=210, description="PEB E: 18,420 kWh/year"), scale=BR)["facts"]["epc_kwh"] == 210
    assert of(ad(epc_label="E", epc_kwh=231, description="Oud EPC: D (vervallen in 2024)"), scale=BR)["settled"] == []
    assert of(ad(type="house", bedrooms=5, description="Ground floor: 1-bedroom flat."))["settled"] == []
    assert of(ad(epc_label="C", epc_kwh=129, description="EPB: D (183 Kwh - 29 Co2)"), scale=BR)["facts"]["epc_kwh"] == 183
    assert of(ad(living_m2=52, description="An apartment of 55 m² with a terrace. Surface habitable: 41 m²"))["settled"] == []
    assert of(ad(living_m2=112, description="Een bewoonbare oppervlakte van 91,6 m² (inclusief garage)"))["settled"] == []


def test_bedrooms_and_size_go_by_the_words_but_not_of_an_ad_that_sells_several_homes():
    s = of(ad(bedrooms=2, living_m2=97, description="1-slaapkamerappartement aan een plein, met een bewoonbare oppervlakte van 81 m²."))
    assert (s["facts"]["bedrooms"], s["facts"]["living_m2"]) == (1, 81)
    assert s["settled"] == ["bedrooms: 1, in the text; Site A's form says 2.", "living area: 81 m², in the text; Site A's form says 97 m²."]
    many = of(ad(bedrooms=2, price=295_000, description="Nog 4 appartementen beschikbaar.\nPenthouse met 3 slaapkamers.\nPrijs: € 465.000"))
    assert many["facts"]["bedrooms"] == 2 and many["facts"]["price"] == 295_000
    assert many["settled"] == ["several homes: this ad sells more than one. The facts here are this home's; what the text says of the others is not."]
    assert of(ad(living_m2=90), ad("site-b", living_m2=92))["facts"]["living_m2"] == 90, "rounded two ways"
    assert of(ad(living_m2=84), ad("site-b", living_m2=96))["facts"]["living_m2"] == {"site-a": 84, "site-b": 96}


def test_bedrooms_that_stand_in_a_list_of_rooms():
    """The words name two bedrooms only by their numbers, and the form says 1."""
    for text in ("Indeling: slaapkamer 1 (12 m²), slaapkamer 2 (9 m²) en badkamer.", "- slaapkamer 1: 12 m²\n- slaapkamer 2: 9 m²", "Chambre 1 (12 m²) et chambre 2 (9 m²).", "Bedroom 1: 12 m², bedroom 2: 9 m².",
                 "Eerste verdieping: 1ste slaapkamer (12 m²), 2de slaapkamer (9 m²)."):
        s = of(ad(bedrooms=1, description=text))
        assert s["facts"]["bedrooms"] == 2 and s["settled"] == ["bedrooms: 2, in the text; Site A's form says 1."], text
    for form, text in ((3, "Slaapkamer 1 (12 m²), slaapkamer 2 (9 m²)."), (2, "Slaapkamer 1 (12 m²), slaapkamer 2 (9 m²). Mogelijkheid tot slaapkamer 3."), (1, "Slaapkamer 1 (14 m²), zolder om te vormen tot slaapkamer 2, mogelijk met dakraam."),
                       (1, "Slaapkamer 4 m² en berging 2 m²."), (1, "Slaapkamer 3 x 4, badkamer 2 x 2."), (1, "De 2de slaapkamer werd bij de leefruimte gevoegd.")):
        s = of(ad(bedrooms=form, description=text))
        assert s["facts"]["bedrooms"] == form and s["settled"] == [], (form, text, s)


def test_what_is_no_contradiction_is_not_told():
    s = of(ad(street="Voorbeeldstraat 9 bus 1", number="101", condition="GOOD"), ad("site-c", street="Voorbeeldstr.", number="9", condition="Goede staat"), street="Voorbeeldstraat", number="9", box="1")
    assert [s["facts"][k] for k in ("street", "number", "box", "condition")] == ["Voorbeeldstraat", "9", "1", "GOOD"] and s["settled"] == []


def test_a_place_at_a_price_of_its_own_and_none_at_all():
    s = of(ad(parking_indoor=1, description="Mogelijkheid tot aankoop van een ondergrondse staanplaats: € 24.000."))
    assert s["facts"]["parking_indoor"] == 1 and s["settled"] == ["parking: a place inside at a price of its own, €24,000, in the text; the forms only count it."] and not s["material"]
    s = of(ad(garage_box=1, description="No garage."))
    assert "garage_box" not in s["facts"] and s["material"]


def test_the_worse_of_two_official_figures():
    s = of(ad(flood_g="A", renovation_obligation=False), ad("site-b", flood_g="C", renovation_obligation=True))
    assert s["facts"]["flood_g"] == "C" and s["facts"]["renovation_obligation"] is True
    s = of(ad(condition="GOOD"), ad("site-b", condition="TO_RENOVATE"))
    assert s["facts"]["condition"] == "TO_RENOVATE" and s["settled"][0].startswith("state: TO_RENOVATE,")


@pytest.mark.parametrize("text, name, value", [
    ("EPC: D- Energieverbruik: 198 kWh/m²/jaar", "epc_label", "D-"), ("PEB classe énergétique : E", "epc_label", "E"), ("Het gunstige EPC-label B houdt de kosten laag", "epc_label", "B"),
    ("Energy consumption: 437 kWh/(m²", "epc_kwh", 437), ("Bouwjaar: 1968 Nieuwe ramen (2025)", "build_year", 1968), ("dans un immeuble datant de 1961", "build_year", 1961),
    ("Dit 2-slaapkamerappartement ligt aan een park", "bedrooms", 2), ("Voici une maison de 2 chambres", "bedrooms", 2), ("Bewoonbare oppervlakte: 46 m²", "living_m2", 46)])
def test_what_the_words_say(text, name, value):
    assert words.of(text)[name]["is"] == value


@pytest.mark.parametrize("text, name", [
    ("P-score A, G-score A", "epc_label"), ("EPC A tot B", "epc_label"), ("Renovatieverplichting: te renoveren tot EPC D", "epc_label"), ("Na renovatie is een label A mogelijk", "epc_label"),
    ("Double-glazed windows dating from 2007", "build_year"), ("Upstairs: one bedroom and a shower room", "bedrooms"), ("A light living area of approximately 23 m²", "living_m2"),
    ("Prijs grond : € 148.300", "price"), ("Uitzicht op de tuin van de buren", "garden"), (None, "price"), ("", "garden")])
def test_what_the_words_do_not_say_of_this_home(text, name):
    assert name not in words.of(text)


def test_a_zero_in_a_box_and_ordinary_sentences():
    """A zero in a box must not stop a run, and an ordinary sentence must not be read as another thing."""
    for bad in (0, "88", True, None, "", [], -5, float("nan")):
        s = of(ad(living_m2=bad, bedrooms=bad, epc_kwh=bad, price=bad, build_year=bad, epc_label="?", description="1-slaapkamerappartement. Bewoonbare oppervlakte: 88 m². EPC C (150 kWh/m²). Bouwjaar: 1975"))
        assert s["facts"]["living_m2"] == 88 and s["facts"]["bedrooms"] == 1
    s = of(ad(epc_label="G", epc_kwh=365, description="Score of (EPB): 148 kWh/m² a year"), scale=BR)
    assert s["facts"].get("epc_label") is None and s["facts"]["epc_kwh"] == 148 and s["settled"][0].startswith("energy label: not known.")
    assert of(ad(epc_label="G", epc_kwh=365, description="(PEB): C- (148 kWh/m²)"), scale=BR)["facts"]["epc_label"] == "C-"
    quiet = [(dict(build_year=1975), "Appartement met keuken uit 2019."), (dict(epc_label="C"), "Warmtepomp met energielabel A++"), (dict(epc_kwh=210, epc_label="C"), "EPC gemene delen: 120 kWh/m²"),
             (dict(epc_label="D"), "EPC G (before renovation works)"), (dict(living_m2=105), "Bewoonbare oppervlakte gelijkvloers: 75 m². Verdieping: 30 m²."),
             (dict(bedrooms=3), "Maison avec 2 chambres et une troisième sous les toits"), (dict(parking_outdoor=1), "Geen garage."),
             (dict(build_year=2025, condition="FIRST_TIME_USED"), "Nieuwbouwappartement. De straat werd in 2024 vernieuwd.")]
    for form, text in quiet:
        s = of(ad(description=text, **form))
        assert not s["material"] and all(s["facts"].get(k) == v for k, v in form.items()), (text, s)
    s = of(ad(build_year=1955, description="Volledig gerenoveerd in 2016."), ad("site-e", build_year=1955, description="The residence was built in 2016."))
    assert s["facts"]["build_year"] == 1955, "one text calls it the building's year, the other the renovation's"
    assert of(ad(build_year=1900, description="Built in 2008."))["material"], "a later year weighs as an earlier one does"
    assert of(ad(description="Built in 1975."))["settled"] == ["building year: 1975, in the text."], "what only the words say is told, so the page has it too"


def test_a_home_that_cannot_be_settled_is_told_as_before(monkeypatch):
    from house import judge
    from tests.test_hunt_judge import OWNERS
    from tests.test_judge import home, listing
    h = home(listings=[listing()])
    before = judge.build_input(h, OWNERS, plain=True)
    monkeypatch.setattr(judge, "settle_facts", lambda *a: 1 / 0)
    assert judge.build_input(h, OWNERS).hash == before.hash and [i.hash for i in judge.inputs(h, OWNERS)] == [before.hash]


def test_nobody_can_make_the_reader_crawl():
    import time
    began = time.time()
    for bit in ("EPC " * 9_000, "appartement met " * 5_000, "garage parking " * 5_000, "renovatie 2020 " * 5_000, "bewoonbare oppervlakte " * 4_000, "a" * 60_000, "1.234.567 " * 6_000):
        words.of(bit)
        settle({"id": "p"}, [ad(description=bit)], FL)
    assert time.time() - began < 20


def test_the_judges_before_keep_their_verdicts_and_their_files_are_kept_word_for_word():
    from house import judge
    from house.hunts import Hunt
    from tests.homes import OWNERS
    guidance = "Ground floor.\n"
    then = judge.standing(guidance)
    assert then == {"judges": ["5877e965a24f", "dfc7867cfff7", "e9fd060d012c", "925ccf2d053a", "935de0d65372", "3a9adbacf59e"],
                    "readings": ["dfc7867cfff7", "925ccf2d053a", "3a9adbacf59e"],
                    "screens": ["99c9c9f2e04a", "60bafe8c4e1b", "e76252d7dcbb"]}
    now = judge.judge_version(guidance)
    assert now not in then["judges"] and judge.reading_version(guidance) not in then["judges"] and judge.screen_version(guidance) not in then["screens"]
    assert isinstance(OWNERS, Hunt)
    home = lambda i, **v: {"id": i, "status": "for_sale", "postcode": "2800", "lat": 51.0400, "lon": 4.4700, "type": "apartment", "price": 300_000, "bedrooms": 2, "living_m2": 90,
                           "verdict": {"stage": "assess", "tier": "maybe", "score": 70, "judge_version": then["judges"][0], "input_hash": "x", **v}}
    rows = [home("old"), home("read", judge_version=then["judges"][1]), home("older", judge_version="000000000000"), home("left", stage="screen", tier="no", judge_version=then["screens"][0])]
    q = judge.queue(rows, OWNERS, now, 90, screens=(judge.screen_version(guidance), *then["screens"]), also=(judge.reading_version(guidance), *then["judges"]))
    assert judge.photo_judged(rows, judge.reading_version(guidance), tuple(then["readings"])) == {"old", "older"}, "a home judged from its reading by the judge before is not judged from it again"
    assert [i for i, _ in q.now] == ["older"] and sorted(q.check) == ["left", "old", "read"], "read to see whether its input changed, and judged only then"
    assert [i for i, _ in judge.queue(rows, OWNERS, now, 90, screens=(judge.screen_version(guidance),), also=()).now][:2] != ["older"], "without it every one of them goes back"
