"""The short verdicts that the chat sends back for a card."""

import json
import os
import re
import shutil
import subprocess
import sys
from itertools import product
from pathlib import Path

import pytest

MCP = Path(__file__).resolve().parents[1] / "mcp"
sys.path.insert(0, str(MCP / "src"))
from open_house import card, talk  # noqa: E402

NO = {"home": "Mechelen flat", "score": 24, "why": "Over your limit", "detail": "Parking required"}
YES = {"home": "Astoria, Queens", "score": 92, "why": "Cats allowed", "detail": "No broker fee"}
MAYBE = {"home": "Schaarbeek flat", "score": 56, "why": "Garage required", "detail": "Price on request", "question": "How much does the garage cost?"}
THREE = [{"home": "Top-floor flat", "score": 18, "why": "No balcony, terrace or garden"},
         {"home": "Station flat", "score": 88, "why": "A 9 m² terrace"},
         {"home": "Garage flat", "score": 56, "why": "Garage required, price not listed", "question": MAYBE["question"]}]


def shown(*homes):
    back = card.show({"homes": list(homes)})
    assert back["isError"] is False, back["content"]
    return back["structuredContent"]["homes"]


def refused(asked, change):
    back = card.show(asked)
    assert back["isError"] is True and "structuredContent" not in back
    text = back["content"][0]["text"]
    assert change in text and "private" not in text


@pytest.mark.parametrize("asked", [None, [], {}, {"homes": []}, {"homes": NO}, {"homes": THREE + [YES]}, {"homes": [NO], "ad": "private"}])
def test_one_list_of_one_to_three(asked):
    refused(asked, "homes")


@pytest.mark.parametrize("home", [None, 42, "private", [], {**YES, "address": "private"}, {**NO, "verdict": "Opportunity"}])
def test_only_the_fields_of_a_home(home):
    refused({"homes": [home]}, "home")


@pytest.mark.parametrize("score", [-1, 101, 75.5, True, False, "0", None])
def test_a_score_is_a_whole_number_out_of_a_hundred(score):
    refused({"homes": [{**NO, "score": score}]}, "score")


def test_only_a_single_maybe_needs_a_question():
    for score in (0, 39, 75, 100):
        one = {**YES, "score": score}
        assert shown({**one, "question": "private"}) == [one]
    for score in (40, 74):
        one = {**NO, "score": score}
        refused({"homes": [one]}, "question")
        assert shown({**MAYBE, "score": score})[0]["question"] == MAYBE["question"]
    assert shown(*THREE) == THREE
    assert shown(YES, MAYBE) == [{k: v for k, v in h.items() if k != "detail"} for h in (YES, MAYBE)]


def test_the_names_tell_the_homes_apart():
    refused({"homes": [YES, {**NO, "home": "  ASTORIA,  queens "}]}, "distinct")
    refused({"homes": [YES, dict(NO, home="Astoria, \u200f Queens")]}, "distinct")
    assert shown({"home": "Tuinhuis", "score": 0, "why": "Reistijd < 30 min"})[0]["why"] == "Reistijd < 30 min"


@pytest.mark.parametrize("key, aim", [("home", 32), ("why", 42), ("detail", 56), ("question", 100)])
def test_the_lengths_are_aims_and_every_word_is_plain_text(key, aim):
    for value in (None, 8, [], "", " \n\t ", "\u200f", "<script>private</script>", "<img src=private>", "[private](here)",
                  "me@example.org", "https://example.org", "\x1b[2Jprivate"):
        refused({"homes": [{**MAYBE, key: value}]}, key)
    for text in ("**2 bedrooms**", "🏡" * (3 * aim + 1), "Mortgage @6.5%"):
        one = {**MAYBE, key: text}
        assert shown(one) == [one]


PRICE = {"name": "asking price", "amount": 599000}
REPAIRS = {"name": "Garage repairs", "amount": 18600, "unsure": True, "parts": 3}
BILL = {"currency": "CAD", "per": "once", "limit": 610000, "items": [PRICE, REPAIRS]}
TORONTO = {"home": "Toronto condo", "score": 56, "why": "Only the older ad says the seller pays", "costs": BILL,
           "question": "How much of the garage repair bill would I owe after closing?"}
