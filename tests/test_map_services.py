"""How house/place.py asks a public map service, what it makes of an answer that is none, and when it stops asking one that is out. The services are
made up (tests/neighbourhood.py, and a transport that answers in the test itself)."""

import httpx
import pytest

from house import fetch, place
from house.__main__ import main
from house.run import Ctx
from house.site import Site
from tests.fake_site import FakeSite
from tests.homes import HOME_ID, T0, home
from tests.neighbourhood import FLOOD, NOISE, NOISE_BRUSSELS, PARCEL, POINTS, Services

HOME, SQUARE = POINTS["house"], POINTS["square"]
GONE = '<?xml version="1.0"?><ServiceExceptionReport><ServiceException code="LayerNotDefined">\n The layer \'noise_16\' does not exist.\n</ServiceException></ServiceExceptionReport>'
GONE_SAID = "LayerNotDefined: The layer 'noise_16' does not exist."


def reply(status=200, body=None, text=None):
    seen = []

    def handler(request: httpx.Request):
        seen.append(request)
        return httpx.Response(status, json=body) if text is None else httpx.Response(status, text=text)
    return httpx.MockTransport(handler), seen


def test_a_request_says_who_asks_and_does_not_wait_for_ever():
    transport, seen = reply(body={"features": []})
    assert place.ask(NOISE, {"LAYERS": "roads", "WIDTH": 5}, transport=transport) == {"features": []}
    assert seen[0].method == "GET" and seen[0].headers["user-agent"] == fetch.USER_AGENT
    assert dict(seen[0].url.params) == {"LAYERS": "roads", "WIDTH": "5"}
    assert 0 < place.TIMEOUT <= 60 and seen[0].extensions["timeout"]["read"] == place.TIMEOUT


def test_the_flood_question_is_posted_as_a_form():
    transport, seen = reply(body={"results": []})
    assert place.ask(FLOOD, {"f": "json", "sr": 3857}, post=True, transport=transport) == {"results": []}
    assert (seen[0].method, seen[0].content, seen[0].headers["user-agent"]) == ("POST", b"f=json&sr=3857", fetch.USER_AGENT)


@pytest.mark.parametrize("status, text, reason", [
    (503, "Service Unavailable", "HTTP 503"),
    (500, '{"results": []}', "HTTP 500"),
    (404, "<html>not here</html>", "HTTP 404"),
    (200, '<?xml version="1.0"?><ServiceExceptionReport/>', "the answer is not JSON"),      # an error that says nothing
    (200, "", "the answer is not JSON"),
    (200, '{"features": [{"geometry": {"coordinates": [[[4.47, 51.0', "the answer is not JSON"),     # cut short
])
def test_anything_but_a_json_answer_is_no_answer(status, text, reason):
    transport, _ = reply(status, text=text)
    with pytest.raises(place.NoAnswer, match=reason):
        place.ask(NOISE, {}, transport=transport)


@pytest.mark.parametrize("why, status, text, said", [
    ("a map server's report, sent with HTTP 200", 200, GONE, GONE_SAID),
    ("the same, sent with an error's status", 400, GONE, GONE_SAID),
    ("a WFS's report", 400, '<ows:ExceptionReport version="2.0.0"><ows:Exception exceptionCode="InvalidParameterValue" locator="typeName">'
     '<ows:ExceptionText>Feature type &quot;Adpf&quot;\n  unknown</ows:ExceptionText></ows:Exception></ows:ExceptionReport>',
     'InvalidParameterValue: Feature type "Adpf" unknown'),
    ("a page for people", 200, "<html><head><style>p{color:red}</style></head><body><p>Down for maintenance</p></body></html>", "Down for maintenance"),
])
def test_an_error_in_words_is_an_answer_and_its_words_are_kept(why, status, text, said):
    transport, _ = reply(status, text=text)
    with pytest.raises(place.Declined) as e:
        place.ask(NOISE, {}, transport=transport)
    assert str(e.value) == said, why


def test_of_an_error_in_words_100_characters_are_kept_and_never_the_point_that_was_asked():
    transport, _ = reply(text="<ServiceException>No raster at 51.0400, 4.4700 in EPSG:3857 (497598.12,6628372.31) " + "x" * 200 + "</ServiceException>")
    with pytest.raises(place.Declined) as e:
        place.ask(NOISE, {}, transport=transport)
    assert len(str(e.value)) == 100 and str(e.value).startswith("No raster at …, … in EPSG:3857 (…,…) xxx"), str(e.value)


def test_a_dead_line_a_slow_one_and_a_connection_that_never_came_up_are_told_apart():
    def fails(error):
        def handler(request):
            raise error("said", request=request)
        return httpx.MockTransport(handler)
    for error, said in ((httpx.ReadTimeout, "no answer in 30 s"), (httpx.ConnectError, "ConnectError"), (httpx.ConnectTimeout, "no connection in 30 s")):
        with pytest.raises(place.NoAnswer, match=said):
            place.ask(NOISE, {}, transport=fails(error))


