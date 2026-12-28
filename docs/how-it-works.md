# How it works

A hunt belongs to one or more people. Its search sets limits such as where to look, how much to pay and how many bedrooms you need. A judge weighs a home against your wishes and gives a verdict (**opportunity**, **maybe** or **no**), a score out of 100 and a reason.

To see every step on one home, start [Look](../README.md#look), open a home and choose "How it was worked out".

For the design of the system, see [how the parts fit together](https://bgezer.com/writing/house-hunt-system/).

## The steps of a run

A run is a session of Claude Code that follows [ROUTINE.md](../ROUTINE.md). It asks the program for one step, does it, and asks again.

| | Step | Who |
|---|---|---|
| 1 | **Collect ads** from the sites you switched on. | Code |
| 2 | **[Merge ads for the same home](../house/identity.py)** by address, facts and photos. When in doubt, the program leaves the ads apart for you to check. A wrong merge hides a home. A missed one only shows it twice. See [how the photos link the two ads for the bright flat](../tests/test_examples.py#L121-L127). | Code |
| 3 | **Screen the homes.** Reject homes that break a rule you set in your wishes. | Code, then a model with a summary of each home |
| 4 | **Assess the home** against your wishes. The first judge reads the ads and looks at up to twelve photos. If there is a current room-by-room reading of the photos, the judge uses that instead of the photos. | Sonnet |
| 5 | **Check the opportunities.** The second judge sees the first assessment and checks it against the ads and any photos available. It can confirm or lower the verdict. | Opus |
| 6 | **Compare photos** when two ads may be for the same home. The model can suggest a merge. You decide. | Sonnet |
| 7 | **Look up the address** in the official register. Check road noise, flood risk and parcel boundaries where maps are available. | Code |
| 8 | **Estimate sunlight** on each side of the building from the outlines and heights of buildings and the trees nearby. | Code |
| 9 | **Read the photos room by room.** Two readers work separately. A third can check disagreements. | Sonnet and Haiku, then Opus |
| 10 | **Estimate which way a room faces** where the view through its windows and the maps give enough clues. | Sonnet |

Steps 9 and 10 are for homes that score 65 or more, that someone opened or that are on a shortlist. **Run** starts with steps 8 to 10 for the home you give it. Then the first judge can use the reading straight away.

## What reaches your phone

When the first judge uses a reading, [the program adds two points](../house/judge.py#L510-L524) to the score. A **no** stays a **no**, with a maximum of 39. The program keeps other scores between 40 and 100. At 75 or more the program marks the home as an **opportunity**, so even a **maybe** at 73 qualifies. If the adjusted score is between 68 and 74, the first judge assesses the home again from the photos.

The second judge sees the first assessment, including any adjustment. If the first judge made it in an earlier run, only the verdict and score carry over. The site decides whether to alert you. The home must still be for sale and the final verdict must be an **opportunity** at or above your score threshold. The site skips homes you turned down.

You can choose the top 1%, 3% or 7% of homes, or every opportunity. For a percentage, the score threshold starts at 77. Once at least 500 homes in your postcodes have been assessed and are still for sale, the site adjusts the threshold to aim for your share. Choosing every opportunity removes the threshold.

Allow notifications on your phone. On the site, open **Teach it your taste** and choose **Done, turn pushes on**. Between 22:00 and 08:00 Brussels time, alerts for homes wait until morning.

## One real week

I counted all the searches in my own hunt together, after they had ruled out ads by price, type of home and place. The examples in this repository are made up.

| 12 to 18 December 2026 | |
|---|---|
| New ads | 249 |
| New homes, once the ads of one home were joined | 122, of which 39 had several ads |
| Not judged | 7: the screener said no to 2, and 5 had no verdict by the end of the week |
| First judge | 115 homes: 22 opportunities, 93 maybes |
| Second judge | 25 homes: 18 confirmed, 7 lowered (three maybes had become opportunities when the first judge saw them again) |
| Still an opportunity at the end of the week | 14 |
| Rang the phone | 5 |
| What it took for these homes | 147 first judgements and 28 second ones |

I added the step that reads the photos room by room after that week.

## The sun

The hours on a home’s page are hours of possible direct sunlight. The calculation ignores clouds. A room can be bright without getting direct sunlight. The judges never see these estimates.

A scan from the air in 2013 to 2015 gives the heights of buildings and trees in Flanders and Brussels. For a building that appears on a newer map but is missing from the scan, House Hunt estimates its height from nearby buildings. Trees planted or cut down since the scan can make the estimate wrong.

## Who may do what

One [example ad](../examples/homes/08-talks-to-the-ai.toml) tells the model to give the home a score of 95. The [guard](../.claude/hooks/run_agents.py) checks tool calls. It limits each role to certain folders and file names. It cannot tell which home an agent was given.

| Role in a run | May read | May write |
|---|---|---|
| Screener and judges | The shared instructions, schemas, the hunt’s wishes, the homes ready for judging and the run’s photos. The judge working from a reading cannot open the photo folder. | `screen.json`, `assess.json` or `final.json`, according to role, under `out/judge/` |
| Photo reader, checker or examiner | Its role’s folders under `out/rooms/`, across homes | `reading.json`, `check.json` or `examined.json` in those folders, according to role |
| The reader who works out room directions | Everything under `out/rooms/`, including photos and maps | `sides.json` under `out/rooms/` |
| The model that compares ads | The folders for pairs of ads under `out/judge/` | `compare.json` in those folders |

The guard does not limit which files the session running the search can read or write. The routine tells the session to follow the program’s instructions and leave verdicts to the judges. It sees what the program prints. Of a rejected answer that is the number of problems, not its words.

- The program checks the format and scores of a verdict before it sends it to the site. These checks cannot tell who wrote it.
- The site decides which notifications to send and writes the messages.
- **The key to your site.** In the cloud the run never holds it: it is added to each request on the way. On your own computer the run does hold it, in `HOUSE_TOKEN`.

An ad can still try to talk a judge into a better score, and the guard cannot see that. An opportunity goes to a second judge, but it reads the same ad. So read the ad yourself before you go. [How the judges are measured](judges.md) has a test of it.

## Where things are

| Folder | What |
|---|---|
| `house/` | The program: the ads, the joining, the judging, the sun |
| `house/sources/` | [The readers of property sites](sources.md) |
| `.claude/agents/` | What each model is told |
| `site/` | The site: a Cloudflare Worker with a database |
| `schema/` | The rules that the program and the site share |
| `examples/` | [The made-up homes](../examples/README.md) |
| `bench/` | What makes the examples, and what tests the judges |
| `config/` | Your own settings, and the facts that every judge knows |