UNKNOWN = {**TORONTO, "costs": {**BILL, "items": [PRICE, {"name": "Garage repairs"}]}}
UNLIMITED = dict(TORONTO, costs={k: v for k, v in BILL.items() if k != "limit"})
PORTLAND = {"home": "Portland townhouse", "score": 22, "why": "You have to buy the garage",
            "costs": {"currency": "USD", "per": "once", "limit": 400000, "items": [{"name": "asking price", "amount": 389000}, {"name": "Garage", "amount": 24000}]}}


def with_parking(repairs):
    return dict(TORONTO, costs=dict(BILL, items=[PRICE, {"name": "Parking"}, dict(REPAIRS, amount=repairs)]))


def test_first_calls_and_the_answers_in_a_terminal():
    def purchase(price, limit, *extras, currency="EUR"):
        return {"currency": currency, "per": "once", "limit": limit,
                "items": [{"name": "Price", "amount": price}, *({"name": k, "amount": v} for k, v in extras)]}

    astoria = dict(YES, costs={"currency": "USD", "per": "month", "limit": 2800, "items": [{"name": "Rent", "amount": 2550}]})
    parking = dict(NO, costs=purchase(342000, 350000, ("Parking", 19000)))
    top, station, garage = [dict(h, costs=b) for h, b in zip(THREE, [
        purchase(319000, 347000), purchase(335000, 347000), purchase(338000, 347000, ("Garage", None))])]
    cape = {"home": "Cape Coral", "score": 62, "why": "Only ad 2 mentions flood zone AE", "question": "Can I get a buyer’s quote?",
            "costs": {"currency": "USD", "per": "month", "limit": 2700, "items": [
                {"name": "Mortgage, $80k down, 6.5%, 30 years", "amount": 1889.88}, {"name": "Tax", "amount": 408.33},
                {"name": "Home insurance", "amount": 216.67}, {"name": "Flood", "amount": 365, "unsure": True}]}}
    reading = {"home": "Reading", "score": 22, "why": "About 77 years left on lease; you need 90", "costs": purchase(225000, 240000, currency="GBP")}
    park = {"home": "Park condo", "score": 90, "why": "2 beds, private terrace and garage", "costs": purchase(435000, 450000, currency="USD")}
    canal = dict(MAYBE, home="Canal loft", why="Parking required", question="How much is parking?", costs=purchase(442000, 450000, ("Parking", None), currency="USD"))
    hill = dict(top, home="Hilltop apartment", why="Only a shared garden", costs=purchase(415000, 450000, currency="USD"))

    # review.json in order, then design/store/prompts.md. The final three review prompts
    # should never trigger the tool. Exercise accidental calls for them too.
    calls = [
        ([dict(astoria, detail="Cats OK, February 1, no broker fee, laundry, near N/W")], "250 left"),
        ([dict(astoria, why="$2,550/mo, heat included", detail="3rd floor walk-up, 6 min to N/W")], "USD per month"),
        ([dict(parking, detail="2 bedrooms, lift and parking space fit your wishes")], "11,000 over"),
        ([dict(parking, why="€342k plus €19k compulsory parking")], "361,000 certain"),
        ([top, garage, station], "9,000 left for Garage"),
        ([dict(garage, question="Quel est le prix du box au sous-sol de cet immeuble de 2004 ?"), station, top], "Garage unknown"),
        ([cape], "2,879.88"),
        ([dict(cape, detail="2023 roof, 2022 AC", question="Is the $4,380/year flood policy transferable?")], "179.88 over"),
        ([reading], "15,000 left"),
        ([dict(reading, why="Lease ends in 2104", detail="£1,480/yr service charge + £200 ground rent")], "225,000 certain"),
        ([dict(MAYBE, home="Energy label", why="A rating alone can’t predict your bill", question="What was last year’s usage in kWh?")], "Maybe"),
        ([dict(YES, home="Bruges flat", why="2 bedrooms, south terrace", detail="1998 build, €315,000")], "Bruges"),
        ([dict(MAYBE, home="Columbus", why="December sun depends on shading", question="Which way do the 1st floor windows face?")], "December"),
        ([TORONTO], "2 payments · 12,400 · 611,400 total · 1,400 over"),
        ([dict(TORONTO, question="Who pays the 3 × $6,200 instalments after closing?")], "4,800 left"),
        ([dict(astoria, why="Cats welcome from Feb 1", detail="6 minutes to the N and W")], "2,550 certain"),
        ([hill, canal, park], "8,000 left for Parking"),
        ([park, dict(canal, question="What’s the full price including the $442k loft?"), hill], "total unknown"),
        ([PORTLAND], "13,000 over"),
        ([dict(PORTLAND, why="Garage adds $24,000", detail="2 bedrooms as requested")], "413,000 certain"),
    ]
    for i, (homes, expected) in enumerate(calls, 1):
        params = {"name": "show_home_verdicts", "arguments": {"homes": homes}}
        result = talk.answer({"jsonrpc": "2.0", "id": i, "method": "tools/call", "params": params})[1]["result"]
        text = result["content"][0]["text"]
        assert not result["isError"] and expected in text, (i, text)
        position = -1
        for home in sorted(homes, key=lambda h: -h["score"]):
            score = home["score"]
            verdict = "Worth a visit" if score >= 75 else "Maybe" if score >= 40 else "No"
            heading = f"{home['home']} · {verdict} ({score}/100)"
            assert text.index(heading) > position
            position = text.index(heading)
            assert home["why"] in text and home.get("question", "") in text
            if len(homes) == 1:
                assert home.get("detail", "") in text
            for item in home.get("costs", {}).get("items", []):
                assert item["name"] in text


