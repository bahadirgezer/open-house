"""A home's photos on disk, for its judge: house/photos.py."""

import json

import httpx
import pytest

from house import fetch, photos
from tests.homes import home, listing


def _picture(shade: int, kind="JPEG") -> bytes:
    """A real picture, a different picture for each shade: a print needs one it can read."""
    import io
    from PIL import Image
    im = Image.new("L", (64, 48))
    im.putdata([(x * shade + y * 7) % 256 for y in range(48) for x in range(64)])
    out = io.BytesIO()
    im.convert("RGB").save(out, kind)
    return out.getvalue()


JPEG = _picture(0)


class Clock:
    """Fake time: sleeping moves it on."""

    def __init__(self):
        self.t, self.slept = 1000.0, []

    def __call__(self):
        return self.t

    def sleep(self, s):
        self.slept.append(round(s, 3))
        self.t += s


def run(tmp_path, urls, handler=None, **kw):
    seen = []

    def wrapped(request):
        seen.append(request)
        return (handler or (lambda r: httpx.Response(200, content=JPEG, headers={"content-type": "image/jpeg"})))(request)

    clock = Clock()
    client = httpx.Client(transport=httpx.MockTransport(wrapped), headers=fetch.HEADERS, follow_redirects=True)
    record = photos.fetch_photos(urls, tmp_path / "p_1", client=client, sleep=clock.sleep, clock=clock, **kw)
    return record, seen, clock


def test_photo_urls_takes_every_listing_once_up_to_40():
    a = listing(n_photos=30)
    b = listing(source="site-e", source_id="Z1", n_photos=30)
    b["photos"] = a["photos"][:5] + b["photos"][:25]
    urls = photos.photo_urls(home(listings=[a, b]))
    assert len(urls) == 40 and urls[:30] == a["photos"] and urls[30:] == b["photos"][5:15]


def test_each_photo_lands_as_it_came_with_an_honest_user_agent(tmp_path):
    urls = [f"https://img.site-a.example/1/{i}.jpg" for i in range(1, 4)]
    record, seen, _ = run(tmp_path, urls)
    assert [p.name for p in sorted((tmp_path / "p_1").glob("*.jpg"))] == ["01.jpg", "02.jpg", "03.jpg"]
    assert (tmp_path / "p_1" / "01.jpg").read_bytes() == JPEG, "not resized, not re-encoded"
    assert all(r.headers["user-agent"] == fetch.USER_AGENT for r in seen)
    assert record["read"] == 3 and record["of"] == 3 and record["failed"] == []
    assert record["note"] == "3 of 3 photos could be read"
    assert json.loads((tmp_path / "p_1" / "photos.json").read_text()) == record


def test_one_request_a_second_per_host(tmp_path):
    urls = ["https://a.test/1.jpg", "https://b.test/1.jpg", "https://a.test/2.jpg", "https://a.test/3.jpg"]
    _, seen, clock = run(tmp_path, urls)
    assert len(seen) == 4
    assert clock.slept == [1.0, 1.0], "a.test waits a second between its photos; b.test is another host"


def test_files_already_there_are_not_fetched_again(tmp_path):
    urls = [f"https://a.test/{i}.jpg" for i in range(1, 4)]
    run(tmp_path, urls)
    record, seen, _ = run(tmp_path, urls)
    assert seen == [] and record["read"] == 3


def test_a_host_in_trouble_is_given_up_where_that_is_asked_for(tmp_path):
    urls = [f"https://a.test/{i}.jpg" for i in range(1, 10)] + ["https://b.test/1.jpg"]

    def down(r):
        return httpx.Response(503) if r.url.host == "a.test" else httpx.Response(200, content=JPEG, headers={"content-type": "image/jpeg"})
    record, seen, _ = run(tmp_path, urls, down, give_up=5)
    assert len(seen) == 6 and record["silent"] == 9 and record["read"] == 1, "five were tried, four were not, and another host's was"
    assert "not asked" in record["failed"][-1]["why"]
    gone, seen, _ = run(tmp_path / "gone", urls, lambda r: httpx.Response(404), give_up=5)
    assert len(seen) == 10 and gone["silent"] == 0, "a photo that is not there is no trouble"
    record, seen, _ = run(tmp_path / "judge", urls, down)
    assert len(seen) == 10 and "silent" not in record, "a judge is given every photo there is, whatever it takes"


