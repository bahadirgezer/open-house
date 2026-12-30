"""VAT amounts and the evidence required in an ad."""
import pytest

from house import vat


def said(kind="on_top", quote="btw", **over):
    return {"vat": kind, **vat.EMPTY, "quote": quote, **over}


@pytest.mark.parametrize("answer, box, comes", [
    (said(rate=21, part="whole"), 300_000, (63_000, False)),
    (said(rate=12, part="whole"), 250_000, (30_000, False)),
    (said(rate=6, part="whole"), 300_000, (18_000, False)),
    (said(rate=21, part="building", share=80), 300_000, (50_400, False)),
    (said(rate=21, part="building", land=60_000, building=240_000), 300_000, (50_400, False)),
    (said(rate=21, part="building", building=240_000), 300_000, (50_400, False)),
    (said(rate=21, part="building", land=60_000), 300_000, (50_400, False)),
    (said(rate=21, part="whole", total=363_000), 300_000, (63_000, False)),
    (said(part="unsaid", total=363_000), 300_000, (63_000, False)),
    (said(rate=21, part="building", total=350_400), 300_000, (50_400, False)),
    # The total also includes duties on the land. Use the building price.
    (said(rate=21, lower=6, part="building", land=60_000, building=240_000, total=357_600), 300_000, (50_400, False)),
    # A missing rate or taxable share gives an upper bound.
    (said(rate=21, part="building"), 300_000, (63_000, True)),
    (said(rate=21, part="unsaid"), 300_000, (63_000, True)),
    (said(rate=6, part="unsaid"), 300_000, (18_000, True)),
    (said(part="whole"), 300_000, (63_000, True)),
    (said(lower=6, part="whole"), 300_000, (63_000, True)),
    (said(part="building"), 300_000, (63_000, True)),
    (said(part="building", share=80), 300_000, (50_400, True)),
    (said(part="building", land=60_000, building=240_000), 300_000, (50_400, True)),
    # Ignore amounts inconsistent with the asking price.
    (said(rate=21, part="building", land=90_000, building=240_000), 300_000, (63_000, True)),
    (said(rate=21, part="building", building=390_000), 300_000, (63_000, True)),
    (said(rate=21, part="whole", total=410_000), 300_000, (63_000, False)),
    (said(rate=21, part="building", total=410_000), 300_000, (63_000, True)),
])
def test_what_comes_on_top_of_a_box(answer, box, comes):
    per_cent, most = vat.on_box(answer, box)
    assert (vat.euros(per_cent, box), most) == comes


@pytest.mark.parametrize("answer", [said("none"), said("in_price", rate=21), said("unsaid"), said("unsaid", lower=6, part="building", share=80)])
def test_nothing_comes_on_top_where_the_ad_does_not_say_so(answer):
    assert vat.on_box(answer, 300_000) is None


def test_no_sum_is_ever_above_the_full_rate_on_the_whole_price():
    amounts = (None, 1, 60_000, 240_000, 300_000, 363_000, 999_000)
    for rate in (None, *vat.RATES):
        for part in vat.PARTS:
            for land in amounts:
                for building in amounts:
                    for total in amounts:
                        for share in (None, 1, 80, 100):
                            per_cent, _ = vat.on_box(said(rate=rate, part=part, land=land, building=building, total=total, share=share), 300_000)
                            assert 0 < per_cent <= (rate or vat.FULL) + 0.001


def test_a_home_without_a_price_has_its_share_for_the_day_it_gets_one():
    assert vat.on_box(said(rate=21, part="whole"), None) == (21.0, False) and vat.on_box(said(part="building", land=60_000, building=240_000), None) == (21.0, True)


def test_the_euros_are_whole_and_rounded_as_the_site_rounds_them():
    assert [vat.euros(21.0, 345_950), vat.euros(21.0, 312_455), vat.euros(6.0, 312_425)] == [72_650, 65_616, 18_746]


FLAT = ("Nieuwbouwflat met terras. Grond: € 60.000,00. Constructiewaarde: € 240.000,75 (excl. btw).\nVerkoop onder 21 % btw; 6% mogelijk mits voorwaarden. "
        "Totaalprijs met 6% btw: € 318.000, met 21% btw: € 357.600,95.")