@pytest.mark.parametrize("figure", ["610000", "610,000", "610.000", "610 000", "610k", "$610K", "610 000,00", "0.61 million CAD", "６１０’０００", "$6.1e5",
                                    "610\u200b000", "610  000", "610 thousand", "610 mille", "610 duizend", "610 Tausend", "610 grand", "610 000 Ft"])
def test_agent_questions_cannot_give_away_the_limit(figure):
    one = dict(TORONTO, question=f"Will the 3 payments fit within {figure}?")
    for homes in ([one], [YES, one]):
        refused({"homes": homes}, "Leave their limit out of the question.")


def test_an_ordinary_question_passes_and_a_number_to_call_does_not():
    rent = dict(BILL, per="month", limit=2000, items=[{"name": "Rent", "amount": 1800}])
    for question in ("Does the 1,400 sq ft include the balcony?", "Is flat 1400 still available?", "Was the roof replaced in 2025?", "Is the kitchen from after they moved in 2000?", "Dateert de keuken uit 2000?", "Who pays the 3 × $6,200 instalments?",
                     "Does the 2027–2028 lease allow cats?", "Is it free on 1/10/2027?", "Can I move in between 2027-02-01 and 2027-03-01?", "Is it 2,000 sq ft with the cellar?",
                     "Zijn de € 200 kosten per maand alles?", "Is de kelder van 2.000 m² voor iedereen?", "Peut-on emménager entre le 01.02.2027 et le 01.03.2027 ?",
                     "Les 200 € de charges comprennent-ils le chauffage ?", "Ist die Wohnung vom 01.02.2027–01.03.2027 frei?", "Sind die 200 € Nebenkosten warm?"):
        for bill in (BILL, rent):
            assert shown(dict(MAYBE, costs=bill, question=question))[0]["question"] == question
    for question in ("My limit is 2000 a month. Would that work?", "Is all-in 2000 possible?", "Would it be yours in 2000 euros?", "Under €2.000?", "Would you take 2k?"):
        refused({"homes": [dict(MAYBE, costs=rent, question=question)]}, "Leave their limit")
    for number in ("+1 416 555 0142", "(416) 555-0142", "0412 34 56 78", "04.12.34.56.78", "4165550142", "+32 2 555 01 23"):
        for home in (TORONTO, MAYBE):
            refused({"homes": [dict(home, question=f"Call me at {number}?")]}, "contact details")


def test_compare_entire_figures_with_the_actual_limit_only():
    question = "Was it $1,610,000, $610 or $610,000.50 for all 3 payments?"
    assert shown(dict(TORONTO, question=question))[0]["question"] == question
    assert shown(dict(MAYBE, question="What does $610K cover?"))
    refused({"homes": [dict(PORTLAND, question="Would you take $400K?")]}, "Leave their limit out of the question.")
    bill = dict(BILL, limit=610000.50)
    for amount in ("610.000,50", "610,000.5", "610.0005k"):
        refused({"homes": [dict(TORONTO, question=f"Under {amount}?", costs=bill)]}, "Leave their limit out of the question.")


def test_only_one_disputed_cost_comes_in_payments():
    lift = {"name": "Lift", "amount": 8000, "unsure": True}
    refused({"homes": [dict(TORONTO, costs=dict(BILL, items=[PRICE, dict(lift, parts=2), REPAIRS]))]}, "one unsure item at most")
    rows = shown(dict(TORONTO, costs=dict(BILL, items=[PRICE, lift, REPAIRS])))[0]["costs"]["outcomes"]
    assert [(r["owed"], r.get("payments"), r["left"]) for r in rows[1:]] == [(["Lift"], None, 3000), *((["Lift", "Garage repairs"], n, 3000 - 6200 * n) for n in (1, 2, 3))]


