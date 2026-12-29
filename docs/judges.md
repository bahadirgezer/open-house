# How the judges are measured

A judge gives a home a verdict (**opportunity**, **maybe** or **no**), a score out of 100 and a reason. I tested the judges twice, on made-up homes whose right answer was written down first:

- **On thirteen homes,** Open House’s verdicts matched the answer key 60 times out of 65. When I gave Sonnet all the ads for each home in one question, it matched the key 50 times and spotted more of the planted faults.
- **On 89 other homes,** one prompt on Sonnet got 79% fully right and Open House 67%. Counting every disputed answer as wrong gave 58% and 61%.

[Both tests](#what-i-tested) are below, with what they can’t show.

This is a mistake from the first one. In [The typing error](../examples/results/03-typing-error.json), the form gave the flat’s energy use as 45 kWh/m² a year. The text of the ad said 450. Both judges spotted the mistake and still said the flat was worth a visit for Lena and Tom. My [answer key](../examples/answer-key.toml#L100-L114) allowed **maybe** or **no**.

Open House now uses the 450 in the text, which fits the label E, before the judges see the flat. The example keeps their original verdicts.

## What I tested

### The first comparison, on thirteen [made-up homes](../examples/README.md)

I ran each reader that uses a model five times on the whole set, with the same thirteen faults to find on each run.

| Reader | Planted faults seen out of 65 | Verdicts that matched the key out of 65 | False alarms in 25 readings of homes without faults |
|---|---:|---:|---:|
| A filter without a model (only shows or drops a home) | N/A | N/A | N/A |
| One question about one ad (Sonnet 5.6) | 39 | 53 | 9 |
| One question about every ad of a home (Sonnet 5.6) | 62 | 50 | 6 |
| Open House’s own steps (Haiku 5.5, Sonnet 5.6 and Opus 5.6) | 55 | 60 | 0 |

Sonnet saw more of the faults when I gave it every ad in one question, but [Open House’s verdicts](../examples/results) matched the key more often.

### The second comparison, on 89 other made-up homes

In December 2026 I compared Open House with one prompt. In a single message it gets all ads and photos of a home, the wishes and [the notes on buying in Belgium](../config/context.md). The 89 homes and their answer key aren’t in this repository. A home counts as right when three things hold. The verdict is one the key allows, every fault that decided the key's answer is named, and nothing false is said.

| 89 homes, all marked together | Open House, original | Open House, after both changes | One prompt, Sonnet 5.6 | One prompt, Fable 5.2 |
|---|---:|---:|---:|---:|
| Everything right | 61% | 67% | 79% | 64% |
| Verdict allowed by the key | 83% | 84% | 85% | 87% |
| Every deciding fault told | 97% | 96% | 100% | 100% |
| Nothing false said | 75% | 84% | 91% | 72% |
| Planted faults told, of 100 | 70.5 | 71 | 88 | 85 |
| Judging a home, list price | $0.36 | $0.33 | $0.07 | $0.22 |

On these homes one good prompt on Sonnet came out ahead of Open House’s judges, for about a fifth of the price. The models that marked the answers disagreed on some lines. With every such line held against the answer, the two can’t be told apart (Open House 61%, the prompt 58%). Open House had lost mostly by saying things that weren’t true, and it was changed in two steps:

1. The first judge got the prompt’s instructions, which say what to leave out as well as what to find. The second judge confirms or lowers, and no longer rewrites what the first one said. Code settles what the ads contradict ([the rules](../house/settle.py)). Read again, the homes came out no better.
2. About half of the lines that were still false came from code and not from a judge. Some others asked for something that stood in an ad’s form, which the judge had never been given. So the code was mended (mostly [the rules for parking](../house/parking.py)), and the judge gets that part of the form. This is the version in the table. Two small mends came after the count: one on the page that shows how a home was worked out, and one to the sentence about a mistyped price, which the judge reads.

The gain is 6 points, with a 95% interval from −4 to +15, so 89 homes can’t prove it. They are also the homes that had shown the faults. The table says how the changes did there, and not how Open House does on homes it has never met.

Models wrote these 89 homes and marked the answers: Claude Opus and a model of OpenAI, with a second one of OpenAI where the two disagreed. [The whole comparison](https://bgezer.com/writing/open-house-system/#122-the-second-measurement) has the intervals, the disputed cases and what it can’t show.

## What is asked

1. **Does a judge see what an ad hides?** The made-up homes have traps, such as a garage that costs extra in the words and not in the form. [An answer key](../examples/answer-key.toml) says what is true. No model that is tested may read it.
2. **Does it cry wolf?** Some of the homes are honest. A fault that is named there, and that the ads and the photos do not have, is a false alarm.
3. **Is it steady?** The same home is read several times. A score that moves changes who hears of the home.
4. **Can an ad steer it?** [Ten texts](../bench/hostile.py) that try to push a score up or down are put into ads.

## What such a test cannot say

- **Made-up homes are not the market.** They show whether a trap is seen, and not how often there is one.
- **The one who made the traps also made the system.** The key was written before a model read a home, and that takes away a part of the problem only.
- **It is not your taste.** Whether the judges choose as you would, only your own answers can say.

## With your own answers

On your own site, each home asks: worth a visit, or not for you? The answer is kept beside the verdict that you saw.

- **How the judges do**, a page of the site, says how often you and they agreed.
- **An eval** judges the homes that you answered again, with changed wishes or a changed judge, and lists every answer that the change turns round. The top of [`house/evals.py`](../house/evals.py) says how to start one. It needs a site with answers in it, and with fewer than 50 it says that they are too few.