RIGHT = said(rate=21, lower=6, part="building", land=60_000, building=240_000, total=357_600, quote="Verkoop onder 21 % btw")


def test_an_answer_that_holds():
    assert vat.problems(RIGHT, FLAT, 300_000) == []
    assert vat.problems({**RIGHT, "building": 240_001, "total": 357_601}, FLAT, 300_000) == [], "rounded up from its cents"
    assert vat.problems(said("in_price", quote="Prix : 300.000 € TVAC"), "Studio neuf. Prix : 300.000 € TVAC", 300_000) == []
    assert vat.problems(said("in_price", quote="sold under VAT.\nIncluded in the price"), "New build, sold under VAT.\nIncluded in the price.", 300_000) == []


def test_all_of_the_price_needs_no_number_and_a_share_of_it_does():
    text = "Studio neuf. TVA de 21 % sur la totalité du prix."
    assert vat.problems(said(rate=21, part="whole", share=100, quote="TVA de 21 %"), text, 300_000) == []
    assert vat.on_box(said(rate=21, part="whole", share=100), 300_000) == (21.0, False)
    assert "the ad names no 100%" in " ".join(vat.problems(said(rate=21, part="building", share=100, quote="TVA de 21 %"), text, 300_000))


def test_how_an_ad_says_that_its_price_holds_the_vat_is_for_the_model_to_read():
    text = "Nieuwbouw. Actie tot eind januari: de bouwheer betaalt uw btw, en u niets meer dan de vraagprijs."
    assert vat.problems(said("in_price", quote="de bouwheer betaalt uw btw", total=300_000), text, 300_000) == []


@pytest.mark.parametrize("change, says", [
    ({"quote": "Sold under 21% VAT"}, "does not stand in the ad"),
    ({"quote": "Nieuwbouwflat met terras"}, "holds no word for VAT"),
    ({"rate": 12, "lower": None}, "the ad names no 12%"),
    ({"lower": 12}, "the ad names no 12%"),
    ({"rate": 6, "lower": 21}, "\"lower\" is a rate under \"rate\""),
    ({"share": 80}, "the ad names no 80%"),
    ({"building": 250_000}, 'the amount 250000 of "building" does not stand in the ad'),
    ({"land": 61_000}, 'the amount 61000 of "land" does not stand in the ad'),
    ({"total": 363_000}, 'the amount 363000 of "total" does not stand in the ad'),
    ({"total": 240_000}, "is not above the 300000 of the box"),
    ({"total": 318_000}, "318000 is no more than the price at the lower one"),
])
def test_what_is_not_believed(change, says):
    assert says in " ".join(vat.problems({**RIGHT, **change}, FLAT, 300_000))


@pytest.mark.parametrize("text, holds", [
    ("Verkoop onder btw (21%)", {21}), ("TVA à 6 %", {6}), ("sold at 12 per cent VAT", {12}), ("21 procent btw", {21}), ("21 % de TVA ou 6 % sous conditions", {21, 6}), ("btw (21 of 6%)", {21, 6}),
    ("VAT 21", {21}), ("12,5% registratierechten", {12.5}), ("€ 21.000 en 210 m²", set()), ("1.21% of it", {1.21}), ("btw-nummer BE 0123.456.789", set())])
def test_the_rates_a_text_names(text, holds):
    assert vat.per_cents(text) == holds


@pytest.mark.parametrize("text", ["prijs excl. BTW", "b.t.w. inbegrepen", "hors T.V.A.", "300.000 € HTVA", "prix TVAC", "honoraires TTC", "plus V.A.T.", "excluding value added tax", "btwtarief van 6%"])
def test_the_net_for_ads_that_name_vat_is_wide(text):
    assert vat.names(text)


@pytest.mark.parametrize("text", [None, "", "Registratierechten van 12%.", "A home with value-added potential.", "Privatieve tuin, rechtvaardige prijs"])
def test_an_ad_that_names_none_is_not_asked_about(text):
    assert not vat.names(text)


