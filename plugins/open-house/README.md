# Open House

**Is this home worth a visit?** Give your AI assistant the listing and say what you want in a home. It answers *opportunity*, *maybe* or *no*, with a score out of 100, what doesn't add up and what to ask the agent.

[Grade a home with any AI](https://github.com/bahadirgezer/open-house/blob/main/docs/any-ai.md) shows this in one picture.

## Try it

Paste a listing, or give a link, a PDF, screenshots or photos, and ask:

- *"Is this home one for us? We want two bedrooms near a station, and we can pay 380,000 with a place for the car."*
- *"Compare these three listings against my wishes, and rank them."*
- *"What are the red flags in this ad?"*

If it doesn't know yet what you want, it asks once.

You can ask about a home anywhere. Rules on buying and renting are in [notes/](skills/open-house/notes), so far for Belgium, the Netherlands, Germany, France, the United Kingdom and the United States. The skill goes by where the home is, whatever language you use. Each rule has an official source. You can [add your country](https://github.com/bahadirgezer/open-house/blob/main/CONTRIBUTING.md#notes-on-buying-or-renting-where-you-live) too.

## An example

The house is made up, and the answer came from Claude Sonnet 5.6. A buyer can pay 2,700 dollars a month for a house in Florida, with the loan, the tax and the insurance. The new ad calls the house "high and dry". An older ad for the same house names flood zone AE, and 4,380 dollars a year for flood insurance.

The answer is *no*: the month comes to about 2,880 dollars. It also says what to ask for, the elevation certificate, because a buyer needs it to get a flood quote of their own. On [this page](https://open-house.bgezer.com/grade-a-home), you can read that answer or check a home of yours.

## How good is it?

I tested it with Claude Sonnet 5.6 on made-up homes whose right answer was known. On twelve homes in ten countries, asked five times each, the verdict was right 60 times out of 60. On 89 harder ones with photos it was right for 70 to 73, in four rounds. This is [what I did](https://github.com/bahadirgezer/open-house/blob/main/docs/any-ai.md#how-well-each-model-does).

## What it can't do

It doesn't search property sites. It can't check whether the seller is telling the truth, and it can be wrong. It doesn't replace a survey or legal advice. Where there are no notes it goes by what the model knows. Check any local rule that decides for you.

## Your data

The company behind your assistant receives what you share with it: the listing, the photos, your wishes and your budget. That company's terms apply. I receive nothing. If you give a link, your assistant opens that page.

When your assistant works in a folder, it offers to keep your wishes there in `wishes.md` and its answers in `homes/`. It should write nothing before you say yes. Keep those files out of public repositories.

## Where it runs

I tried it in Claude Code and Codex. [Grade a home with any AI](https://github.com/bahadirgezer/open-house/blob/main/docs/any-ai.md) says how to add it there, to Claude, to ChatGPT and to many other apps. For any other chat, open [this page](https://open-house.bgezer.com/grade-a-home), which writes the prompt for you.

## Help

Something is wrong, or not clear? [Open an issue](https://github.com/bahadirgezer/open-house/issues). Everybody can read it, so leave out your address. [SECURITY.md](https://github.com/bahadirgezer/open-house/blob/main/SECURITY.md) says how to report a security problem in private.

MIT licence. I wrote Open House while looking for a home of my own. [Bahadir Gezer](https://bgezer.com).