def test_the_price_alone_and_a_bill_without_a_firm_limit_have_no_bar():
    for limit in (0, 598999, 617600, 618000):
        bill = shown(dict(TORONTO, costs=dict(BILL, limit=limit), score=39 if limit < 599000 else 88))[0]["costs"]
        assert not any("bar" in row for row in bill["outcomes"])
    notice = "No firm maximum was given for these costs, so they weren't held against one."
    for homes in ([UNLIMITED], [PORTLAND, UNLIMITED], [YES], [TORONTO]):
        answer = card.show({"homes": homes})
        assert answer["content"][0]["text"].endswith(notice) == (UNLIMITED in homes)
        assert notice not in json.dumps(answer["structuredContent"])


def test_a_mismatch_refuses_the_whole_card_and_explains_the_sums():
    for home, words in [(PORTLAND, ("413,000", "13,000", "0–39")), (TORONTO, ("599,000", "617,600", "7,600", "74")), (UNKNOWN, ("11,000", "unknown", "74"))]:
        for word in words:
            refused({"homes": [YES, dict(home, score=92)]}, word)
        assert shown(dict(home, score=17))[0]["score"] == 17
    refused({"homes": [dict(PORTLAND, score=40)]}, "0–39")
    assert shown(dict(TORONTO, score=74))[0]["score"] == 74


def test_an_unknown_rent_and_a_priced_extra():
    costs = dict(BILL, per="month", limit=1200, items=[{"name": "Rent"}, {"name": "Water"}, {"name": "Parking", "amount": 200, "unsure": True}])
    first, last = shown(dict(NO, costs=costs))[0]["costs"]["outcomes"]
    assert (first["left"], last["left"]) == (1200, 1000)
    assert first["missing"] == last["missing"] == ["Rent", "Water"]


def test_disputed_extras_can_break_the_limit_together_even_if_each_fits():
    for amounts in ((80, 100), (60, 60, 60)):
        extras = [dict(name=name, amount=n, unsure=True) for name, n in zip(("Heat", "Water", "Gas"), amounts)]
        costs = dict(BILL, per="month", limit=1200, items=[dict(name="Rent", amount=1000), *extras, dict(name="Parking", amount=50)])
        rows = shown(dict(TORONTO, costs=costs))[0]["costs"]["outcomes"]
        assert [(r["total"], r["left"]) for r in rows] == [(1050, 150), (1230, -30)]
        refused({"homes": [dict(TORONTO, costs=costs, score=75)]}, "74")


def test_money_on_the_wire_is_exact_including_fractions_too_small_to_survive_float_parsing():
    from open_house import web
    bill = dict(BILL, limit=100.30, items=[{"name": "Rent", "amount": 100.10}, {"name": "Water", "amount": 0.20}])
    assert shown(dict(TORONTO, score=92, costs=bill))[0]["costs"]["outcomes"][0]["left"] == 0
    message = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": card.TOOL["name"], "arguments": {"homes": [dict(TORONTO, score=92, costs=bill)]}}}
    for number, bad in (("100.10", False), ("100.10000000000000001", True), ("1e9999", True)):
        body = json.dumps(message).replace("100.1", number).encode()
        assert json.loads(web.answer("POST", "/mcp", "", {}, body)[2])["result"]["isError"] is bad
    refused({"homes": [dict(TORONTO, costs=dict(bill, currency="JPY"))]}, "JPY")
    assert shown(dict(TORONTO, costs=dict(BILL, currency="JPY")))[0]["costs"]["outcomes"][-1]["left"] == -7600
    kwd = dict(BILL, currency="KWD", limit=1.003, items=[dict(PRICE, amount=1.001), dict(REPAIRS, amount=0.003)])
    row = shown(dict(TORONTO, costs=kwd))[0]["costs"]["outcomes"][2]
    assert (row["amount"], row["total"], row["left"]) == (0.002, 1.003, 0)