@pytest.mark.parametrize("quote", [
    "21% VAT included", "btw inbegrepen", "TVA comprise", "TVAC", "incl. btw", "TVA de 21 % comprise", "De btw van 21% is in de prijs inbegrepen",
    "VAT included, garage not included", "excl. kosten, incl. btw", "TVAC hors parking"])
def test_included_vat_cannot_be_added_again(quote):
    assert vat.problems(said(quote=quote), quote, 300_000)
    assert not vat.problems(said("in_price", quote=quote), quote, 300_000)


@pytest.mark.parametrize("quote", ["VAT not included", "btw niet inbegrepen", "TVA non comprise", "excl. btw", "Not including VAT", "Garage included, plus VAT"])
def test_vat_can_be_extra_even_when_something_else_is_included(quote):
    assert not vat.problems(said(quote=quote), quote, 300_000)


@pytest.mark.parametrize("quote", ["€ 300.000 excl. btw, € 363.000 incl. 21% btw", "300.000 € + 21 % de TVA, soit 363.000 € TVAC", "300.000 € HTVA / 363.000 € TVAC", "€300,000 + 21% VAT = €363,000 VAT included", "The price does not include 21% VAT"])
def test_an_ad_that_names_the_price_without_and_with_the_tax_says_that_it_comes_on_top(quote):
    assert not [w for w in vat.problems(said(quote=quote), quote, 300_000) if "holds the VAT" in w]


@pytest.mark.parametrize("quote", ["6% btw mogelijk mits voorwaarden", "6% VAT possible under conditions", "TVA 6% possible sous conditions", "VAT is charged at 21%, or 6% for eligible buyers"])
def test_a_conditional_six_per_cent_is_only_a_lower_rate(quote):
    assert vat.problems(said(quote=quote, rate=6), quote, 300_000)
    assert not vat.problems(said("unsaid", quote=quote, lower=6), quote, 300_000)


@pytest.mark.parametrize("text", ["6% VAT on the sale. Optional parking possible.", "Prijs excl. 6% btw, indeling nog mogelijk aan te passen", "Verkoop onder 6% btw. Aanpassingen zijn mogelijk."])
def test_the_condition_has_to_apply_to_the_rate(text):
    assert not vat.problems(said(quote=text, rate=6), text, 300_000)


def test_what_is_kept_of_an_answer():
    assert vat.row(RIGHT, FLAT, 300_000) == {"vat": "on_top", "rate": 21, "lower": 6, "part": "building", "per_cent": 16.8, "most": False, "quote": "Verkoop onder 21 % btw",
                                             "chars": len(FLAT), "edition": vat.EDITION, "box": 300_000}
    assert vat.row({**RIGHT, "quote": "verkoop  onder 21 % BTW"}, FLAT, 300_000)["quote"] == "Verkoop onder 21 % btw", "the ad's own words, as they stand there"
    none = vat.row(said("none", quote="btw"), FLAT, 300_000)
    assert (none["per_cent"], none["most"]) == (None, False)


def test_a_total_can_include_the_garage_the_same_ad_sells_on_top():
    text = "New flat. 21% VAT on the construction (60% of the price). The garage must be bought too, for €20,000. Total €357,800 including VAT and garage."
    answer = said(rate=21, quote="21% VAT", part="building", share=60, total=357_800)
    assert vat.problems(answer, text, 300_000) == []
    kept = vat.row(answer, text, 300_000)
    assert (kept["per_cent"], kept["most"]) == (12.6, False)
    assert 300_000 + vat.euros(kept["per_cent"], 300_000) + 20_000 == 357_800
    open_ = vat.row({**answer, "share": None}, text, 300_000)
    assert (open_["per_cent"], open_["most"]) == (21, True)
    other = "New flat. 21% VAT on the construction. Total €357,800 including VAT."
    for ad in (other, other + " Optional garage for €20,000.", other + " The price includes the compulsory garage (€20,000)."):
        assert vat.row({**answer, "share": None}, ad, 300_000)["per_cent"] == 19.266667
