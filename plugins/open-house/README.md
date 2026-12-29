# House hunting: is this home worth an evening?

I wrote Open House while looking for a home of my own. Give your AI assistant the listing and say what you want, in your own words. If you have an older ad for the same home, give it that one too. It looks for disagreements between the ads and the photos. The answer is *opportunity*, *maybe* or *no*, with a score out of 100 and what to ask the agent.

This is its answer about a made-up condo in Toronto that was advertised twice, for somebody who can pay $610,000 and drives to work:

> **Maybe, 55.** Ask the agent about the assessment before you visit: as advertised, this condo breaks your $610,000 limit, and it works only if the seller pays it or takes less.
>
> **Doesn't add up**
> - Ad 1 says "Buyer to assume the balance of any special assessment", while Ad 2 (the 6 October listing) shows $18,600 for this unit's share of garage waterproofing, which the seller then offered to pay. At $599,000 you'd pay $617,600 in all, or $611,400 if the seller pays January's $6,200.
> - The $20,000 price drop is mostly not a saving, since about that much cost now moves to you.
>
> **Ask the agent**
> - Will the seller pay the whole $18,600, or cut the price to match? If you take it all on, offer no more than $591,400 ($597,600 if the seller pays January's).
> - Does a current status certificate show any further or larger assessment? Ad 2's is from August 2026, so have your lawyer review a new one.
> - When is the garage work, and where would you park during it?

It works for homes for sale and to rent, in any country and any language that your model reads. I tested its prompt with Claude Sonnet 5.6 on 101 made-up homes whose right answer was written down first. The verdict was right for 73 of 89 in Belgium. For twelve abroad, asked five times each on 29 December 2026, it was right 60 times out of 60 ([the test](#has-it-been-tested)). It is open source under the MIT licence.

## Install

| With | How |
|---|---|
| Claude Code | `/plugin install open-house --marketplace bahadirgezer/open-house` |
| Codex | `codex plugin marketplace add bahadirgezer/open-house`<br>`codex plugin add open-house@open-house` |
| Grok Build (Cursor until November) and more than 70 other agents | `npx skills add bahadirgezer/open-house --skill house-hunting` |
| ChatGPT's website, where it offers this | Plugins, **Add ZIP file**, with the plugin's ZIP from [the latest release](https://github.com/bahadirgezer/open-house/releases/latest) |
| Any AI chat, without installing | Paste the ad [on this page](https://open-house.bgezer.com/grade-a-home) and copy the prompt into your chat, or fill in the blanks in [prompt.md](skills/house-hunting/prompt.md) |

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

[bench/abroad.json](https://github.com/bahadirgezer/open-house/blob/main/bench/abroad.json) has the twelve homes and answers. With Claude Code signed in, `python3 bench/abroad.py` tests each home once. [Three other models](https://github.com/bahadirgezer/open-house/blob/main/docs/any-ai.md#how-well-each-model-does) got the same questions. The 89 aren't in this repository.

The wrong verdicts on the 89 were mostly too careful: ten times it said *maybe* where the answer was *opportunity*. It grew out of the longer prompt in [Can one prompt replace six weeks of work?](https://bgezer.com/writing/six-weeks/), which had 76 of these verdicts right.

## What it can't do

It can't check whether the seller is telling the truth. It can't replace a survey or legal advice, and it can be wrong. Local rules come from the notes in [notes/](skills/house-hunting/notes), so far for Belgium, and elsewhere from what the model knows: check anything that decides for you. [Notes on your own country](https://github.com/bahadirgezer/open-house/blob/main/CONTRIBUTING.md#notes-on-buying-or-renting-where-you-live) are very welcome.

## Your data

The skill reads what you give it: the listing, its photos and what you say you want. If you give a link, your assistant opens that page itself. Where it can't, paste the ad and attach the photos. When your assistant works in a folder, it offers to keep your wishes there in `wishes.md` and its answers in `homes/`, and reads them again the next time. It should write nothing before you say yes. Don't commit those files to a public repository. The skill is text and has no program, no server and no account, so it sends nothing anywhere by itself. What you give it goes to the AI that you use, on that provider's terms.

## Help

Something is wrong, or not clear? [Open an issue](https://github.com/bahadirgezer/open-house/issues). Everybody can read it, so leave out your address. If you find a hole, such as an ad that gets your assistant to do more than read it, [SECURITY.md](https://github.com/bahadirgezer/open-house/blob/main/SECURITY.md) says where to write.

MIT licence. Made by [Bahadir Gezer](https://bgezer.com).