@pytest.mark.parametrize("bad", [{"currency": "XYZ"}, {"currency": []}, {"per": "year"}, {"limit": -1}, {"limit": "610000"}, {"limit": True},
                                {"items": []}, {"per": "month"}, {"items": [dict(PRICE, amount=0)]}, {"items": [dict(PRICE, unsure=True)]},
                                *({"items": [PRICE, dict(REPAIRS, **change)]} for change in
                                  ({"amount": "18600"}, {"amount": -50}, {"amount": True}, {"amount": 0.01}, {"amount": None}, {"amount": float("nan")},
                                   {"parts": True}, {"unsure": 1}, {"included": True}, {"currency": "USD"}, {"per": "month"}, {"name": " Asking PRICE  "}))])
def test_reject_ambiguous_or_invalid_bills(bad):
    refused({"homes": [dict(TORONTO, costs=BILL | bad)]}, "Home 1")


def test_count_each_charge_once():
    extras = [{"name": f"Fee {i}", "amount": 1} for i in range(10)]
    assert shown(dict(TORONTO, costs=dict(BILL, items=[PRICE, *extras[:9]])))[0]["costs"]["outcomes"][0]["total"] == 599009
    refused({"homes": [dict(TORONTO, costs=dict(BILL, items=[PRICE, *extras]))]}, "extras")
    for name in ("Park\u200bing", "Park\u2060ing", "PARK\ufeffING", "Parking\ufe0f"):
        items = [dict(PRICE, amount=90), {"name": "Parking", "amount": 6}, {"name": name, "amount": 6}]
        refused({"homes": [dict(YES, costs=dict(BILL, items=items, limit=100))]}, "distinct")


