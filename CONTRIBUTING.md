# Contributing

I need examples of ads the program misreads and notes on buying or renting where you live.

## A first change in half an hour

An ad can say in a hundred ways that the garage costs extra. The program knows many of them. **Find a sentence that it reads wrong, and add the test that shows it.** You need [uv](https://docs.astral.sh/uv/) and a clone of this repository. It uses no AI and costs nothing.

```bash
git clone https://github.com/bahadirgezer/open-house
cd open-house
```

**1. Write a sentence** as an ad would, in Dutch, French or English, with an amount that you make up. Ask the program what it reads in it:

```bash
uv run python -c 'from house.ads import cost
print(cost(342000, "You must buy the parking space (€19,000)."))'
```

```text
Cost(to_pay=342000, extras=[Extra(what='parking', price=19000, must=None)])
```

`must` is `True` for what has to be bought, `False` for what is optional, and `None` where the words don't say. So version 1.0.0 gets this one wrong: the buyer pays 361000.

**2. Add it to [`tests/test_price.py`](tests/test_price.py).** At the top are three lists: `MUST` for what has to be bought, `MAY` for what is optional, and `UNSAID` for a price without terms. Each entry is a sentence and its amount. This one goes at the end of `MUST`:

```python
    ("You must buy the parking space (€19,000).", 19000),
```

**3. Run that file.** Your line fails, and all the others pass:

```bash
uv run pytest -q tests/test_price.py
```

```text
E       AssertionError: assert [('place', 19000, None)] == [('place', 19000, True)]
```

**4. Open a pull request** with that one line. A test that fails for a good reason is a whole contribution. If you want to mend it too, the patterns are `_MUST` and `_MAY` in [`house/parking.py`](house/parking.py). Then `tests/test_parking.py` and `tests/test_settle.py` have to pass as well.

Two more to begin with: "The parking space costs €19,000." gives no extra at all, and in German, Spanish, Italian and Portuguese ads it doesn't see yet what must be bought. [`tests/test_parking.py`](tests/test_parking.py) has the same kind of lists for the garage itself: inside, outside, extra or none. [`tests/test_settle.py`](tests/test_settle.py) has small made-up ads whose energy label, bedrooms or year don't agree.

## Notes on buying or renting where you live

There are [notes](plugins/open-house/skills/open-house/notes) for Belgium, the Netherlands, Germany, France, the United Kingdom and the United States. For another country, put a file beside them, for instance `spain.md`. Keep the first paragraph. A missing detail alone is no reason to warn or ask. Keep the whole file under 600 words.

Start each rule in bold. Use a fact in an ad that could change someone's mind about a visit. Put the official links in [the sources](docs/notes-sources.md), outside the skill. Use the same heading there. Give the page's title, the day you read it, what to check again and when.

`open-house rank` and the server find the file by its name. The skill needs a word too: add the country to the sentence that lists them in [SKILL.md](plugins/open-house/skills/open-house/SKILL.md), and to the same sentence in [guide.py](mcp/src/open_house/guide.py). `uv run pytest -q tests/test_skill.py tests/test_mcp.py` says what is still missing.

With Claude Code, try the same ad with and without your notes. Once you have written `spain.md`, this asks about a made-up home in Spain five times for about 10 cents at list price.

```bash
python3 bench/abroad.py es-buy --times 5 \
  --notes plugins/open-house/skills/open-house/notes/spain.md
```

[`bench/abroad.json`](bench/abroad.json) has twelve such homes in ten countries. If yours isn't among them, add a home with a trap that is common there.

## A region with sun

The hours of sun need open maps of a place: its addresses, the outlines of its buildings, and their heights. [Bring it to your region](docs/your-region.md) says what is needed and which services we have tried.

## What else helps

- **A home that it judged wrong.** [Tell me](https://github.com/bahadirgezer/open-house/issues/new?template=2-wrong-answer.yml) what the ad said, what the answer was and what it should have been. Change the names, the street and the numbers first.
- **A reader for a property site that allows automated reading.** The four readers in [`house/sources/`](house/sources) show the shape. Link the site's terms.
- **Anything that is wrong or hard to follow,** in the code or in a text.

## How a change gets in

Open a pull request, or an issue if you would rather talk first. This repository is made from a private one, where my own search runs. I take a change over by hand, and it comes out here with the next release, with your name in the release notes. Your pull request is closed with a link to it.

This is one person's project. I read everything that comes in, and an answer may take days.

## Before you send it

- One change at a time, with a test when it is code.
- No real address, seller, phone number or price of a real home. Make one up.
- These have to pass, except for a test that you add to show a fault. The first takes several minutes:

  ```bash
  uv run pytest -q
  (cd site && corepack pnpm install --frozen-lockfile && corepack pnpm test)
  ```

  Some tests run only in my private copy, because they stand on real pages and real homes: how the readers read, how a wrong address is mended, what the map services answer.

- After a change to the prompt of the skill, run `python3 bench/abroad.py --times 3` before and after, and say what came out. Each run asks a model 36 times, on your own plan or account. The instructions for grading stand in both `prompt.md` and `SKILL.md`: change both, and a test compares them.

Your change is published under the [MIT licence](LICENSE).

## The history

I copied each file from my private repository as it stood on release day. A commit's date is not when its content was finished: for most files it is the day they were first written, and they hold what they held at the release. A commit in the middle is not expected to run; only a release is.