def test_photos_that_are_not_all_there_in_time_are_no_answer(tmp_path):
    urls = [f"https://a.test/{i}.jpg" for i in range(1, 10)]
    record, seen, _ = run(tmp_path / "in_time", urls, until=1010)
    assert len(seen) == record["read"] == 9
    with pytest.raises(TimeoutError, match="4 of its 9 photos"):
        run(tmp_path / "late", urls, until=1003)


def test_what_could_not_be_fetched_is_said(tmp_path):
    def handler(r):
        if r.url.path == "/missing.jpg":
            return httpx.Response(404, text="nope")
        if r.url.path == "/page.jpg":
            return httpx.Response(200, text="<html>", headers={"content-type": "text/html"})
        if r.url.path == "/huge.jpg":
            return httpx.Response(200, content=b"x" * 2000, headers={"content-type": "image/jpeg"})
        if r.url.path == "/dead.jpg":
            raise httpx.ConnectError("refused")
        if r.url.path == "/pic.png":
            return httpx.Response(200, content=_picture(0, "PNG"), headers={"content-type": "image/png"})
        return httpx.Response(200, content=JPEG, headers={"content-type": "image/jpeg"})

    urls = ["https://a.test/ok.jpg", "https://a.test/missing.jpg", "http://a.test/plain.jpg", "https://a.test/page.jpg",
            "https://a.test/huge.jpg", "https://a.test/dead.jpg", "https://a.test/pic.png"]
    record, seen, _ = run(tmp_path, urls, handler, max_bytes=1000)
    assert record["read"] == 2 and record["of"] == 7
    assert record["note"] == "2 of 7 photos could be read"
    assert [(f["n"], f["why"]) for f in record["failed"]] == [
        (2, "HTTP 404"), (3, "not https"), (4, "not an image (text/html)"), (5, "larger than 1000 bytes"),
        (6, "connection failed: ConnectError: refused")]
    assert [p.name for p in sorted((tmp_path / "p_1").iterdir())] == ["01.jpg", "07.png", "photos.json"], \
        "no partial file is left behind"
    assert "http://a.test/plain.jpg" not in [str(r.url) for r in seen]
    assert record["files"] == [str(tmp_path / "p_1" / "01.jpg"), str(tmp_path / "p_1" / "07.png")]


@pytest.mark.parametrize("data", [b"<html>not a photo</html>", None])
def test_only_a_picture_that_can_be_decoded_counts_as_read(tmp_path, data):
    bad = data or _picture(3)[:20]          # it begins as a picture, and there is none
    urls = ["https://img.test/bad", "https://img.test/good"]
    record, _, _ = run(tmp_path, urls, lambda r: httpx.Response(200, content=bad if r.url.path == "/bad" else _picture(4), headers={"content-type": "image/jpeg"}))
    assert record["note"] == "1 of 2 photos could be read" and record["failed"][0]["why"].startswith("not a picture that can be read")
    assert not (tmp_path / "p_1" / "01.jpg").exists()


def test_a_photo_that_is_cut_off_at_its_end_still_counts(tmp_path):
    record, _, _ = run(tmp_path, ["https://img.test/one"], lambda r: httpx.Response(200, content=_picture(3)[:-60], headers={"content-type": "image/jpeg"}))
    assert record["note"] == "1 of 1 photos could be read"


