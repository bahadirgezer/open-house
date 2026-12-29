# House hunting: is this home worth an evening?

I wrote Open House while looking for a home of my own. Give your AI assistant the listing and say what you want, in your own words. If you have an older ad for the same home, give it that one too. It looks for disagreements between the ads and the photos. The answer is *opportunity*, *maybe* or *no*, with a score out of 100 and what to ask the agent.

I gave it two ads for a made-up flat in Amsterdam. The buyer wants no yearly ground rent (*canon* in Dutch) in the next ten years. The newer ad says that there is none. The older one says that it is paid only until May 2031. This is the answer:

> **No, 15.** The ground rent is bought off only until 31 May 2031, so a yearly canon can start about four and a half years from now, well within your ten.
>
> **Doesn't add up**
> - Ad 1 says "erfpacht afgekocht, dus geen canon!" with no end date, while ad 2, still online, says "afgekocht tot en met 31 mei 2031"; both can be true today, but "geen canon" does not cover your ten years.
>
> **Ask the agent**
> - Only if you want to rule it out for certain: has the seller since switched to perpetual leasehold (eeuwigdurende erfpacht) with the canon bought off forever, and can they show the deed or the municipality's confirmation? A canon merely fixed now to start in 2031 would still break your limit.

It works for homes for sale and to rent, in any country and any language that your model reads. I tested its prompt with Claude Sonnet 5.6 on 101 made-up homes whose right answer was written down first. The verdict was right for 73 of 89 in Belgium. For twelve abroad, asked five times each on 29 December 2026, it was right 60 times out of 60 ([the test](#has-it-been-tested)). It is open source under the MIT licence.

## Where it runs

I tried it in Claude Code and Codex. [Grade a home with any AI](https://github.com/bahadirgezer/open-house/blob/main/docs/any-ai.md) says how to get it there, and into Claude, ChatGPT and more than 70 other apps and agents that take a skill.

In any other AI chat it works as a prompt. Paste the ad [on this page](https://open-house.bgezer.com/grade-a-home), say what you want, and copy the result into your chat. Then attach the photos. Or fill in the blanks in [prompt.md](skills/house-hunting/prompt.md) yourself.

## Try it

Give your assistant a listing, as text, a link, a PDF, screenshots or photos, and ask:

- *"Is this home one for us? We can pay €380,000 with a place for the car, and we want two bedrooms near a station."*
- *"Compare these three listings against my wishes, and rank them."*
- *"What are the red flags in this ad?"*

If it doesn't know yet what you want, it asks once. It grades several homes one by one, and then ranks them in one table. It doesn't search property sites.

These ads are made up, to try it on: [a flat](https://open-house.bgezer.com/ads/2277103), [another flat](https://open-house.bgezer.com/ads/2284416) and [a house with a garden](https://open-house.bgezer.com/ads/2280015).

## Has it been tested?

Yes, on made-up homes whose right answer was written down first. Every home was one message to Claude Sonnet 5.6.

| Homes | What came out |
|---|---|
| 89 in Belgium, with ads in Dutch and French, photos, the notes on Belgium, and faults planted in most of them | The right verdict on 73. It named every fault that decided the answer. On 6 homes it said something that isn't so. |
| 12 to buy or rent in ten other countries, asked five times each on 29 December 2026, without notes or photos | The right verdict 60 times out of 60. On three of the twelve, *no* and *maybe* both count as right. An earlier test gave 59, with a *maybe* for a flat that should have been a *no*. |

At list price a home with photos cost about five cents and took 23 seconds. One without photos cost under two cents and took 11.

The twelve homes and their right answers are public, so you can [test your own model](https://github.com/bahadirgezer/open-house/blob/main/docs/any-ai.md#test-your-own-model) with them, or see [how three others did](https://github.com/bahadirgezer/open-house/blob/main/docs/any-ai.md#how-well-each-model-does). The 89 homes in Belgium aren't published.

The wrong verdicts on the 89 were mostly too careful: ten times it said *maybe* where the answer was *opportunity*. It grew out of the longer prompt in [Can one prompt replace six weeks of work?](https://bgezer.com/writing/six-weeks/), which had 76 of these verdicts right.

## What it can't do

It can't check whether the seller is telling the truth. It can't replace a survey or legal advice, and it can be wrong. Local rules come from the notes in [notes/](skills/house-hunting/notes), so far for Belgium, and elsewhere from what the model knows: check anything that decides for you. [Notes on your own country](https://github.com/bahadirgezer/open-house/blob/main/CONTRIBUTING.md#notes-on-buying-or-renting-where-you-live) are very welcome.

## Your data

The skill reads what you give it: the listing, its photos and what you say you want. If you give a link, your assistant opens that page itself. Where it can't, paste the ad and attach the photos. When your assistant works in a folder, it offers to keep your wishes there in `wishes.md` and its answers in `homes/`, and reads them again the next time. It should write nothing before you say yes. Don't commit those files to a public repository. The skill is text and has no program, no server and no account, so it sends nothing anywhere by itself. What you give it goes to the AI that you use, on that provider's terms.

## Help

Something is wrong, or not clear? [Open an issue](https://github.com/bahadirgezer/open-house/issues). Everybody can read it, so leave out your address. If you find a hole, such as an ad that gets your assistant to do more than read it, [SECURITY.md](https://github.com/bahadirgezer/open-house/blob/main/SECURITY.md) says where to write.

MIT licence. Made by [Bahadir Gezer](https://bgezer.com).
