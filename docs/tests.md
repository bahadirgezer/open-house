# How I tested it

The homes in these tests are made up, and AI models wrote most of them. For each one the right verdict, and what decides it, were written down before the test. Then every home was one message to the model, with [the prompt](../plugins/open-house/skills/open-house/prompt.md) word for word.

| Homes | What came out with Claude Sonnet 5.6 |
|---|---|
| 12 to buy or rent in ten countries, asked five times each on 29 December 2026, without photos | The right verdict 60 times out of 60. On three of the twelve, *no* and *maybe* both count as right. An earlier test gave 59, with a *maybe* for a flat that should have been a *no*. |
| 89 in Belgium, with ads in Dutch and French, photos, and faults planted in most of them | The right verdict on 73. It named every fault that decided the answer. Six answers held something that isn't so. |

The twelve homes were judged without notes on their country, and the 89 with the Belgian ones of that day. On 30 December I tried the [notes on local rules](notes-sources.md) as they are now. Eight of the twelve homes are in countries that have them. Asked twelve more times each, all 96 verdicts were right. The 89 went through five more rounds, with slightly different words in the Belgian notes each time, and 71, 73, 70, 71 and 74 were right. Between the rounds with 73 and 70 right seven homes changed sides, five for the worse and two for the better. Chance alone does that.

The last of these rounds came with a new rule: who pays for repairs that a building’s owners have already decided on. For it I made up a flat in Utrecht at €392,000, where a bill of €12,600 is still to come and the limit is €400,000. The seller can take that bill on, so the right answer is *maybe*, and the thing to ask is whether they will. Without the rule Claude Sonnet 5.6 said so 7 times out of 15, and *no* the other times. With it, 15 out of 15. For one that I made up in Mechelen, *maybe* went from 12 to 15 of 15, and for the condo below nothing changed.

A first draft of the Dutch notes had done harm. It said that ground rent can be paid off for good, and then four of twelve answers called the flat in Amsterdam a “maybe”. Its older ad says that the rent is paid until 2031 only, and the buyer wants none for ten years. The notes now say what such a date means.

At list price a home with photos cost about five cents and took 23 seconds. One without photos cost under two cents and took 11.

**What it got wrong.** On the 89 it was mostly too careful: ten times it said *maybe* where the answer was *opportunity*.

**What the prompt adds.** Hardly the verdict, when the model is strong and gets everything. On 29 December 2026 I asked Claude Sonnet 5.6 about the 89 homes in three ways, each time with the same wishes, ads and photos:

| | The prompt with the Belgian notes used then | The prompt alone | A plain question |
|---|---|---|---|
| The right verdict | 73 of 89 | 67 | 69 |
| Every fault that decides is named | 89 | not marked | 88 |
| Nothing is said that isn't so | 84, and 83 in an earlier marking | not marked | 79 |
| Words in an answer | 190 | 187 | 305 |
| One home, at list price | $0.053 | $0.053 | $0.037 |

Every difference in the verdicts could be chance. With the smaller Claude Haiku 5.5 the notes changed nothing: 61 right with them, 62 without. So most of it comes from the model and from what you give it: what you want and what you would give up, every ad of the home, the old ones too, and the photos. The prompt asks for these. It keeps the answer short, and gives every home the same form and the same scale, so that you can put them side by side. [The page in your browser](https://open-house.bgezer.com/grade-a-home) sends the prompt alone.

**The condo on the front page.** On 30 December 2026 I asked ChatGPT on the web about it three times, each time in a new temporary chat with Open House selected:

> Is this one worth a visit for me? I can pay $400,000 at most, for the home and for anything I'd have to take over with it. I want two bedrooms, a balcony and a place to park.
>
> 2-bedroom condo in the South Loop, Chicago. $389,000\
> 2 beds, 2 baths, 1,140 sq ft, built 2004. HOA $587 a month.
>
> Bright corner unit with floor-to-ceiling windows and a balcony with lake views. Updated kitchen with quartz counters, hardwood floors, in-unit washer and dryer. One garage space is included. The building has a doorman, a gym and a roof deck. Special assessment for facade repairs: $21,400 remaining. Steps from the Roosevelt station, the lakefront and the museums. Easy to show, don't miss it!

Each time the card said *maybe*, 65, with $11,000 left at the asking price and $10,400 over the limit if the buyer has to pay the assessment. Only the words changed, and the picture shows the second card.

The same ad and wishes also went out in the text that [the page in your browser](https://open-house.bgezer.com/grade-a-home) sends, three times to Claude Sonnet 5.6 and once to ChatGPT. All four said *maybe* too, with the same total of $410,400. Claude scored the condo 55, 50 and 50, and ChatGPT 55. So the verdict and the sums held, and the score is a rough one.

**Many homes in one message.** Does a chat get careless when it judges a dozen homes at once? I gave the words of the 89 homes, without their photos, to two models: three rounds with one home a message, and five with 11 or 12 homes in one. Claude Sonnet 5.6 had 82.0% right one by one and 83.1% together, and OpenAI’s `gpt-6.3-astra` 83.1% and 84.5%. So the guide no longer asks for a fresh context for each home.

**What the tests can't show.** On the twelve homes only the verdict was checked, and not the reasons. On the 89 homes AI models marked the reasons too: [who marked them](judges.md#the-second-comparison-on-89-other-made-up-homes). They aren't published. No test used real homes, or asked whether the buyers were happy with the home in the end.

**Where the prompt comes from.** It is a shorter version of the one in [Can one prompt replace six weeks of work?](https://bgezer.com/writing/six-weeks/), which had 76 of the 89 verdicts right.

**Try it yourself.** The twelve homes and their right answers are [public](../bench/abroad.json), so you can [test your own model](any-ai.md#test-your-own-model) with them, or see [how other models did](any-ai.md#how-well-each-model-does).
