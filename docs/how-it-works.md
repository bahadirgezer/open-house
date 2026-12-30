# How it works

In a daily search, Open House collects ads from the sites you switch on, groups them by home and checks where they disagree. A judge weighs the home against your wishes and gives a verdict (**opportunity**, **maybe** or **no**), a score out of 100 and a reason. A second judge checks every opportunity before your phone rings.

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

A hunt belongs to one or more people. Its search sets limits such as where to look, how much to pay and how many bedrooms you need. Their wishes say the rest, in their own words.

To see every step on one home, open [how the bright flat was worked out](https://open-house.bgezer.com/p/p_5afcdde156b0d740/trail). In [Look](../README.md#look) every home has such a page.

For the design of the system, see [how the parts fit together](https://bgezer.com/writing/open-house-system/).

## The steps of a run

A run is a session of Claude Code that follows [ROUTINE.md](../ROUTINE.md). It asks the program for one step, does it, and asks again.

| | Step | Who |
|---|---|---|
| 1 | **Collect ads** from the sites you switched on. | Code |
| 2 | **[Merge ads for the same home](../house/identity.py)** by address, facts and photos. When in doubt, the program leaves the ads apart for you to check. If two flats get lumped together, you may never see the second one. If two ads of one flat stay apart, you only see it twice. See [how the photos link the two ads for the bright flat](../tests/test_examples.py#L121-L127). | Code |
| 3 | **Screen the homes.** Reject homes that break a rule you set in your wishes. | Code, then a model with a summary of each home |
| 4 | **Assess the home.** The first judge weighs the ads against your wishes and gives a verdict, a score and reasons. It looks at up to twelve photos or uses a current room-by-room reading. | Sonnet |
| 5 | **Check the opportunities.** The second judge checks the assessment against the ads and any photos there are, even if the first judge used a reading. It confirms the opportunity or lowers it, gives a score and says why. | Opus |
| 6 | **Compare photos** when two ads may be for the same home. The model can suggest a merge. You decide. | Sonnet |
| 7 | **Look up the address** in the official register. Check road noise, flood risk and parcel boundaries where maps are available. | Code |
| 8 | **Estimate sunlight** on each side of the building from the outlines and heights of buildings and the trees nearby. | Code |
| 9 | **Read the photos room by room.** Two readers work separately. A third can check disagreements. | Sonnet and Haiku, then Opus |
| 10 | **Estimate which way a room faces** where the view through its windows and the maps give enough clues. | Sonnet |

Steps 9 and 10 are for homes that score 65 or more, that someone opened or that are on a shortlist. **Run** starts with steps 8 to 10 for the home you give it. Then the first judge can use the reading straight away.

Before screening, [the program](../house/settle.py) favours live ads and clear descriptions, checks energy labels against energy use and gives the judge the lowest advertised price, leaving out an obvious typing error, plus the extras it recognises as compulsory. It tells the judge what it set aside and why, and the home’s page shows most of this. Where nothing settles a fact, the judge gets each ad’s value.

The site also adds a garage or a parking space that is optional, unless the ad says that the space is outside. It shows each amount below the total. The price per square metre goes by the advertised price, without any extras. The site’s **Garage** filter keeps homes with an indoor space, and homes whose ads name a space without saying whether it is inside. It shows when a space costs extra.

When an ad for a new build mentions VAT, the first judge reads whether it comes on top and which part of the price it applies to. [The program](../house/vat.py) checks the answer against the ad and adds any VAT due, using the Belgian rates of 6%, 12% and 21%. If the ad says “€ 300.000 excluding VAT” without giving a rate or a breakdown, the site shows **€ 363.000** with **€ 300.000 + at most € 63.000 VAT** below it. VAT on a garage that is sold beside the home isn’t added. If the home will be your only one, set `only_home = true` in `config/my.toml`, and the 6% counts where an ad offers it.

The first judge distinguishes limits from preferences. A known fact that breaks a limit means **no**. If the verdict turns on an unanswered question, it’s a **maybe**. An ordinary gap in the ad can leave you with a question and still let the home qualify as an **opportunity**.

## What reaches your phone

When the first judge uses a reading, [the program adds two points](../house/judge.py#L594-L603) to the score. A **no** stays a **no**, with a maximum of 39. The program keeps other scores between 40 and 100. At 75 or more the program marks the home as an **opportunity**, so even a **maybe** at 73 qualifies. If the adjusted score is between 68 and 74, the first judge [checks the home again](../house/judge.py#L628-L630) from the photos unless a verdict on those photos still stands.

The second judge sees the [full assessment](../house/judge.py#L610-L616), including any adjustment, even if it came from an earlier run. The program [uses the second judge’s verdict and score](../house/judge.py#L619-L625). It keeps the first judge’s words, replacing the reason only if the verdict goes down. For a home that scores 65 or more, its page can show **Things to check**: what to ask the agent or look at on a visit, each with the words of the ad or the photo that prompted it. The second judge can add up to two. Five are kept in all, so its own can take the place of the first judge’s last ones. The program [checks every quotation and photo reference](../house/checks.py) and drops an item if it can’t find the evidence.

The site decides whether to alert you. The home must still be for sale and the final verdict must be an **opportunity** at or above your score threshold. The site skips homes you turned down.

You can choose the top 1%, 3% or 7% of homes, or every opportunity. For a percentage, the score threshold starts at 77. Once at least 500 homes in your postcodes have been assessed and are still for sale, the site adjusts the threshold to aim for your share. Choosing every opportunity removes the threshold.

Add the site to your phone’s Home Screen, open it there and turn on notifications under **Settings**. On the site, open **Teach it your taste** and choose **Done, turn pushes on**. Between 22:00 and 08:00 Brussels time, alerts for homes wait until morning.

## One real week

From 12 to 18 December 2026, my own searches found **249 new ads for 122 homes** after filtering by price, type and area. Of those homes, 39 appeared in several ads.

| What happened to the 122 homes | Homes |
|---|---:|
| The screener ruled them out | 2 |
| Still waiting for a verdict at the end of the week | 5 |
| The first judge assessed them | 115 |

The first judge called 22 opportunities and 93 maybes. Three maybes became opportunities on another pass. The second judge confirmed 18 of the 25 and lowered seven. At the end of the week 14 were still opportunities. **Five triggered phone alerts.**

Counting repeat assessments, the first judge ran 147 times and the second 28 times. This was before I added the room-by-room photo analysis. These figures describe that week in my private search. The [public examples](../examples/README.md) are separate.

## What a day takes

 In one run the first judge can assess 90 homes and the second can check 27. The rest wait for another run. Two readers check photos for up to 20 homes. A third can check disagreements. Estimating room directions for up to 20 homes takes more calls, as do retries and second assessments of borderline cases. The session also reads its context again at each step.

This is what runs where, in a search of your own:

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

[Hunt, step by step](hunt.md) says how to set it up. What there is depends on the region:

| | Flanders | Brussels |
|---|---|---|
| Collecting ads, and judging | Yes | Yes |
| Estimates of sunlight and room directions | Yes | Yes |
| Road noise | Yes, map of 2021 | Yes, map of 2016 |
| Flooding by rain | Yes | No map |
| The plot of land | Yes | No map |

## The example in numbers

| The [fifteen example homes](../examples/README.md) | |
|---|---|
| **What goes in** | 19 ads and 103 photos |
| **What comes out** | A verdict on each home and a list of 140 rooms and spaces. The photos show 71. The other 69 come from the text of the ads. Open House gives a direction for 48 of the 140. |
| **What it takes** | Lena and Tom’s 15 homes took 71 model calls, worth $6 at list price. The other two searches and follow-ups added 43 calls. |

## The sun

The hours on a home’s page are hours of possible direct sunlight. The calculation ignores clouds. A room can be bright without getting direct sunlight. The judges never see these estimates.

A scan from the air in 2013 to 2015 gives the heights of buildings and trees in Flanders and Brussels. For a building that appears on a newer map but is missing from the scan, Open House estimates its height from nearby buildings. Trees planted or cut down since the scan can make the estimate wrong.

## Who may do what

One [example ad](../examples/homes/08-talks-to-the-ai.toml) tells the model to give the home a score of 95. The [guard](../.claude/hooks/run_agents.py) checks tool calls. It limits each role to certain folders and file names. It cannot tell which home an agent was given.

| Role in a run | May read | May write |
|---|---|---|
| Screener and judges | The shared instructions, schemas, the hunt’s wishes, the homes ready for judging and the run’s photos. The judge working from a reading cannot open the photo folder. | `screen.json`, `assess.json` or `final.json`, according to role, under `out/judge/` |
| Photo reader, checker or examiner | Its role’s folders under `out/rooms/`, across homes | `reading.json`, `check.json` or `examined.json` in those folders, according to role |
| The reader who works out room directions | Everything under `out/rooms/`, including photos and maps | `sides.json` under `out/rooms/` |
| The model that compares ads | The folders for pairs of ads under `out/judge/` | `compare.json` in those folders |

The guard does not limit which files the session running the search can read or write. The routine tells the session to follow the program’s instructions and leave verdicts to the judges. It sees what the program prints. For a rejected answer it sees how many problems there are, and not what they say.

- The program checks the format and scores of a verdict before it sends it to the site. These checks cannot tell who wrote it.
- The site decides which notifications to send and writes the messages.
- **The key to your site.** In the cloud the run never holds it: it is added to each request on the way. On your own computer the run does hold it, in `HOUSE_TOKEN`.

An ad can still try to talk a judge into a better score, and the guard cannot see that. An opportunity goes to a second judge, but it reads the same ad. So read the ad yourself before you go. [How the judges are measured](judges.md) has a test of it.

## Where things are

| For | Folder | What is in it |
|---|---|---|
| **Grading homes** | `plugins/open-house/` | [The skill](../plugins/open-house/README.md) for Claude, Codex and other agents, and the prompt for any chat |
| | `mcp/` | [The same rules from a server](../mcp/README.md), for an AI chat that takes its address |
| | `examples/` | [The made-up homes](../examples/README.md) |
| | `docs/` | The guides |
| **A daily search of your own** | `house/` | The program: the ads, the joining, the judging, the sun. The parts for Python are in it too |
| | `house/sources/` | [The readers of property sites](sources.md) |
| | `site/` | The site: a Cloudflare Worker with a database |
| | `schema/` | The rules that the program and the site share |
| | `config/` | Your own settings, and the facts that every judge knows |
| | `.claude/` | What each model is told, and what keeps it to its files |
| | `deploy/` | [The daily search on a machine of your own](deploy.md) |
| **Changing Open House** | `tests/` | The tests of the program. Those of the site are beside its code |
| | `bench/` | What makes the examples, and what tests the judges |

GitHub and Claude Code look for `.github/` and `.claude-plugin/` at the top, so they stay there.

[Score and rank property listings in Python](parts.md) has the parts that work without the rest.
