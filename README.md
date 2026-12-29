# House Hunt

I spent six weeks building House Hunt to find a home to buy in Flanders or Brussels. It collects property ads and works out which ones describe the same home. When ads disagree, House Hunt works out where it can which facts to use, and shows why. AI judges check the home against your wishes, and the site can alert you by phone.

[Look at the fifteen example homes online](https://open-house.bgezer.com). None is for sale: thirteen are made up, and two are made after real flats with their details changed. Start with the bright flat. All you need is a browser.

I wrote about [why I built House Hunt](https://bgezer.com/writing/bright/) and [how I designed it](https://bgezer.com/writing/house-hunt-system/).

| | |
|---|---|
| ![The sunny flat’s ads disagree on parking, the tenant and the energy label](docs/pictures/what-does-not-agree.jpg) | ![The bright flat’s living room in the shade at 12:30 on 21 December](docs/pictures/sun-in-december.jpg) |
| **The sunny flat.** One of the three ads says the garage is optional. An older ad says you must buy it for €28,000. | **The bright flat.** The asking price stayed at €342,000. Nine days after the first ad appeared, the €19,000 parking space became compulsory. That brought the total to €361,000. The living room gets no direct sunlight in December. |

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
  j1 -->|opportunity| j2[Second judge]
  j2 --> site[Site] -->|if the home meets the alert rules| phone[Your phone]
  sides --> page[The home's page]
  j1 --> page
  j2 --> page
```

In a daily search, most homes are judged before the photos are sorted by room. A home’s page shows the hours of possible direct sunlight where they are known. They ignore clouds, and the judges never see them.

| The example | |
|---|---|
| **What goes in** | 15 homes, 19 ads and 103 photos |
| **What comes out** | A verdict on each home and a list of 140 rooms and spaces. The photos show 71. The other 69 come from the text of the ads. House Hunt gives a direction for 48 of the 140. |
| **What it takes** | Lena and Tom’s 15 homes took 71 model calls, worth $6 at list price. The other two searches and follow-ups added 43 calls. |

House Hunt works only in Flanders and Brussels. I don’t run searches for other people, so you or someone you know will need to set it up for your own search.

| | What you get | What you need |
|---|---|---|
| **[Look](#look)** | The fifteen homes and three searches | A browser for the online example, or Node to run it locally |
| **[Run](#run)** | A verdict on one home from ads you copy yourself | uv and Claude Code, signed in. Your ads, photos and wishes go to Claude. |
| **[Hunt](#hunt)** | A daily search of the [property sites you choose](docs/sources.md) and alerts on your phone | A paid Claude plan, GitHub, Cloudflare at $5 a month and a phone |

See [how it works](docs/how-it-works.md) and [what the judges missed](docs/judges.md).

## Look

[Open the example online](https://open-house.bgezer.com) or run it on your computer with these commands.

```bash
git clone https://github.com/bahadirgezer/open-house
cd open-house
node look.mjs
```

You need [Node](https://nodejs.org) 22 (22.18 or later) or 24. Open the address it prints. Nothing leaves your computer. Changes are lost when you stop it with Ctrl-C.

Try **Garage** in **All homes**. It includes indoor spaces and those whose location is unclear, and shows when a space costs extra.

The price in **All homes** includes the extras that you must buy with the home, as far as House Hunt recognises them in the ads. If none of them is a parking space, it also includes an optional garage, or a space that could be one. The line below shows how the amounts add up.

On the bright flat’s page, look in its history for the words of the ad before and after the change. Open **How it was worked out** to see which facts count. Look keeps the original verdicts and shows how House Hunt settles disagreements today.

The same fifteen homes were judged for three searches, to show how much the wishes matter:

| | Who they are | What they look for |
|---|---|---|
| **Lena and Tom** | A couple with a baby coming | A home near a station, with a place for the car |
| **Robin** | One person, who takes the train | A finished home that uses little energy |
| **Nele and Wout** | Two children and a car | A house with a garden, in a quiet street |

One house with a garden is 4.7 km from the station. Lena and Tom set a limit of 4 km, so their search would have dropped it before judging. Nele and Wout’s judges ranked it first. You can read what the judges wrote about every home for every search in [this table](examples/README.md#three-searches-over-the-same-homes).

## Run

This takes one home through the reading, the sun and the judges, on your own computer. You need macOS or Linux, [uv](https://docs.astral.sh/uv/), and [Claude Code](https://code.claude.com/docs/en/setup), signed in. To see the result you need Node, as for Look.

Try an example home first, in the folder `open-house`:

```bash
uv run python -m house try examples/02-honest-one
```

It tells you the likely cost before it starts, and takes a few minutes. You get a verdict. Where the photos and maps give enough clues, you also get an estimate of which way a room faces.

For a home of your own, this makes the files to fill in:

```bash
uv run python -m house try --new my-homes/first
```

```text
my-homes/
  wishes.md            what you want, in your own words
  hunt.toml            the places that matter to you
  first/ad.toml        the home, and each of its ads
  first/photos/        the ad's photos: 01.jpg, 02.jpg ...
```

You have to write something in `wishes.md`, because the judges go by it. In `ad.toml`, give the street and house number if you know them. Without an address, Run cannot identify the building, estimate sunlight or calculate distances to your places. If the home is advertised twice, put both ads in. Then run these commands.

```bash
uv run python -m house try my-homes/first
node look.mjs out/try
```

The second command shows the home on the same pages as the example. Add `--maps` to it to see the map around the home.

For a home that scores 65 or more, **Things to check** can show up to five things to ask the agent or look at on a visit. Each comes with the words of the ad or a photo that prompted it.

- **What leaves your computer.** The ads, photos and wishes go to Claude. The address goes to the official address register of Flanders or Brussels, and the program asks the map services about that spot. With `--maps`, the services also see which part of the map you look at; the command lists them.
- **Who pays.** It counts towards the plan that Claude Code is signed in with. Add `--key` to bill the key in `ANTHROPIC_API_KEY` instead. Nobody has tried a whole home that way yet.
- **No property site is asked for anything.** You copy the ad yourself.

## Hunt

Hunt collects ads every day and shows the homes on your own site.

A day’s run can use more of your Claude plan than the example. It has 90 slots for assessments and 27 for final calls. Two readers check photos for up to 20 homes. A third can check disagreements. Estimating room directions for up to 20 homes takes more calls, as do retries and second assessments of borderline cases. The session also reads its context again at each step.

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

You can try a run on your computer with two made-up homes and no Cloudflare account. The run is then a Claude Code session in your terminal, and the site and its database run beside it.

[Hunt, step by step](docs/hunt.md) has both. In short, for the real one: make a private repository, let `house setup` make the site, write your search and your wishes, switch on the property sites you want, make the scheduled task, and add the site to your phone. Then answer "Teach it your taste" for a few homes and choose **Done, turn pushes on**. Your phone stays silent until you have done that.

I tested the local setup from scratch and created and removed a site on an existing Cloudflare account, but I haven’t tested the [full cloud setup](docs/hunt.md#in-the-cloud) on a new account.

The readers for the [property sites](docs/sources.md) are off by default. Check each site’s terms before you switch it on.

What there is depends on the region:

| | Flanders | Brussels |
|---|---|---|
| Collecting ads, and judging | Yes | Yes |
| Estimates of sunlight and room directions | Yes | Yes |
| Road noise | Yes, map of 2021 | Yes, map of 2016 |
| Flooding by rain | Yes | No map |
| The plot of land | Yes | No map |

## Tests

There are more than 4,000, for the program and the site.

```bash
uv run pytest -q
(cd site && corepack pnpm install --frozen-lockfile && corepack pnpm test)
```

Some tests run only in the author's private copy, because they stand on real pages and real homes: how the readers read, how a wrong address is mended, what the map services answer.

## History

The commits here were replayed from a private repository, file by file, each at the bytes of the release. A commit's date is not when its content was finished: for most files it is the day they were first written, and they hold what they held at the release. A commit in the middle is not expected to run; only a release is.

## Questions, changes and mistakes

This is one person's project. Nothing is promised: no support, no answer by a certain day.

- **Something is wrong, or not clear?** [Open an issue](https://github.com/bahadirgezer/open-house/issues). Leave out your own address, your passwords and your tokens: everybody can read an issue.
- **You found something private in here?** Open an issue that names the file and the line, and do not repeat what it says.
- **You have a change?** It is taken over by hand into the private repository, and comes out with the next release, with your name in the message.

## Licence

© 2026 Bahadir Gezer. **[MIT](LICENSE) covers the code and the made-up ads, wishes and streets.** The exceptions are listed in [NOTICE.md](NOTICE.md). One of them matters if you use the site for business: the satellite picture is for non-commercial use only.