def test_a_file_from_last_time_may_be_broken(tmp_path):
    urls = ["https://img.test/one"]
    run(tmp_path, urls, lambda r: httpx.Response(200, content=_picture(3), headers={"content-type": "image/jpeg"}))
    (tmp_path / "p_1" / "01.jpg").write_bytes(b"broken")
    record, _, _ = run(tmp_path, urls)
    assert record["read"] == 0 and record["failed"][0]["why"]


@pytest.mark.parametrize("print_only", [False, True])
def test_a_bad_link_is_one_failed_photo(tmp_path, print_only):
    bad = ["https://[", "https:///no-host", "https://x.test:bad/one"]
    urls = bad + ["https://img.test/good"]
    serve = lambda r: httpx.Response(200, content=_picture(3), headers={"content-type": "image/jpeg"})
    if print_only:
        rows, left = photos.print_photos(urls, client=httpx.Client(transport=httpx.MockTransport(serve)), sleep=lambda s: None)
        assert not left and [r["url"] for r in rows if r.get("error")] == bad and "print" in rows[-1]
    else:
        record, seen, _ = run(tmp_path, urls, serve)
        assert record["read"] == len(seen) == 1 and [r["url"] for r in record["failed"] if r["why"]] == bad


def test_a_photo_too_large_is_cut_off_without_reading_it_all(tmp_path):
    def handler(r):
        return httpx.Response(200, headers={"content-type": "image/jpeg", "content-length": "99999999"},
                              content=b"x" * 10)
    record, _, _ = run(tmp_path, ["https://a.test/1.jpg"], handler, max_bytes=1000)
    assert record["failed"][0]["why"] == "larger than 1000 bytes"


def test_a_format_the_judge_cannot_read_is_not_kept(tmp_path):
    record, _, _ = run(tmp_path, ["https://a.test/1.avif"],
                       lambda r: httpx.Response(200, content=b"....", headers={"content-type": "image/avif"}))
    assert record["failed"][0]["why"] == "a format the judge cannot read (image/avif)"


def test_a_photo_whose_url_changed_since_it_was_fetched_is_fetched_again(tmp_path):
    run(tmp_path, ["https://a.test/1.jpg", "https://a.test/2.jpg"])
    record, seen, _ = run(tmp_path, ["https://a.test/1.jpg", "https://a.test/new.jpg"])
    assert [str(r.url) for r in seen] == ["https://a.test/new.jpg"]
    assert record["urls"] == ["https://a.test/1.jpg", "https://a.test/new.jpg"]


# ---------------------------------------------------------------- the judge's photos, printed

def test_the_photos_fetched_for_a_judge_are_printed_without_asking_again(tmp_path):
    urls = [f"https://img.test/{i}.jpg" for i in range(1, 4)]
    bodies = {urls[0]: _picture(3), urls[1]: JPEG, urls[2]: _picture(11)}

    def handler(request):
        if str(request.url) == "https://img.test/4.jpg":
            return httpx.Response(404)
        return httpx.Response(200, content=bodies[str(request.url)], headers={"content-type": "image/jpeg"})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    record = photos.fetch_photos(urls + ["https://img.test/4.jpg"], tmp_path, client=client, sleep=lambda s: None)
    (tmp_path / "02.jpg").write_bytes(b"broken since it came")
    rows = photos.prints_of(record)
    assert [r["url"] for r in rows] == urls                       # not the one that could not be fetched
    assert rows[0]["print"] == photos.photo_print(bodies[urls[0]]) and rows[2]["print"] == photos.photo_print(bodies[urls[2]])
    assert rows[1]["url"] == urls[1] and rows[1]["error"].startswith("not a picture that can be read") and "print" not in rows[1]


def test_a_missing_file_can_be_tried_again_but_a_broken_picture_has_an_error(tmp_path):
    missing, broken = tmp_path / "01.jpg", tmp_path / "02.jpg"
    broken.write_bytes(b"broken")
    rows = photos.prints_of({"urls": ["missing", "broken"], "files": [str(missing), str(broken)]})
    assert len(rows) == 1 and rows[0]["url"] == "broken" and "error" in rows[0]
