# Open House

**Which homes are worth a visit?** Open House grades and ranks homes against your budget and preferences. AI reads the listings and photos. Code matches duplicate ads, checks compulsory costs and calculates when the sun reaches a window. You can grade a home for sale or rent anywhere.

**[Try your own listing](https://open-house.bgezer.com/grade-a-home)** · [Compare 15 homes](https://open-house.bgezer.com) · [See the 3D sun map](#does-the-living-room-get-winter-sun) · [Rank a CSV or JSON file](#rank-your-own-list) · [Use Python](#python) · [Host a daily search](#hunt) · [AI agents](AGENTS.md)

## Would you visit at €361,000?

The price on [this flat](https://open-house.bgezer.com/one-flat-three-buyers) stayed at €342,000. Nine days later, the wording changed. The €19,000 parking space was now compulsory. [See what changed](https://open-house.bgezer.com/p/p_5afcdde156b0d740/trail).

| Home buyer | Score | What decided it |
|---|---|---|
| [Lena and Tom](examples/wishes.md) | **78 · Opportunity** | Two bedrooms, a kilometre to the station, and parking within their €380,000 |
| [Robin](examples/searches/robin/wishes.md) | **48 · Maybe** | It uses 387 kWh/m² a year and costs €31,000 more than Robin hoped to pay |
| [Nele and Wout](examples/searches/nele-and-wout/wishes.md) | **14 · No** | They want a house. A flat only counts for them under €300,000 |

The flat is based on a real one with details changed. The buyers are fictional. [Read the actual verdicts](examples/README.md#three-searches-over-the-same-homes) or see which of the fifteen homes came first and last for each buyer.

[![Three home buyers with the homes that fit each of them best and worst, out of fifteen. Each home has a score out of 100, a verdict and a red flag.](docs/pictures/homes-ranked.png)](https://open-house.bgezer.com)

## Does the living room get winter sun?

<a href="https://open-house.bgezer.com/all/map?sun=355-1230&amp;tap=p_5afcdde156b0d740&amp;room=r1&amp;back=1"><img align="right" width="172" src="docs/pictures/sun-in-december.jpg" alt="The flat in the 3D sun map. Living room selected on 21 December, with no direct sun that day."></a>

The listing calls this flat “bright”. [Open the 3D sun map on 21 December](https://open-house.bgezer.com/all/map?sun=355-1230&tap=p_5afcdde156b0d740&room=r1&back=1) and select the living room. The model of the street puts the room in shade all day. Move the date to June to see when that changes.

The map uses building heights and the position of the sun. An AI can help identify which way a room faces. The geometry determines the shadows. The judges don’t see these estimates, so they don’t affect the three scores above.

**Try it without AI.** In [this separate Python example](docs/parts.md#hours-of-sun) a south-facing wall gets **0 hours** of direct sun a day in December on the ground floor and **5.4 hours** two floors up, assuming clear skies. Supply building outlines and heights in metres to try another street anywhere.

[How I checked “bright” listings](https://bgezer.com/writing/bright/) · [Match ads for one home](https://bgezer.com/writing/same-flat/) · [What the code can do in your region](docs/your-region.md)

<br clear="right">

[![Tests](https://github.com/bahadirgezer/open-house/actions/workflows/tests.yml/badge.svg)](https://github.com/bahadirgezer/open-house/actions/workflows/tests.yml) [PyPI · pip install open-house](https://pypi.org/project/open-house/)

## Pick what you need

| You have | Start here | What you need |
|---|---|---|
| A listing and photos | [Grade a home](#grade-a-home) | Any AI chat that can read them |
| A list of homes | [Rank your own list](#rank-your-own-list) | Text listings, uv and a model |
| Your own code | [Python examples](docs/parts.md) | Python 3.11+. Prices, duplicate ads and sunlight work without AI |
| A minute to explore | [Look](#look) | A browser, or Node to run the example offline |
| Several ads for one home for sale | [Run](#run) | Claude Code, uv and Node on macOS or Linux |
| A search in Flanders or Brussels | [Hunt](#hunt) | Claude Code on your computer, or [a hosted setup](docs/deploy.md) |

[What works in your region](docs/your-region.md) · [Where to find the code](docs/how-it-works.md#where-things-are)

## Grade a home

[Paste the listing and your wishes](https://open-house.bgezer.com/grade-a-home), open the prompt in your chat and attach the photos. No Open House account needed. The chat provider receives what you send. The ChatGPT link contains your text and can remain in your browser history.

The browser builds [the prompt](plugins/open-house/skills/open-house/prompt.md) without local notes. The GitHub skill, MCP server and ranking command include [notes on buying and renting](docs/notes-sources.md) for Belgium, France, Germany, the Netherlands, the UK and the US. Elsewhere they rely on the model.

- **Claude** · [Add the plugin](https://claude.ai/customize/plugins/id/c086a01f-aea5-4627-a0df-d65b645634f3%40anthropic-plugin-directory?via=directory). [Check which country notes come with your version](docs/any-ai.md#which-version-do-i-get).
- **ChatGPT and other MCP clients** · [Connect the server](mcp/README.md#add-it) at `https://mcp.open-house.bgezer.com/mcp`. A card compares up to three homes. [What the server receives](mcp/README.md#what-your-chat-shares)
- **Other apps and local models** · [Choose your app](docs/any-ai.md).

**Claude Code**

```text
/plugin install open-house --marketplace bahadirgezer/open-house
```

**Codex**

```bash
codex plugin marketplace add bahadirgezer/open-house
codex plugin add open-house@open-house
```

Start a new session and ask “Use open-house. Is this home one for us?”

## Rank your own list

Install [uv](https://docs.astral.sh/uv/) and sign in to [Claude Code](https://code.claude.com/docs/en/setup) to try five made-up homes. This sends the text to Claude. The example cost $0.14 at list price. **Add `--show` to preview the first question without calling a model.**

```bash
curl -fsSL -o five-homes.json https://raw.githubusercontent.com/bahadirgezer/open-house/main/examples/listings.json
uvx open-house rank five-homes.json \
  --must "Two bedrooms, to live in ourselves" \
  --must "At most €350,000 with everything we have to buy" \
  --prefer "Outside space"
```

The command prints the reasons too. The garden flat came last because the tenant stays after the sale.

```text
88  opportunity  Station flat
85  opportunity  Top-floor flat
48  maybe        Garage flat
20  no           Bright flat
 5  no           Garden flat
```

[Use your own file, another model or the Python API](docs/parts.md#score-and-rank-your-listings). The command reads text only. It can rank homes anywhere and recognises verdicts in English, Dutch, French, German, Spanish, Italian and Portuguese. To try ranking without a model, [sort the saved scores](examples/README.md#rank-the-homes-in-python).

## Python

Install with Python 3.11 or later.

```bash
pip install open-house
```

This checks the change in the flat’s price without a model, a key or a network call.

```python
from house.ads import cost

before = "Een staanplaats in de kelderverdieping kan in optie bijgekocht worden (€ 19.000)."
after = "De aankoop van een staanplaats in de kelderverdieping is verplicht (€ 19.000)."

print(cost(342000, before).fixed_total)  # 342000
print(cost(342000, after).fixed_total)   # 361000
```

The [price parser](docs/parts.md#what-must-be-bought-with-the-home) reads euro prices in Dutch, French and English, and some garage terms in German, Italian, Portuguese and Spanish. Use `fixed_total` when a range or starting price could matter. Check the original words for anything the parser missed. You can also [match duplicate listings](docs/parts.md#which-ads-are-of-one-home), [resolve conflicting facts](docs/parts.md#what-counts-when-ads-disagree) or [calculate sunlight](docs/parts.md#hours-of-sun) from building outlines and heights anywhere.

## Look

[Explore online](https://open-house.bgezer.com) or run it locally with [Node](https://nodejs.org) 24 or Node 22 (22.18 or newer). No account or package installation needed.

```bash
git clone https://github.com/bahadirgezer/open-house
cd open-house
node look.mjs
```

Open the address it prints. Changes disappear when you stop it with Ctrl-C. To see the saved result for two Portuguese ads, run `node look.mjs examples/elsewhere/porto`.

**Want to keep your own settings?** Run `node site/host/serve.mjs local` in the clone. It keeps your settings on this computer. The site starts empty and neither collects nor grades listings on its own. No AI or Docker needed. [Local setup](docs/deploy.md#start-a-site-on-this-computer)

## Run

From the clone, take one home through the analysis and open its page. Sign in to Claude Code first. The first command sends the ads, photos and wishes to Claude immediately. It uses your plan or costs $0.20–$0.75 at typical list prices. Add `--key` to the first command to bill `ANTHROPIC_API_KEY` instead. I haven’t tested a whole home that way.

```bash
uv run python -m house try examples/02-honest-one
node look.mjs out/try
```

For a listing of your own, run `uv run python -m house try --new my-homes/first`. Fill in the files it creates, add photos, and replace `examples/02-honest-one` above with `my-homes/first`. Give the country outside Belgium. In Flanders and Brussels the official address register receives the address and map services receive the location for sunlight estimates. The judges do not see those estimates. With `--maps`, map services also see the area you view. [What a day costs](docs/how-it-works.md#what-a-day-takes)

## Hunt

The daily search covers homes for sale in Flanders and Brussels. From the clone, start a local site with two example homes. The second command asks Claude to judge them, about $0.55 at list price.

```bash
uv run python -m house setup --local --example
uv run python -m house run
```

[Set up your search](docs/hunt.md) or [run it on a server](docs/deploy.md). All property site readers are off by default. Check [the terms for each source](docs/sources.md) before enabling it. The [setup checks](docs/hunt.md#what-i-have-tried) list what I’ve tried, including what remains untested on a new cloud account and a phone.

## What happens to a home

In [one week of my own search](docs/how-it-works.md#one-real-week), 249 ads became 122 homes and five alerts. [Follow one flat from ad to verdict](https://open-house.bgezer.com/how-it-works) or see [both diagrams](docs/how-it-works.md) and read [the system design](https://bgezer.com/writing/open-house-system/).

## Can I just ask ChatGPT about a listing?

Yes. In three tries ChatGPT alone caught the $21,400 repair bill on this made-up condo every time. Open House gives you a consistent score, cost comparison and question for each home. The chat reads the dollar amounts in this example. The standalone Python price parser works in euros. This is [one actual ChatGPT answer](docs/tests.md#the-condo-in-the-picture) with the server connected.

<picture>
  <source media="(max-width: 700px) and (prefers-color-scheme: dark)" srcset="https://github.com/bahadirgezer/open-house/raw/main/docs/pictures/repair-bill-tall-dark.png">
  <source media="(max-width: 700px)" srcset="https://github.com/bahadirgezer/open-house/raw/main/docs/pictures/repair-bill-tall-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="https://github.com/bahadirgezer/open-house/raw/main/docs/pictures/repair-bill-dark.png">
  <img src="docs/pictures/repair-bill-light.png" width="830" alt="Your limit is $400,000: I can pay $400,000 at most, for the home and for anything I'd have to take over with it. The ad for a condo in Chicago at $389,000 mentions a $21,400 repair bill: Special assessment for facade repairs, $21,400 remaining. If you have to pay it, you're $10,400 over. The card says: Maybe, 65 out of 100. Ask the agent: Will the seller pay the outstanding facade assessment in full at closing?">
</picture>

## How it works, and what it misses

- [What the skill got right and wrong](docs/tests.md) and [twelve homes to test your own model](docs/any-ai.md#test-your-own-model).
- [One prompt versus the daily search’s judges](https://bgezer.com/writing/six-weeks/). On 89 fictional homes the prompt got 79% fully right and the revised judges 67%. [Disputed marks could change the result](docs/judges.md#the-second-comparison-on-89-other-made-up-homes).
- [How much sun does a “bright” flat get?](https://bgezer.com/writing/bright/)

## Questions and changes

[Add a test for a sentence the code misreads](CONTRIBUTING.md#a-first-change-in-half-an-hour) or [add notes for your country](CONTRIBUTING.md#notes-on-buying-or-renting-where-you-live). For other questions, [open an issue](https://github.com/bahadirgezer/open-house/issues) without private details. [Report security or privacy problems privately](SECURITY.md).

I [merge your change here with your name on it](CONTRIBUTING.md#how-a-change-gets-in), and credit you in the next release.

The commits here were replayed from a private repository, and only a release is expected to run. [Releases](https://github.com/bahadirgezer/open-house/releases) · [How the history was made](CONTRIBUTING.md#the-history)

## Licence

© 2026 Bahadir Gezer. [MIT](LICENSE) covers the code and the made-up ads, wishes and streets. [NOTICE.md](NOTICE.md) lists the exceptions. One matters if you use the site for business: the satellite picture is for non-commercial use only.
