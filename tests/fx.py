import gzip
from pathlib import Path

from house import fetch
from house.fetch import FetchResult
from house.listing import Listing
from house.sources.base import Getter, Health


def fixture(name: str) -> str:
    return gzip.open(Path(__file__).parent / "fixtures" / name, "rt", encoding="utf-8").read()


class FakeTransport:
    """Hands out the given pages (or FetchResults) in order and remembers the URLs asked for."""

    def __init__(self, items: list):
        self.items, self.urls = list(items), []

    def fetch(self, url: str) -> FetchResult:
        self.urls.append(url)
        item = self.items.pop(0)
        return item if isinstance(item, FetchResult) else FetchResult(url, "direct", fetch.OK, 200, "", item)


def getter_for(pages: list, source: str = "test") -> Getter:
    return Getter(FakeTransport(pages), Health(source), sleep=lambda s: None)


class Mailed:
    """A reader of mails: a folder of them, each file's words the ids of the ads it shows."""

    @staticmethod
    def from_mail_dir(folder, health, mails):
        if folder is None:
            health.outcome = fetch.NOT_CONFIGURED
            return []
        return [Listing("mailed", i, f"https://mailed/{i}", "mail", price=280000, postcode="2800", type="house")
                for f in sorted(folder.iterdir()) for i in f.read_text(encoding="utf-8").split()]
