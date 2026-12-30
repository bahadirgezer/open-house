# Open House

**Is this home worth a visit?** Open House helps ChatGPT, Claude or another AI chat check a listing against your budget and what you want. You get a score out of 100, the costs and problems that you could miss, and what to ask the agent. Use it for homes to buy or to rent, in any language that the AI reads.

**[Try it with your own listing](https://open-house.bgezer.com/grade-a-home).** Paste the ad, say what you want, and ask ChatGPT, Claude or another AI chat. It's free and needs no account with Open House. What you paste there goes to that chat, and not to Open House.

<picture>
  <source media="(max-width: 700px) and (prefers-color-scheme: dark)" srcset="docs/pictures/repair-bill-tall-dark.png">
  <source media="(max-width: 700px)" srcset="docs/pictures/repair-bill-tall-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/repair-bill-dark.png">
  <img src="docs/pictures/repair-bill-light.png" width="830" alt="Your limit is $400,000: I can pay $400,000 at most, for the home and for anything I'd have to take over with it. The ad for a condo in Chicago at $389,000 mentions a $21,400 repair bill: Special assessment for facade repairs, $21,400 remaining. If you have to pay it, you're $10,400 over. The card says: Maybe, 65 out of 100. Ask the agent: Will the seller pay the outstanding facade assessment in full at closing?">
</picture>

The condo is made up, and the card is what ChatGPT [really answered](docs/tests.md#the-condo-in-the-picture) with Open House added. The page above and the plugin for Claude give you the same in words, without the card.

If you check homes often, add Open House to [Claude](https://claude.ai/customize/plugins/id/c086a01f-aea5-4627-a0df-d65b645634f3%40anthropic-plugin-directory?via=directory) or [ChatGPT](#grade-a-home) as a plugin, and ask in any chat.

**For developers:** [pick the part you need](#pick-what-you-need) to rank a file of listings, to use it from Python, or to host a daily search of your own.

The code is open source under the [MIT licence](LICENSE). [Bahadir Gezer](https://bgezer.com) made it and looks after it.

[![Tests](https://github.com/bahadirgezer/open-house/actions/workflows/tests.yml/badge.svg)](https://github.com/bahadirgezer/open-house/actions/workflows/tests.yml) [![PyPI](https://img.shields.io/pypi/v/open-house)](https://pypi.org/project/open-house/)

## Can I just ask ChatGPT about a listing?

Yes. Paste the ad, add every photo, and say what you want and what you can pay. ChatGPT caught the $21,400 repair bill above on its own, three times out of three. Each time it wrote about 500 words and gave no score.

Open House gives you the same things to compare for each home: a score, the costs against your limit, and what to ask the agent. [How I tested it](docs/tests.md)

## Would you visit at €361,000?

[One of the made-up homes](https://open-house.bgezer.com/p/p_5afcdde156b0d740/trail) is a flat for €342,000. Nine days after the first ad, its €19,000 parking space became compulsory, so it costs €361,000. Three buyers, three verdicts:

| Home buyer | Score | What decided it |
|---|---|---|
| [Lena and Tom](examples/wishes.md) | **78, opportunity** | Two bedrooms, a kilometre to the station, and parking within their €380,000 |
| [Robin](examples/searches/robin/wishes.md) | **48, maybe** | It uses 387 kWh/m² a year and costs €31,000 more than Robin hoped to pay |
| [Nele and Wout](examples/searches/nele-and-wout/wishes.md) | **14, no** | They want a house. A flat only counts for them under €300,000 |

These are the best and the worst of the same fifteen homes for each of them:

[![Three home buyers with the homes that fit each of them best and worst, out of fifteen. Each home has a score out of 100, a verdict and a red flag.](docs/pictures/homes-ranked.png)](https://open-house.bgezer.com)

The flat is made after a real one, with its details changed. The buyers are made up, and the verdicts are what the program gave. I built it for my own search in Belgium, where [in one week](docs/how-it-works.md#one-real-week) 249 ads became 122 homes and five alerts on my phone.

## What happens to a home

To grade one home that you found yourself, an AI chat needs its ad, its photos and your wishes: [Grade a home](#grade-a-home). A daily search takes more steps to get from the ads to your phone:

```mermaid
flowchart TD
  a1[Ad on site A] --> home
  a2[Ad on site B] --> home
  a3[Older ad, now gone] --> home
  home[One home] --> text[What the ads say]
  home --> photos[What the photos show]
  home --> maps[Building and surroundings]
  photos --> sides[Room directions and sunlight where known]
  maps --> sides
  text --> j1[First judge]
  photos --> j1
  wishes[Your wishes] --> j1
  j1 -->|opportunity| j2[Second judge<br/>checks it all again]
  j2 -->|if alerts are on and the home meets their rules| phone[Your phone]
  sides --> page[The home's page]
  j1 --> page
  j2 --> page
```

[How it works](docs/how-it-works.md) explains each of them.

## Pick what you need

| | What you get | Where it works | What you need |
|---|---|---|---|
| **[Grade a home](#grade-a-home)** | A verdict on any listing you find, to buy or to rent | Anywhere | Any AI chat, or an agent such as Claude Code or Codex |
| **[Rank your own list](#rank-your-own-list)** | Every home in your JSON or CSV file graded and put in order, with the reason for each | Anywhere | uv, and Claude Code, signed in. Or another model |
| **[Python](#python)** | One part in your own code: what must be bought with a home (`house.ads.cost`), which ads are of one home, the hours of sun on a building, or a hook that keeps a Claude Code agent to the files you name (`house.leash`) | Anywhere. Prices are read in Dutch, French and English, in euros | Python 3.11 or later |
| **[Look](#look)** | Fifteen example homes, and how each verdict was worked out | [Online](https://open-house.bgezer.com), or on your computer | A browser |
| **[Run](#run)** | One home for sale through every step, on a page of its own | Anywhere. The hours of sun are for Flanders and Brussels | macOS or Linux, uv, Node, and Claude Code, signed in |
| **[Hunt](#hunt)** | A daily search of the property sites you choose, on a site that you host yourself. In the cloud, also alerts on your phone | Flanders and Brussels | On your computer: what Run needs. In the cloud: a paid Claude plan, GitHub, and Cloudflare at $5 a month. [Other places](docs/deploy.md) |

[Bring it to your region](docs/your-region.md) says what the sun and the daily search need where you live. For AI agents, [AGENTS.md](AGENTS.md) has the same choices with their commands. For everybody else who opens the code, here is [what is in each folder](docs/how-it-works.md#where-things-are).

## Grade a home

Ask about a home anywhere. The skill and `open-house rank` have [notes on buying and renting](docs/notes-sources.md) in Belgium, the Netherlands, Germany, France, the United Kingdom and the United States. Elsewhere they go by what the model knows.

**In your browser:** paste the ad [on this page](https://open-house.bgezer.com/grade-a-home), say what you want, and ask ChatGPT or Claude from there. For another AI chat, copy the prompt. [Grade a home with any AI](docs/any-ai.md) has the way for each app, and how well four models did.

**In ChatGPT,** on the web: open **Plugins**, press the plus button and choose **Add custom MCP server**. Name it Open House, paste `https://mcp.open-house.bgezer.com/mcp` and choose no sign-in. For a card your chat sends us [its text, scores and costs](mcp/README.md#what-your-chat-shares), and we keep no copy. [Every app that takes such an address](mcp/README.md#add-it), Claude too, can then answer with a card like this one, about a made-up condo:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="mcp/pictures/toronto-dark.png">
  <img src="mcp/pictures/toronto-light.png" width="520" alt="A card about a condo in Toronto. Maybe. Only the older ad says the seller pays. With $11,000 left, you can cover one of three $6,200 payments. All three would bring the total to $617,600, or $7,600 over.">
</picture>

**In Claude,** on the web or the desktop: open [Open House in Claude's directory](https://claude.ai/customize/plugins/id/c086a01f-aea5-4627-a0df-d65b645634f3%40anthropic-plugin-directory?via=directory) and press **Add**. Then give Claude the ad, and ask whether the home is worth a visit.

**In Claude Code,** type this line:

```text
/plugin install open-house --marketplace bahadirgezer/open-house
```

**For Codex,** type these two in a terminal:

```bash
codex plugin marketplace add bahadirgezer/open-house
codex plugin add open-house@open-house
```

Then start a new session and name the skill: "Use open-house. Is this home one for us?"

**For Grok Build, which was Cursor until November, and [many other agents](https://github.com/vercel-labs/skills/blob/main/docs/agents.md):**

```bash
npx skills add bahadirgezer/open-house --skill open-house
```

Then paste the ad, add the photos and say what you are looking for. Found another home? Paste its ad into the same chat, and you also get the order to see them in. What you give it goes to the AI that you use. It is all [one prompt](plugins/open-house/skills/open-house/prompt.md), which you can also build into something of your own.

This is from its answer about a made-up flat in Valencia, for a family that has to move in by September 2027:

> **No, 3.** You couldn't live there by September 2027: the sale is bare ownership, and the owner, 76, keeps the right to use the flat for life.
>
> **Doesn't add up**
> - "Se transmite la nuda propiedad… conserva el usufructo vitalicio" (ad 1, near the end): you would own the flat on paper, but could neither move in nor let it until that right ends, normally at the owner's death.

## Rank your own list

One command grades every home in a JSON or CSV file and puts them in order. You need [uv](https://docs.astral.sh/uv/), and [Claude Code](https://code.claude.com/docs/en/setup), signed in. This tries it on five made-up homes:

```bash
curl -o five-homes.json https://raw.githubusercontent.com/bahadirgezer/open-house/main/examples/listings.json
uvx open-house rank five-homes.json \
  --must "Two bedrooms, to live in ourselves" \
  --must "At most €350,000 with everything we have to buy" \
  --prefer "Outside space"
```

It took 15 seconds and $0.14 at list price. It prints the reason for every home. Here I kept one of them:

```text
 88  opportunity  Station flat
 85  opportunity  Top-floor flat
 48  maybe        Garage flat
 20  no           Bright flat
  5  no           Garden flat
     The flat is let and the tenant stays after the sale, so you could not live in
     it.
```

For homes in six countries, our [notes on local rules](docs/notes-sources.md) go along if your list has a `country` column. If all of it is in one of the six, name that one, as in `--country us`. [Your own file, other models, and the same in Python](docs/parts.md#score-and-rank-your-listings).

## Python

This works out what the bright flat costs from the words of its ad, before and after they changed:

```python
from house.ads import cost

# "A parking space in the basement can be bought as an option."
before = "Een staanplaats in de kelderverdieping kan in optie bijgekocht worden (€ 19.000)."
# "Buying a parking space in the basement is compulsory."
after = "De aankoop van een staanplaats in de kelderverdieping is verplicht (€ 19.000)."

print(cost(342000, before).to_pay)
print(cost(342000, after).to_pay)
```

```text
342000
361000
```

It uses no AI model, no key and no network. It goes by patterns in the words, so it can miss a sentence. To install it:

```bash
pip install open-house
```

[Score and rank property listings in Python](docs/parts.md) has an example of every part, such as which ads are of one home, and the hours of sun on any building on earth. You can also [rank the example homes](examples/README.md#rank-the-homes-in-python) by their saved scores.

## Look

[Open the example online](https://open-house.bgezer.com), or run it on your own computer:

```bash
git clone https://github.com/bahadirgezer/open-house
cd open-house
node look.mjs
```

You need [Node](https://nodejs.org) 22 (22.18 or later) or 24, and no account. Open the address it prints. Nothing leaves your computer, and what you change is gone when you stop it with Ctrl-C.

Thirteen of the homes are made up, and two are made after real flats with their details changed. None is for sale.

| | |
|---|---|
| <img src="docs/pictures/what-does-not-agree.jpg" width="260" alt="The sunny flat’s ads disagree on parking, the tenant and the energy label"> | <img src="docs/pictures/sun-in-december.jpg" width="260" alt="The bright flat’s living room in the shade at 12:30 on 21 December"> |
| **The sunny flat.** One ad says that the garage is optional. An older one says you must buy it for €28,000. | **The bright flat.** Its living room gets no direct sun in December. |

[This table](examples/README.md#three-searches-over-the-same-homes) has what the judges wrote about every home, for each of the three buyers.

## Run

This takes one home for sale through every step on your own computer: the ads, the photos, the sun and the judges. You need macOS or Linux, [uv](https://docs.astral.sh/uv/), [Claude Code](https://code.claude.com/docs/en/setup) (signed in), and Node as for Look.

In the `open-house` folder, try this example. The first command starts immediately and usually costs $0.20 to $0.75 at list price.

```bash
uv run python -m house try examples/02-honest-one
node look.mjs out/try
```

After one to three minutes there is a verdict, and the second command shows it on a page.

For a home of your own, this makes the files to fill in:

```bash
uv run python -m house try --new my-homes/first
```

Write your wishes in `my-homes/wishes.md`. Fill in `my-homes/first/ad.toml`, including the country if outside Belgium. Put photos in `my-homes/first/photos/` and places that matter to you in `my-homes/hunt.toml`. Then run the two commands above, with `my-homes/first` in place of the example.

**Outside Belgium,** look at a made-up flat in Porto first, with two ads in Portuguese. `node look.mjs examples/elsewhere/porto` shows what came of it and asks no model.

- **What leaves your computer.** The ads, photos and wishes go to Claude. For a home in Flanders or Brussels, the address goes to the official address register, and the map services are asked about that spot. If you add `--maps` to the second command, they also see which part of the map you look at. No property site is asked for anything: you copy the ad yourself.
- **Who pays.** If Claude Code is signed in with a Claude plan, it counts towards the plan. If it is signed in with an API account, that account is billed. Add `--key` to bill the key in `ANTHROPIC_API_KEY` instead. Nobody has tried a whole home that way yet.
- **The hours of sun** need a street and number in Flanders or Brussels. They stand beside the verdict and don't change it, since the judges don't see them. For a building anywhere else you can [work them out in Python](docs/parts.md#hours-of-sun).

## Hunt

Hunt looks at the property sites you choose every day, for homes in Flanders and Brussels. It judges the new ones and shows them on a site of your own. You host it yourself, as I don't run searches for other people. For another region, [this is what it takes](docs/your-region.md).

Try the daily search on your own computer, without Cloudflare or GitHub. It needs what Run needs. In the folder `open-house`:

```bash
uv run python -m house setup --local --example
uv run python -m house run
```

The first command makes the site, puts two made-up homes in it and shows its address and password. The second lets the judges see the homes. It takes about two minutes and counts towards your Claude plan, for some $0.55 at list price.

Once you have [your own search](docs/hunt.md#your-own-search) in it, this lets your computer search every day:

```bash
uv run python -m house daily --at 8:00
```

For alerts on your phone, and a search that goes on while your computer is off, I use a scheduled task in Claude and a site on Cloudflare:

```mermaid
flowchart LR
  subgraph claude["Claude: a scheduled task"]
    run["The run:<br/>collects, reads, judges"]
  end
  subgraph cf["Cloudflare: your account"]
    worker["The site: a Worker"] <--> db[("Database: D1")]
  end
  sites[Property sites<br/>that you switched on] --> run
  open[Address registers<br/>and maps] --> run
  repo[Your private repository<br/>on GitHub] --> run
  run <--> worker
  open --> worker
  worker --> phone[Your phone]
  phone -->|your wishes and answers| worker
```

[Hunt, step by step](docs/hunt.md) has both ways, and a sentence that lets your AI agent do it. [Where to run it](docs/deploy.md) has the others, such as a small Linux machine with Docker, at home or at AWS, Google Cloud or Azure, with what each costs.

- **Property sites.** All [readers](docs/sources.md) are off until you switch one on. Check the site's terms first.
- **Your Claude plan.** A day's run can use more of it than one home does: [what a day takes](docs/how-it-works.md#what-a-day-takes).
- **What has been tried.** On a Mac I tested the trial from scratch, and saw a run begin by itself at the time that was set. I haven't let it go on for days. I also made and removed a site on a Cloudflare account that I already had. I haven't tested the cloud setup on a new account, its scheduled task or the alerts on a phone.

## How it works, and what it misses

[How it works](docs/how-it-works.md) follows a home from its ads to your phone. [How the judges are measured](docs/judges.md) has the tests and the mistakes. On 89 made-up homes an earlier prompt got 79% fully right and Open House's judges got 67%.

I wrote about [why I built Open House](https://bgezer.com/writing/bright/), [how I designed it](https://bgezer.com/writing/open-house-system/) and [whether one prompt can replace it](https://bgezer.com/writing/six-weeks/).

## Questions and changes

This is one person's project. I read every issue, and an answer may take days.

- **Something is wrong, or not clear?** [Open an issue](https://github.com/bahadirgezer/open-house/issues). Everybody can read it, so leave out your address, your passwords and your tokens.
- **You found a hole, or something private in here?** Please don't open an issue. [SECURITY.md](SECURITY.md) says where to write.
- **You want to add something?** [A first change](CONTRIBUTING.md#a-first-change-in-half-an-hour) takes half an hour. You can [add a rule or a country](CONTRIBUTING.md#notes-on-buying-or-renting-where-you-live). The release notes name everybody who contributes.

The commits here were replayed from a private repository, and only a release is expected to run. [More on the history](CONTRIBUTING.md#the-history).

## Licence

© 2026 Bahadir Gezer. [MIT](LICENSE) covers the code and the made-up ads, wishes and streets. [NOTICE.md](NOTICE.md) lists the exceptions. One matters if you use the site for business: the satellite picture is for non-commercial use only.
