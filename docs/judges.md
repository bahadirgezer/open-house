# How the judges are measured

A judge gives a home a verdict (**opportunity**, **maybe** or **no**), a score out of 100 and a reason.

In [The typing error](../examples/results/03-typing-error.json), the form gave the flat’s energy use as 45 kWh/m² a year. The text of the ad said 450. Both judges spotted the mistake and still said the flat was worth a visit for Lena and Tom. My [answer key](../examples/answer-key.toml#L100-L114) allowed **maybe** or **no**.

## What I tested

### The first comparison, on thirteen [made-up homes](../examples/README.md)

I ran each reader that uses a model five times on the whole set, with the same thirteen faults to find on each run.

| Reader | Planted faults seen out of 65 | Verdicts that matched the key out of 65 | False alarms in 25 readings of homes without faults |
|---|---:|---:|---:|
| A filter without a model (only shows or drops a home) | N/A | N/A | N/A |
| One question about one ad (Sonnet 5.6) | 39 | 53 | 9 |
| One question about every ad of a home (Sonnet 5.6) | 62 | 50 | 6 |
| House Hunt’s own steps (Haiku 5.5, Sonnet 5.6 and Opus 5.6) | 55 | 60 | 0 |

Sonnet saw more of the faults when I gave it every ad in one question, but [House Hunt’s verdicts](../examples/results) matched the key more often.

### My blind test on 37 real homes, 23 December 2026

I answered without seeing the verdicts and left out 14 more homes I was unsure about.

| What I checked | Homes |
|---|---:|
| How often did the alerts agree with me? | 25 of 37 |
| How often would we have agreed if House Hunt had never sent an alert? | 23 of 37 |
| Of the 14 homes I would visit, how many rang the phone? | 5 |
| Of the 19 homes the screener left out or the judge scored under 65, how many would I visit? | None |

That’s no proof that the alerts are better than silence.

A larger comparison is running and I’ll publish the results here.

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