def test_a_request_is_made_on_the_client_given_and_once_more_when_it_hung():
    tries = []

    def hangs_once(request):
        tries.append(request)
        if len(tries) == 1:
            raise httpx.ConnectTimeout("timed out", request=request)
        return httpx.Response(200, json={"features": []})
    with httpx.Client(transport=httpx.MockTransport(hangs_once)) as client:
        assert place.ask(NOISE, {"LAYERS": "x"}, timeout=10, client=client) == {"features": []}
    assert len(tries) == 2 and tries[1].headers["user-agent"] == fetch.USER_AGENT and tries[1].extensions["timeout"]["read"] == 10


# ------------------------------------------------------------ a home of which a service, or none, says something

def test_when_nothing_answers_nothing_is_stored_but_the_reasons():
    row = place.look_up(*HOME, get=Services({"parcel", "noise-front", "flood-near"}))
    assert all(row[k] is None for k in place.FACTS), "no 0, no \"none\", no source that was not read"
    assert row["error"] == ("the plot: no answer (no answer in 30 s); noise at the front: no answer (no answer in 30 s); "
                            "flood in the street: no answer (no answer in 30 s)")


def test_a_look_says_what_a_service_said_when_it_was_an_error():
    row = place.look_up(*SQUARE, get=Services(instead={"noise-front": place.Declined(GONE_SAID)}))
    assert all(row[k] is None for k in place.FACTS) and row["error"] == f"noise at the front: the service said: {GONE_SAID}"


def test_a_service_is_out_after_as_many_homes_in_a_row_as_it_may_miss_and_an_answer_starts_the_count_anew():
    watch, silent = place.Watch(2), {"flood-near"}
    for down in (silent, (), silent):
        place.look_up(*HOME, get=Services(down), watch=watch)
    assert watch.out() == {}, "one home, an answer, one home: not two in a row"
    place.look_up(*SQUARE, get=Services(), watch=watch)
    place.look_up(*HOME, get=Services(silent), watch=watch)
    assert watch.out() == {FLOOD: "did not answer (no answer in 30 s)"}, "Brussels in between never asked the flood map: it says nothing of it"


def test_what_a_service_answers_in_another_shape_is_an_answer_and_puts_it_not_out():
    watch, odd = place.Watch(2), {"noise-front": {"features": [{"properties": {"category": "Lden4549"}}]}}
    for _ in range(3):
        assert "cannot be read" in place.look_up(*HOME, get=Services(instead=odd), watch=watch)["error"]
    assert watch.out() == {}


def test_a_service_that_is_out_is_not_asked_and_what_the_others_say_is_stored():
    watch = place.Watch(1)
    place.look_up(*HOME, get=Services({"flood-near", "flood-plot"}), watch=watch)
    services = Services()
    row = place.look_up(*HOME, get=services, watch=watch)
    assert services.whats() == ["parcel", "noise-front", "noise-garden"]
    assert (row["parcel_m2"], row["noise_front"], row["noise_garden"]) == (143, "Lden6569", "Lden5559")
    assert (row["flood_plot"], row["flood_near"], row["flood_source"]) == (None, None, None), "never 0: nobody said it is dry"
    assert row["error"] == ("flood on the plot: not asked, the flood map did not answer (no answer in 30 s); "
                            "flood in the street: not asked, the flood map did not answer (no answer in 30 s)")


def test_what_a_failed_look_still_lacks_is_read_from_its_error():
    def lacks(at, error):
        return place.lacks({"property_id": "p", "lat": at[0], "lon": at[1], "has_number": True, "error": error})
    assert lacks(HOME, "flood on the plot: no answer (HTTP 503); flood in the street: no answer (HTTP 503)") == {FLOOD}
    assert lacks(HOME, "the plot: no answer (HTTP 503); noise in the garden: no answer (HTTP 503)") == {PARCEL, NOISE}
    assert lacks(SQUARE, f"noise at the front: the service said: {GONE_SAID}") == {NOISE_BRUSSELS}
    assert lacks(HOME, "the site refused what was read: no band the site knows") == {PARCEL, NOISE, FLOOD}, "all of it: nothing was kept"


# ------------------------------------------------------------ the command

def test_house_place_asks_nothing_until_it_is_told_to_and_then_stores_the_row_and_ends_its_lease(tmp_path, monkeypatch):
    services, said = Services(), []
    monkeypatch.setattr(place, "ask", services)
    site = FakeSite([home()], now=lambda: T0)
    ctx = Ctx(tmp_path, Site("https://site.test", "tok", transport=site.transport()), now=lambda: T0, sha=lambda: "abc1234", say=said.append, sleep=lambda s: None)

    assert main(["place"], ctx=ctx) == 0
    assert (services.asked, site.writes, site.places) == ([], [], {}) and "nothing asked, nothing sent" in said[-1]

    assert main(["place", "--apply"], ctx=ctx) == 0
    assert services.whats() == ["parcel", "noise-front", "noise-garden", "flood-plot", "flood-near"]
    # The made-up plot is 6 by 24 m at 111,195 m to a degree. The program has 110,574 to the north and 111,320 to the east: 144 x .9944 x 1.0011 = 143.4.
    row, [run] = site.places[HOME_ID], site.runs.values()
    assert (list(site.places), row["parcel_m2"], row["noise_front"], row["error"], row["looked_up_at"]) == ([HOME_ID], 143, "Lden6569", None, T0)
    assert [path for path, _ in site.writes] == ["/api/run/start", "/api/ingest", "/api/ingest"], "the lease, the row, the end"
    assert run["status"] == "done"
