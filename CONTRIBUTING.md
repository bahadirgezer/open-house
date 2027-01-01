# Contributing

I need examples of ads the program misreads and notes on buying or renting where you live. [Where to start](https://github.com/bahadirgezer/open-house/issues/18) lists what is ready to take, from no programming at all to a bigger piece.

## A first change in half an hour

An ad can say in a hundred ways that the garage costs extra. The program knows many of them. **Find a sentence that it reads wrong, and add the test that shows it.** You need [uv](https://docs.astral.sh/uv/) and a clone of this repository. It uses no AI and costs nothing.

```bash
git clone https://github.com/bahadirgezer/open-house
cd open-house
```

**1. Try two ways to say the same thing.** The home costs €342,000. The buyer must pay an extra €19,000 for parking. Both sentences should give €361,000.

```bash
uv run python -c 'from house.ads import cost
for text in ("You must buy the parking space (€19,000).",
             "Buying the parking space (€19,000) is a condition of sale."):
    print(cost(342000, text))'
```

The first sentence gives the right total. In the second the parser finds the price but misses the obligation. Look for `must=None`.

```text
Cost(to_pay=361000, extras=[Extra(what='parking', price=19000, must=True)], variable=False)
Cost(to_pay=342000, extras=[Extra(what='parking', price=19000, must=None)], variable=False)
```

**2. Try your own wording.** Make up an amount and check it with the same command. If the program gets it wrong, add a line to [`tests/test_price.py`](tests/test_price.py). Use `MUST` for a compulsory purchase, `MAY` for an optional one, and `UNSAID` when the ad gives a price but no terms. For instance, this belongs in `MUST` if it is still missing.

```python
    ("Buying the parking space (€19,000) is a condition of sale.", 19000),
```

**3. Run the tests.** A failure for your sentence shows what the program missed. If the test passes, try another phrasing.

```bash
uv run pytest -q tests/test_price.py
```

**4. Open a pull request** with the failing example. The example alone is useful. If you also fix it, check the opposite wording, such as “Buying the parking space is optional”. See `_MUST`, `_NOT_MUST` and `_MAY` in [`house/parking.py`](house/parking.py). Run the related tests too.

```bash
uv run pytest -q tests/test_price.py tests/test_parking.py tests/test_settle.py
```

## Notes on buying or renting where you live

There are [notes](plugins/open-house/skills/open-house/notes) for Belgium, the Netherlands, Germany, France, the United Kingdom and the United States. For another country, put a file beside them, for instance `spain.md`. Keep the first paragraph. A missing detail alone is no reason to warn or ask. Keep the whole file under 650 words.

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

Open a pull request, or an issue if you would rather talk first. Once I approve the change and the tests pass, I merge it here as one commit with your name on it. I make the same change in the private repository that this one comes from, and name you in the notes of the next release.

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

I copied each file from my private repository as it stood on release day. A commit's date is not when its content was finished: for most files it is the day they were first written, and their contents are from release day. A commit in the middle is not expected to run; only a release is. A merged pull request is different: that commit is its author's own, with its own date.
