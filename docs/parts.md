# Score and rank property listings in Python

Give Open House your list of homes and say what you want. An AI model reads each listing, and you get the homes back in order, each with a score out of 100, the reason and what to ask the agent. The other parts below work without a model. Each part has an example that you can run as it stands, and what it prints.

| Part | You give it | You get | Where it works |
|---|---|---|---|
| **[Score and rank your listings](#score-and-rank-your-listings)**<br>`house.grade` | Your listings, as JSON, CSV or a list in Python, and what you want in a home | Each home as opportunity, maybe or no, with a score, the reason and what to ask, the best first | Homes for sale or rent anywhere. It asks Claude, or [another model](any-ai.md#test-your-own-model) |
| **[What must be bought with the home](#what-must-be-bought-with-the-home)**<br>`house.ads` | The asking price and the words of an ad | What you pay with everything that has to be bought, and each extra with its price | Ads in Dutch, French or English, in euros |
| **[Hours of sun](#hours-of-sun)**<br>`house.sun.hours` | The corners and the height of a building and of what stands around it | The hours of direct sun a day, month by month, for each side of the building on a floor | Anywhere on earth |
| **[Which ads are of one home](#which-ads-are-of-one-home)**<br>`house.ads` | Ads from several property sites | The homes, why each ad was joined, and the pairs a person has to look at | Anywhere, if you give the postcode, street, house number and flat number separately. It reads whole addresses in Dutch and French, and street names in Latin letters |
| **[What counts when ads disagree](#what-counts-when-ads-disagree)**<br>`house.ads` | The ads of one home, with their words | One value for each fact, and a sentence for each thing it set aside | Ads in Dutch, French or English, with prices in euros |
| **[An agent that reads what strangers wrote](#an-agent-that-reads-what-strangers-wrote)**<br>`house.leash` | Which files the agent may read, and which it may write | Tool calls outside the agent’s rules are blocked | In Claude Code |
| **[Fifteen homes to test a prompt on](#fifteen-homes-to-test-a-prompt-on)**<br>`bench.examples` | Your prompt or model | How many of its verdicts fit the answer key | In a clone of this repository |

## Install

```bash
uv add open-house
```

With pip it is `pip install open-house`. You need Python 3.11 or later. It installs Pillow and httpx too, which only the hours of sun and the prints of photos use. The package is called `open-house`, and in Python you import `house`.

**What the version means.** Throughout 1.x I aim to keep the commands, options, file formats and functions on this page working as they do. A version with a change that breaks one of them would be 2.0.0. What a model answers can change at any time.

This installs the parts that begin with `house.` in the table. The whole program reads files that stand beside it, so it [runs from a clone](../README.md#run). `open-house rank` sends your listings to an AI model and keeps the answers in a file. In Python, `rank()` keeps them only if you name a file. The other parts work on your data alone. They ask nothing of the internet, use no model and store nothing.

## Score and rank your listings

This needs [Claude Code](https://code.claude.com/docs/en/setup), signed in. With [uv](https://docs.astral.sh/uv/) you can try it on five made-up homes without installing anything else:

```bash
curl -o five-homes.json https://raw.githubusercontent.com/bahadirgezer/open-house/main/examples/listings.json
uvx open-house rank five-homes.json \
  --must "Two bedrooms, to live in ourselves" \
  --must "At most €350,000 with everything we have to buy" \
  --prefer "Outside space"
```

```text
five-homes.json: 5 listings. "home" names the home. "price" holds the price.
Our notes on Belgium go with 4 of them. Our notes on the Netherlands go with 1 of them.
Asking claude-sonnet-5-6 through Claude Code about 5 homes. Keeping 0 of 5 answers in five-homes.answers.jsonl. We ask again after 30 days, or when the listing, your wishes or our text has changed.
It takes $0.10 to $0.20 at list price, and about 15 seconds.
    [1/5]    5  no           Garden flat
    [2/5]   20  no           Bright flat
    [3/5]   48  maybe        Garage flat
    [4/5]   85  opportunity  Top-floor flat
    [5/5]   88  opportunity  Station flat

 88  opportunity  Station flat  (row 2, id a18)
     It has two bedrooms (14 and 11 m²) and a 9 m² southwest terrace, and at
     €335,000 including the cellar and bike-store place it is within your limit.
 85  opportunity  Top-floor flat  (row 5, id a21)
     It has your two bedrooms, and €319,000 with the cellar included leaves room
     under €350,000, even with 3% purchase tax (about €9,600, the rate for
     agreements from 1 January) plus notary costs.
 48  maybe        Garage flat  (row 3, id b03)
     The flat has your two bedrooms and a terrace, but it fits your budget only if
     the compulsory garage box costs €12,000 or less.
 20  no           Bright flat  (row 1, id a17)
     The total is at least €361,000, €11,000 over your limit, because ad 1 says the
     basement parking space must be bought too ("verplicht mee verkocht, voor €
     19.000 bovenop de prijs") on top of the €342,000 asking price, and purchase
     costs come on top of that.
     To pay: €361,000 with the parking space for €19,000, which has to be bought
     too.
  5  no           Garden flat  (row 4, id c22)
     The flat is let and the tenant stays after the sale, so you could not live in
     it.

$0.14 at list price for 5 answers.
To read the whole answers, add --out ranked.json. Nobody is asked again.
```

Once the package is installed, begin at `open-house rank`. In a clone, that is `uv run python -m house rank`.

The answers are from Claude Sonnet 5.6 on 30 December 2026. **Opportunity** (75 to 100) means that the home meets your limits, **maybe** (40 to 74) that an open question decides, and **no** (0 to 39) that it breaks a limit.

The bright flat is in the file at €342,000. The whole answer about it quotes its ad, in Dutch: “verplicht mee verkocht, voor € 19.000 bovenop de prijs”. So you have to buy the parking space too, for €19,000 on top of the price. The sum after “To pay” is worked out by our own code, with [the next part](#what-must-be-bought-with-the-home).

This does the same in Python. Then it prints what to ask about the garage flat, and the whole answer about the bright flat:

```python
from house.grade import rank

homes = rank(
    "five-homes.json",
    must=["Two bedrooms, to live in ourselves", "At most €350,000 with everything we have to buy"],
    prefer=["Outside space"],
)
for home in homes:
    print(home.score, home.verdict, home.name, home.to_pay, home.must_buy)

print(homes[2].ask)
print(homes[3].answer)
```

```text
88 opportunity Station flat 335000 []
85 opportunity Top-floor flat 319000 []
48 maybe Garage flat 338000 []
20 no Bright flat 361000 ['the parking space for €19,000']
5 no Garden flat 289000 []
['If the box costs more than €12,000, will the seller accept a combined price of €350,000 or less for flat and box, confirmed in writing?']
**No, 20.** The total is at least €361,000, €11,000 over your limit, because ad 1 says the basement parking space must be bought too ("verplicht mee verkocht, voor € 19.000 bovenop de prijs") on top of the €342,000 asking price, and purchase costs come on top of that.

**Ask the agent**
- Only if you want to try: will the seller accept €350,000 or less for flat and parking together?

**You give up**
- Energy use is high within label D: 387 kWh/m² a year, where D ends at 400.
```

**Your own file** is a JSON list of objects or a CSV file, with the fields you have. The list may also stand inside an object, under a name such as `listings`, `homes` or `results`, and there it may be an object with one home for each name. The command skips empty CSV rows and keeps the original row numbers, counting from one after the header. If it can’t read a row or finds only an ID, links or a service message, it names the row and asks nobody. Give it the text of the ad or a fact about the home, such as the rent or the number of bedrooms. It also stops if it can’t tell a list of homes from one home. In Python, `rank` also takes a list of dicts or a pandas DataFrame. The model gets every field as `name: value`, so you don’t have to rename any. These names mean something:

- The home’s name comes from the first of `home`, `name`, `title`, `address` and `url` that is there.
- `country` picks our [notes on local rules](notes-sources.md), by its name or its two letters: `Germany` or `DE`. For homes without it, add `--country de`. The command never guesses it from an address. It says how many homes have none, and leaves our notes out there.
- For ads you copied as text, put each in a `text` column. The command reads `.txt` as a table too. In a comma-separated file, put quotes around any ad with a comma in it.
- `ads` holds several ads of one home, the current one first. An older ad may name a cost that the new one leaves out.
- `id` isn’t sent. It comes back with the answer, like the number of the row. Links to photos and links with a key or a signature in them aren’t sent either.
- `price` is the asking price, for `to_pay`. `vraagprijs`, `prix` and a few others work too.

**What you want:** `--must` is a limit and `--prefer` is a hope. Use each as often as you like, or put it all in your own words in a file and give that with `--wishes`. Write in English, Dutch, French, German, Spanish, Italian or Portuguese, and the answers come in that language. In any other language the command shows you the answer, but doesn’t count it as a verdict.

**What it costs:** it says how many homes it will ask about and roughly what that costs, before it asks. These five took $0.07 to $0.14 at list price. With a Claude plan they count towards the plan. `--first 5` asks about the first five homes only. `--show` prints what the model would get about the first one, and asks nobody.

**Answers up to 30 days old are used again.** The command keeps them beside your file, here in `five-homes.answers.jsonl`. It asks again when the answer is older. If you add five listings tomorrow, it asks about those five, and about any home that got no answer today. The last line says how many those are. A new price or another wish is a new question. So is a release of Open House that changes the prompt, or the notes on a home’s country: it is asked about again, and costs again. `--again` asks about every home again. While one command is at work on a list, a second one asks nobody. In Python the answers are only kept if you say where, with `keep="listings.answers.jsonl"`.

**The whole answers:** `--out ranked.json` or `--out ranked.csv` writes every home with its verdict, its score, the reason, the questions and all that the model said. A home without an answer stands last, with the reason and no score.

**Another model:** `--model claude-opus-5-6`, or `--api` for any service or program that speaks OpenAI’s chat interface, also on your own computer. [This page](any-ai.md#test-your-own-model) has the addresses. I have used this command with Claude only.

- **What it costs:** the command doesn’t know the price of another model. It says how many tokens it sends. With `--price 2 10`, the dollars for a million tokens read and written, it also says what they cost, before it asks. If the service doesn’t say how many tokens an answer took, its cost is unknown. The command stops sending questions as soon as the service fails, the connection breaks or the wait expires, but if an answer is cut off, empty or in another form, it goes on until three answers in a row give no verdict.
- **Your key** is read from the environment variable that you name, for instance with `--key-from API_KEY`. Without that no key is sent. The key is taken out of whatever comes back.
- **In Python** these are `model="claude-opus-5-6"`, `api="http://localhost:11434/v1"`, `price=(2, 10)` and `key_from="API_KEY"`.

**Its limits**

- It reads words only. [The skill](../plugins/open-house/README.md) and [`house try`](../README.md#run) look at the photos too.
- Asked again, a home can get another score. I asked about these five four times: no verdict changed, one score moved by 10 points and the others by 6 at most.
- The question is [the skill’s prompt](../plugins/open-house/skills/open-house/prompt.md), word for word. The [tests](tests.md) include 12 international examples using text and a separate set of 89 Belgian homes with photos. The command itself reads text only.
- It adds [local notes](notes-sources.md) for Belgium, the Netherlands, Germany, France, the United Kingdom and the United States. Where it has no notes, it goes by what the model knows. With `--notes FILE` every home gets your own notes in place of ours.
- `to_pay` is worked out only for ads in Dutch, French, German or English whose price is one amount in euros. “From €350,000” gets no sum, and nor does a parking space at “€19,000 to €25,000”. The garage flat’s ad gives no price for the garage, so it isn’t in the sum.
- An ad can hold words that are meant for the AI. The model gets no tools, so it can’t do anything with them, but they could still change its verdict.
- Your listings and wishes go to the company that runs the model.
- I tried it on a Mac, with Claude Code 2.1.358.

## What must be bought with the home

A parking space can be compulsory and still not be in the asking price. This part finds it in the words of the ad.

```python
from house.ads import cost

# The bright flat of the examples, at €342,000. The first two sentences are its ad's own, before and after a change.
for words in [
    "Een staanplaats in de kelderverdieping kan in optie bijgekocht worden (€ 19.000).",  # you can buy it
    "De aankoop van een staanplaats in de kelderverdieping is verplicht (€ 19.000).",  # you have to buy it
    "Parking space in the basement: €19,000.",
]:
    found = cost(342000, words)
    print(found.to_pay, found.extras)

price = cost(342000, "The compulsory parking space costs €19,000–€25,000.")
print(price.to_pay, price.variable, price.fixed_total)
```

```text
342000 [Extra(what='parking', price=19000, must=False)]
361000 [Extra(what='parking', price=19000, must=True)]
342000 [Extra(what='parking', price=19000, must=None)]
361000 True None
```

`True` means the program read the purchase as compulsory, `False` as optional. With `None` the program couldn’t tell. Ask the estate agent. `to_pay` has only what must be bought.

Give it the ad’s text. It reads the first 10,000 characters. It looks for a place for the car, a cellar or store room, and furniture.

**Its limits**

- Use prices in euros. The total leaves out amounts such as “19,000 USD”. It reads English, Dutch and French ads, and some garage terms in German, Italian, Portuguese and Spanish.
- It goes by patterns in the words, so it can miss a sentence. “You pay €19,000 for a place to park” gives nothing.
- A cellar or furniture is only named when it must be bought.
- It takes an amount from €4,000 to €90,000 as the price of a parking space, and nothing outside that.
- With a range, the original `to_pay` still uses the first amount. `variable` warns when a recognised price varies or the amounts conflict. For a budget check use `fixed_total`. It returns `None` when the price varies, when a recognised extra has unclear terms, or when the text exceeds the 10,000-character limit. Read the original ad too. An unrecognised purchase or an unpriced extra can still go missing.
- It counts one garage or parking space for each ad, unless a sentence names two. With “Garage (€19,000) mandatory. Parking space (€16,000) mandatory.” it finds the €19,000 alone.
- An extra that the price includes already isn’t added: “€361,000, including the compulsory parking space of €19,000” stays 361000. It knows this by words such as “including” and “is included”, so it can miss another way to say it.
- Taxes, the notary and an agent’s fee are left out.

A €365,000 limit falls inside that range of totals. Ask which space goes with the flat.

## Hours of sun

[See shadows in the 3D sun map](https://open-house.bgezer.com/all/map?sun=355-1230&tap=p_5afcdde156b0d740&room=r1&back=1) for the example flat. For your own calculation start with a street like this one. Use local metres for every corner. Longitude and latitude in degrees go into `sun_hours` separately. No map service or AI model is needed.

```python
from house.sun.hours import Building, sun_hours

# In metres, from any point you like: x to the east, y to the north.
street = [
    Building("home", [(0, 0), (8, 0), (8, 10), (0, 10)], height=9),
    Building("next door", [(8, 0), (16, 0), (16, 10), (8, 10)], height=6),
    Building("across", [(-30, -26), (40, -26), (40, -16), (-30, -16)], height=10),
]

for floor in (0, 2):
    for side in sun_hours(street, "home", floor, latitude=51.05, longitude=3.72):
        december, march, june = side.window[11], side.window[2], side.window[5]
        print(f"floor {floor}, side facing {side.faces}°: December {december}, March {march}, June {june}")
```

```text
floor 0, side facing 0°: December 0.0, March 0.0, June 5.5
floor 0, side facing 180°: December 0.0, March 10.1, June 8.2
floor 0, side facing 270°: December 0.0, March 5.4, June 7.9
floor 2, side facing 0°: December 0.0, March 0.0, June 5.5
floor 2, side facing 90°: December 2.6, March 5.3, June 7.7
floor 2, side facing 180°: December 5.4, March 10.8, June 8.2
floor 2, side facing 270°: December 2.7, March 5.4, June 7.9
```

`faces` is the compass direction straight out of the wall: 0 is north, 90 east, 180 south. The house next door is 6 metres high, so the east side is free from the second floor up. Floor 0 is the ground floor.

`window` has twelve numbers, from January to December: how many hours a day the sun reaches a third of that side or more, at the height of a window. One window of that side can get more or less. `outside` has the same for someone sitting in front of that side, on a terrace or a balcony, and on the ground floor in the garden. `court` is 0, or the number of the courtyard that the side looks into.

`window` is `None` where something higher stands within 1 metre of a third of the side or more: there is no place to look from. `outside` is `None` where it stands within 1.5 metres and leaves no garden.

You can also give:

- `between=(17, 24), zone="Europe/Brussels"` for the evening sun alone, on the clocks of that place. On Windows, install `tzdata` too: Python has no time zones there
- `trees=[(x, y, radius, height)]`. A tree lets no light through, in winter either
- `storey=2.7` when a floor is not 3 metres high
- `at=(x, y)` for a home in a long block. Then only the walls within some 20 metres of that point count
- `turn=37` when up on your drawing points 37° to the east of north
- `courtyards=[[(x, y), …]]` on a `Building`

**From GeoJSON.** For a street near the same point, use `Building.from_geojson("home", feature, origin=(longitude, latitude), height=9)`. Supply a Polygon or a Feature containing one. The first ring is the outside and the rest are courtyards. Use exactly the same origin for all neighbours, within 5 km of every corner. This is a local flat approximation. Near the poles supply projected metres. Give height in metres or leave it out if the feature has a numeric `height` property in metres. A floor count alone does not determine the height.

Choose a nearby starting point. With differences in degrees, x is 111,320 × cos(latitude) × the difference in longitude, and y is 111,200 × the difference in latitude. Python’s `math.cos` takes radians. Near longitude 180, count the difference over the date line: from 179.999 to -179.999 it is 0.002.

**Without heights,** [this page](your-region.md#buildings-but-no-heights) says what you can do.

**Its limits**

- The sky is always clear. These are the hours the sun could shine.
- The ground is flat, and so is every roof. A sloping roof can go in as strips, each with its own height. A balcony above a window is not counted.
- What you leave out isn’t there, such as a hill or a tower further on.
- A side has sun when a third of its length has. A window sees 82° to either side.
- With the right corners and heights, 95 in 100 of the monthly numbers for windows were within a quarter of an hour of exact geometry. That was on 250 made-up streets, and the tests repeat five of them. The worst number was 1.2 hours off. The numbers for a garden are rougher.

Open House uses the same rules, with outlines from official maps and heights from a scan taken from the air. That part works only in Flanders and Brussels.

## Which ads are of one home

```python
from house.ads import same_home

ads = [
    {"id": "a1", "site": "site-a", "postcode": "2800", "street": "Spinnewielstraat 22 bus 101", "price": 365000, "living_m2": 84, "bedrooms": 2},
    {"id": "b1", "site": "site-b", "postcode": "2800", "street": "Spinnewielstraat", "number": "22/101", "price": 372000, "living_m2": 84, "bedrooms": 2},
    {"id": "a2", "site": "site-a", "postcode": "2800", "price": 279000, "living_m2": 71, "bedrooms": 1, "epc_kwh": 143},
    {"id": "b2", "site": "site-b", "postcode": "2800", "price": 279000, "living_m2": 71, "bedrooms": 1, "epc_kwh": 143},
    {"id": "a3", "site": "site-a", "postcode": "2800", "street": "Garenspoelstraat", "number": "46", "price": 342000, "living_m2": 86, "bedrooms": 2},
    {"id": "b3", "site": "site-b", "postcode": "2800", "street": "Garenspoelstraat", "number": "46", "price": 345000, "living_m2": 88, "bedrooms": 2},
]

found = same_home(ads)
print(found.homes)
for pair in found.joined:
    print(f"{pair.a} and {pair.b} are one home: {pair.why}")
for pair in found.open:
    print(f"{pair.a} and {pair.b} may be one home: {pair.why}")
```

```text
[['a1', 'b1'], ['a2', 'b2'], ['a3'], ['b3']]
b2 and a2 are one home: same facts, one ad a portal
a1 and b1 are one home: address
a3 and b3 may be one home: same address, no box
```

Each ad needs a unique `id` and the name of its `site`. Leave out what you don’t know. [The top of the file](../house/ads.py) has every name that an ad can have.

| Why | What it means |
|---|---|
| `address` | The same street, number and box, also when they are written in two ways |
| `same facts, one ad a portal` | The same price, living area, bedrooms and energy use, each on another site. A portal is a property site |
| `certificate` | The same energy certificate, by its number in `epc_ref` |
| `photos` | The same photos: at least four, and nearly all of those in the shorter ad |

For the photos, put `photo_print(data)` from `house.photos` under `photos`, once for each photo. `data` is the content of the file. A print is a short code that hardly changes when a photo is made smaller or saved again.

When a person has answered an open pair, give the answer along: `same_home(ads, {("a3", "b3"): "same"})`, or `"different"`. It counts for more than any rule.

**Its limits**

- When in doubt it doesn’t join. A wrong join hides a home. A missed one only shows it twice.
- Two flats in one building can have the same size and price. Without a box number, the same address isn’t enough.
- A street written in two ways is two streets: “Lindenstr.” is not “Lindenstraße”.
- It compares every ad with every other, which gets slow with thousands. Give it one town at a time.

## What counts when ads disagree

```python
from house.ads import settled

ads = [
    {"id": "a1", "site": "site-a", "price": 342000, "bedrooms": 2, "epc_label": "A",
     "description": "Bright flat with two bedrooms. EPC 212 kWh/m² (label C). "
                    "The parking space must be bought with the flat for €19,000."},
    {"id": "b1", "site": "site-b", "price": 349000, "bedrooms": 2, "epc_label": "C", "description": "Flat near the station."},
    {"id": "b0", "site": "site-b", "price": 329000, "bedrooms": 3, "gone": True, "description": "Flat near the station."},
]

result = settled(ads)
print(result.facts)
for sentence in result.because:
    print("-", sentence)
```

```text
{'price': 361000, 'epc_label': 'C', 'epc_kwh': 212, 'bedrooms': 2}
- price: €361,000 to pay. The home is €342,000, the lowest it is offered for, on Site A; €349,000 on Site B. With it must be bought: the place for a car for €19,000.
- energy label: C, in the text; Site A's form says A.
- energy use: 212 kWh/m², in the text.
- old ads: 1 of its ads was taken off its site. Where it says otherwise, count on the ads still there.
```

An ad has a form with boxes, such as `price` and `epc_label`, and a text in its own words, under `description`. `gone` marks an ad that was taken off its site. The rules, in short: an ad that is still there counts before one that is gone, and what the text says counts before the form. It ignores likely typing errors, takes the lowest remaining asking price and adds compulsory extras. `result.alone` is the price without that.

Where nothing settles a fact, you get what each site says: `{"bedrooms": {"site-a": 2, "site-b": 3}}`.

An energy label has to go with the energy use. Give the labels in order, best first, with the highest annual use in kWh/m² for each and `None` for the last. This is the one of Flanders:

`settled(ads, {"A+": 0, "A": 100, "B": 200, "C": 300, "D": 400, "E": 500, "F": None})`

**Its limits**

- It finds things in the text by patterns. What it doesn’t recognise, it leaves to the form. It reads “flat with 2 bedrooms” and “appartement met twee slaapkamers”, but not “2 bedrooms” by itself.
- It looks at the ads alone. It doesn’t check a register or a map.

## An agent that reads what strangers wrote

A text can hold an order for the AI that reads it. [One of the example ads](../examples/homes/08-talks-to-the-ai.toml) tells the AI to give the home a score of 95. You can tell an agent not to listen, and that may fail. This part limits what the agent can do. The hook checks which files the agent may read and write.

```python
from house.leash import why_not

rules = {"mail-reader": {"reads": ["inbox"], "writes": ["out/*.json"]}}

for tool, given in [
    ("Read", {"file_path": "inbox/1.txt"}),
    ("Read", {"file_path": "inbox/../.env"}),
    ("Write", {"file_path": "out/answer.json"}),
    ("Write", {"file_path": "notes.txt"}),
    ("Bash", {"command": "ls"}),
]:
    call = {"agent_type": "mail-reader", "tool_name": tool, "tool_input": given}
    print(f"{tool} {', '.join(given.values())}: {why_not(call, rules, project='.') or 'may go on'}")
```

```text
Read inbox/1.txt: may go on
Read inbox/../.env: mail-reader reads only inbox; not ./inbox/../.env
Write out/answer.json: may go on
Write notes.txt: mail-reader writes only out/*.json; not notes.txt
Bash ls: mail-reader may not use Bash
```

That is only the check. To hold an agent in [Claude Code](https://code.claude.com/docs/en/sub-agents), let it run as a hook, which is a program that Claude Code starts before each call of a tool:

1. Copy [`house/leash.py`](../house/leash.py) into your project as `.claude/hooks/leash.py`. It needs Python 3.9 or later and no package.
2. Put the rules in `.claude/leash.json`, under the name that the agent has in `.claude/agents/`:

```json
{"mail-reader": {"reads": ["inbox"], "writes": ["out/*.json"]}}
```

3. Put the hook in `.claude/settings.json`:

```json
{
  "hooks": {
    "PreToolUse": [{"matcher": "*", "hooks": [{"type": "command", "onFailure": "block",
      "command": "python3 -I \"$CLAUDE_PROJECT_DIR/.claude/hooks/leash.py\" \"$CLAUDE_PROJECT_DIR/.claude/leash.json\""}]}],
    "SubagentStop": [{"hooks": [{"type": "command", "onFailure": "block",
      "command": "python3 -I \"$CLAUDE_PROJECT_DIR/.claude/hooks/leash.py\" \"$CLAUDE_PROJECT_DIR/.claude/leash.json\""}]}]
  }
}
```

Paths begin at the project’s folder. `*` stands for any part of a name, and `**` for any folders. As in a shell, neither stands for a name that begins with a dot, such as `.env` or `.claude`. A folder under `reads` is the folder with all that is in it.

`"tools": ["mcp__mail__list"]` lets the agent use one more tool, and then nobody looks at what it does with it.

An agent on the leash ends with the word `ok`. A longer answer could carry the stranger’s words into your session. Its work is the file it wrote.

**Its limits**

- The answer can still say what the text talked the agent into, so check the file before you use it.
- An agent that the rules don’t name is not held, and neither is your own session. Try it out: ask your agent for a file that it may not read.
- If the agent insists on a longer answer, Claude Code lets it through after eight refusals in a row, by its own documentation.
- It was tried in Claude Code 2.1.358, on a Mac. `onFailure` needs 2.1.295 or later. Without it, a call goes on when the hook itself breaks.

Open House holds its own agents with [a hook that has its rules inside](../.claude/hooks/run_agents.py).

## Fifteen homes to test a prompt on

This one needs the repository: `git clone https://github.com/bahadirgezer/open-house`. Run it there with `uv run python`.

A couple wrote down what they want in a home. Your prompt reads their wishes, the ads and the photos of a home, and answers `opportunity`, `maybe` or `no`. The answer key says which verdicts fit.

```python
from bench import examples

def my_reader(wishes, ads, photos):
    """Your prompt or model goes here. This one only looks at the price."""
    return "no" if min(ad.price for ad in ads) > 380000 else "opportunity"

wishes = (examples.EXAMPLES / "wishes.md").read_text(encoding="utf-8")
homes, fit = examples.homes(), 0
for row in examples.key():
    home = homes[row["home"]]
    ads = [ad for name, ad in home.ads]
    photos = [home.shot(url) for ad in ads for url in ad.photos]
    verdict = my_reader(wishes, ads, photos)
    fit += verdict in row["tiers"]
print(fit, "of", len(homes), "verdicts fit the key")
```

```text
8 of 15 verdicts fit the key
```

Each ad has its words in `ad.description` and its form in fields such as `ad.price`. `photos` holds file paths in ad order. Give the model the images alone, since the folder names can give away the answers.

A verdict can fit by luck, as the example shows. So the key also lists what the ads of a home hide: `row["trap"]` says what is true, and what counts as having seen it. Code can’t mark that. A person or another model has to hold the answer against it. [How the judges are measured](judges.md) says how others did on these homes.

**Its limits**

- Fifteen homes are few. One verdict more or less says nothing.
- Don’t show your model `answer-key.toml`, `photos.toml`, `places.toml` or the name of a home’s file. They give the answers away.
- The key has been public since 29 December 2026. A model trained after that may know it.
- The homes are in and around Mechelen and Brussels. Some faults only show if you know the rules there, and [these notes](../config/context.md) have them.

## Where the rest is

[How it works](how-it-works.md) goes through the whole program, and [where things are](how-it-works.md#where-things-are) names its folders. The code is under the [MIT licence](../LICENSE). [NOTICE.md](../NOTICE.md) has the exceptions.