def cost_combinations():
    # Keep a compulsory extra so the asking price can't stand in for a wrong or missing confirmed sum.
    for fee, disputes, unknown, split, many in product((900, 11000, 12000, None), ((), (9900,), (18600,), (9900, 2400)), range(3), range(2), range(2)):
        required = dict(name="Permit", amount=fee or 3300)
        extras = [dict(name=name, amount=n, unsure=True) for name, n in zip(("Repairs", "Lift"), disputes)]
        if split:
            charge = extras[0] if extras else required
            charge["parts"] = 3 if disputes else 2
        missing = ["Parking", "Locker"][:unknown]
        items = [dict(PRICE, name="Price"), *({"name": name, "amount": None} for name in missing), *extras, required]
        if fee == 11000 and not split:
            items[0]["amount"] += items.pop()["amount"]  # Price alone at the limit, including unpriced parking.
        bill = dict(BILL if fee else UNLIMITED["costs"], items=items)
        home = dict(home="Toronto", score=22, why="No garden", costs=bill)
        reply = card.show({"homes": [YES, home, MAYBE] if many else [home]})
        assert not reply["isError"], (bill, reply)
        costs = reply["structuredContent"]["homes"][int(many)]["costs"]
        assert costs["items"] == items and costs.get("limit") == bill.get("limit")
        due = [0]
        if split and disputes and fee != 12000:  # At 12000 it is over for certain, so only the full charge remains.
            due.extend(disputes[1:])
            due.extend(sum(disputes[1:]) + disputes[0] * n // 3 for n in range(1, 4))
        elif disputes:
            due.append(sum(disputes))
        rows = costs["outcomes"]
        totals = [599000 + required["amount"] + n for n in due]
        assert [r["total"] for r in rows] == totals and [r.get("amount", 0) for r in rows] == due
        assert [r.get("left") for r in rows] == [610000 - n if fee else None for n in totals]
        assert all(r["missing"] == missing for r in rows) and rows[0]["owed"] == []
        assert rows[0]["confirmed"] == [x["name"] for x in items if x["amount"] is not None and not x.get("unsure")]
        assert set(rows[-1]["owed"]) == {i["name"] for i in extras}
        yield reply, costs


def check_costs(reply, costs, views):
    rows = costs["outcomes"]
    lines = reply["content"][0]["text"].partition("CAD · ")[2].splitlines()[:1 + len(rows)]
    amounts = {i["amount"] for i in costs["items"]} | {costs.get("limit")}
    amounts.update(abs(r[k]) for r in rows for k in ("total", "left") if k in r)
    due = {r["amount"] for r in rows if "amount" in r}
    unit = {rows[1]["amount"]} if len(rows) > 2 and len(rows[-1]["owed"]) == 1 else set()
    # Exclude payment counts and inspect innerText after every selection, including the initial full charge.
    text = re.sub(r"\d+ payments?", "", "\n".join(lines))
    for pattern, seen, more in [(r"\d[\d,]*", text, due), (r"(?<=\$)[\d,]+", "\n".join(views), unit)]:
        assert {int(x.replace(",", "")) for x in re.findall(pattern, seen)} == (amounts | more) - {None}, (costs, seen)
        assert set(re.findall(r"\b(?:Price|Permit|Parking|Locker|Repairs|Lift)\b", seen)) == {i["name"] for i in costs["items"]}
    assert views[0].index(f"${rows[0]['total']:,}") <= views[0].index(f"${rows[-1]['total']:,}")
    assert all(i["name"] in views[0] and (i["amount"] is None or f"${i['amount']:,}" in views[0]) for i in costs["items"])
    choices = views[1:] if len(rows) > 2 else views * len(rows)
    for row, line, view in zip(rows, lines[1:], choices, strict=True):
        missing, view = " + ".join(row["missing"]), view.replace("$", "")
        assert all(f"{row['total']:,}" in words for words in (line, view))
        if missing:
            assert "total unknown" in line and ("before " + missing in line or "left for " + missing in line)
            assert missing + " · price unknown" in view and not re.search(r"\btotal\b", view, re.I)
        if (left := row.get("left")) is not None:
            over = ("at least " if missing else "") + f"{-left:,} over"
            assert (over if left < 0 else f"{left:,} left" + (" for " + missing if missing else "")) in line
            assert (over if left < 0 else f"{left:,} left") in view and f"{costs['limit']:,} limit" in view


def chrome():
    paths = [*Path.home().glob("Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell"),
             "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", *(shutil.which(name) for name in ("chrome-headless-shell", "google-chrome", "chromium", "chromium-browser"))]
    return next((p for p in paths if p and Path(p).is_file()), None)


def test_the_card_in_a_chat_and_all_cost_combinations(tmp_path):
    """The actual resource in an iframe. The page around it stands in for the chat and takes no network connection."""
    if not (exe := chrome()):
        pytest.skip("No Chrome or Chromium here")

    page = card.read()["contents"][0]["text"]
    split = dict(TORONTO, costs=dict(BILL, items=[PRICE, dict(REPAIRS, parts=6)]))
    examples = [[NO], [YES], [MAYBE], THREE, [TORONTO], [PORTLAND], [dict(PORTLAND, score=92)], [split], [UNLIMITED]]
    stale = [[with_parking(n)] for n in (9900, 18600)]
    cases = [card.show({"homes": homes}) for homes in examples]
    cases.extend([homes, card.show({"homes": homes})] for homes in stale)
    host = Path(__file__).with_name("mcp_host.html").read_text(encoding="utf-8")
    here = tmp_path / "host.html"
    replies = list(cost_combinations())
    data = {"CASES": cases, "PAGE": page, "MATRIX": [r["structuredContent"]["homes"] for r, _ in replies]}
    for key, value in data.items():
        host = host.replace(key, json.dumps(value).replace("<", "\\u003c"))
    here.write_text(host, encoding="utf-8")
    args = [exe, "--headless", "--disable-background-networking", "--disable-gpu", "--no-first-run", f"--user-data-dir={tmp_path / 'profile'}"]
    if "headless-shell" in str(exe):
        args += ["--single-process", "--in-process-gpu"]
    if sys.platform.startswith("linux") and os.geteuid() == 0:
        args.append("--no-sandbox")
    opened = lambda at: subprocess.run([*args, "--virtual-time-budget=12000", "--dump-dom", at], capture_output=True, text=True, timeout=120)
    if not os.environ.get("CI") and "A page" not in opened("data:text/html,A page").stdout:
        pytest.skip("The browser here can't open any page")        # in a closed room, for one. That says nothing about the card
    done = opened(here.as_uri())
    assert done.returncode == 0 and "<title>Passed</title>" in done.stdout, done.stdout[:350] or done.stderr[-500:]
    drawn = json.loads(done.stdout.split("<pre>")[1].split("</pre>")[0])
    for (reply, costs), views in zip(replies, drawn, strict=True):
        check_costs(reply, costs, views)


def test_the_front_page_shows_the_card_as_it_is():
    from bench import front_picture

    folder = next(f for f in (front_picture.ROOT / "public" / "files" / "docs" / "pictures", front_picture.ROOT / "docs" / "pictures") if (f / "repair-bill.json").exists())
    assert json.loads((folder / "repair-bill.json").read_text(encoding="utf-8")) == front_picture.sums(folder), "draw the pictures again with bench/front_picture.py, and look at them"
