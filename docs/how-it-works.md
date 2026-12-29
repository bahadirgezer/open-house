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
| 4 | **Assess the home.** The first judge weighs the ads against your wishes and gives a verdict, a score and reasons. It looks at up to twelve photos or uses a current room-by-room reading. | Sonnet |
| 5 | **Check the opportunities.** The second judge checks the assessment against the ads and any photos there are, even if the first judge used a reading. It confirms the opportunity or lowers it, gives a score and says why. | Opus |
| 6 | **Compare photos** when two ads may be for the same home. The model can suggest a merge. You decide. | Sonnet |
| 7 | **Look up the address** in the official register. Check road noise, flood risk and parcel boundaries where maps are available. | Code |
| 8 | **Estimate sunlight** on each side of the building from the outlines and heights of buildings and the trees nearby. | Code |
| 9 | **Read the photos room by room.** Two readers work separately. A third can check disagreements. | Sonnet and Haiku, then Opus |
| 10 | **Estimate which way a room faces** where the view through its windows and the maps give enough clues. | Sonnet |

Steps 9 and 10 are for homes that score 65 or more, that someone opened or that are on a shortlist. **Run** starts with steps 8 to 10 for the home you give it. Then the first judge can use the reading straight away.

Before screening, [the program](../house/settle.py) favours live ads and clear descriptions, checks energy labels against energy use and gives the judge the lowest advertised price, leaving out an obvious typing error, plus the extras it recognises as compulsory. It tells the judge what it set aside and why, and the home’s page shows most of this. Where nothing settles a fact, the judge gets each ad’s value.

If no parking space has to be bought, lists also include an optional garage, or a space that could be one. They show the amounts separately. The price per square metre uses the advertised price, before separately priced extras are added.

The first judge distinguishes limits from preferences. A known fact that breaks a limit means **no**. If the verdict turns on an unanswered question, it’s a **maybe**. An ordinary gap in the ad can leave you with a question and still let the home qualify as an **opportunity**.

## What reaches your phone

When the first judge uses a reading, [the program adds two points](../house/judge.py#L586-L595) to the score. A **no** stays a **no**, with a maximum of 39. The program keeps other scores between 40 and 100. At 75 or more the program marks the home as an **opportunity**, so even a **maybe** at 73 qualifies. If the adjusted score is between 68 and 74, the first judge [checks the home again](../house/judge.py#L620-L622) from the photos unless a verdict on those photos still stands.

The second judge sees the [full assessment](../house/judge.py#L602-L608), including any adjustment, even if it came from an earlier run. The program [uses the second judge’s verdict and score](../house/judge.py#L611-L617). It keeps the first judge’s words, replacing the reason only if the verdict goes down. The second judge can add up to two things to check. Five are kept in all, so its own can take the place of the first judge’s last ones. The program [checks every quotation and photo reference](../house/checks.py) and drops an item if it can’t find the evidence.

The site decides whether to alert you. The home must still be for sale and the final verdict must be an **opportunity** at or above your score threshold. The site skips homes you turned down.

You can choose the top 1%, 3% or 7% of homes, or every opportunity. For a percentage, the score threshold starts at 77. Once at least 500 homes in your postcodes have been assessed and are still for sale, the site adjusts the threshold to aim for your share. Choosing every opportunity removes the threshold.

Allow notifications on your phone. On the site, open **Teach it your taste** and choose **Done, turn pushes on**. Between 22:00 and 08:00 Brussels time, alerts for homes wait until morning.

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

The guard does not limit which files the session running the search can read or write. The routine tells the session to follow the program’s instructions and leave verdicts to the judges. It sees what the program prints. For a rejected answer it sees how many problems there are, and not what they say.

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
