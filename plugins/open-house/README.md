# Open House

**Is this home worth a visit?** Give your AI assistant the listing and say what you want in a home. It answers *opportunity*, *maybe* or *no*, with a score out of 100, what doesn't add up and what to ask the agent.

```mermaid
flowchart LR
  ad[An ad for a home] --> ai[Your AI,<br/>with this skill]
  photos[Its photos] --> ai
  wishes[What you want] --> ai
  ai --> score[How well it fits you,<br/>out of 100, and why]
  ai --> doubts[What doesn’t add up]
  ai --> ask[What to ask<br/>before you visit]
```

## Try it

Paste a listing, or give a link, a PDF, screenshots or photos, and ask:

- *"Is this home one for us? We want two bedrooms near a station, and we can pay 380,000 with a place for the car."*
- *"Compare these three listings against my wishes, and rank them."*
- *"What are the red flags in this ad?"*

If it doesn't know yet what you want, it asks once.

## An example

The house is made up, and the answer came from Claude Sonnet 5.6. A buyer can pay 2,700 dollars a month for a house in Florida, with the loan, the tax and the insurance. The new ad calls the house "high and dry". An older ad for the same house names flood zone AE, and 4,380 dollars a year for flood insurance.

The answer is *no*: the month comes to about 2,880 dollars. It also says what to ask for, the elevation certificate, because a buyer needs it to get a flood quote of their own. [Read that answer, or check a home of yours](https://open-house.bgezer.com/grade-a-home).

## How good is it?

I tested it with Claude Sonnet 5.6 on made-up homes whose right answer was known. On twelve homes in ten countries, asked five times each, the verdict was right 60 times out of 60. On 89 harder ones with photos it was right for 73. [How I tested it](https://github.com/bahadirgezer/open-house/blob/main/docs/tests.md).

## What it can't do

It doesn't search property sites. It can't check whether the seller is telling the truth, and it can be wrong. It doesn't replace a survey or legal advice. It has [notes on buying in Belgium](skills/open-house/notes/belgium.md). Elsewhere it goes by what the model knows, so check any local rule that decides for you.

## Your data

The company behind your assistant receives what you share with it: the listing, the photos, your wishes and your budget. That company's terms apply. I receive nothing. If you give a link, your assistant opens that page.

When your assistant works in a folder, it offers to keep your wishes there in `wishes.md` and its answers in `homes/`. It should write nothing before you say yes. Keep those files out of public repositories.

## Where it runs

I tried it in Claude Code and Codex. [Grade a home with any AI](https://github.com/bahadirgezer/open-house/blob/main/docs/any-ai.md) says how to add it there, to Claude, to ChatGPT and to many other apps. For any other chat, [this page](https://open-house.bgezer.com/grade-a-home) writes the prompt for you.

## Help

Something is wrong, or not clear? [Open an issue](https://github.com/bahadirgezer/open-house/issues). Everybody can read it, so leave out your address. [SECURITY.md](https://github.com/bahadirgezer/open-house/blob/main/SECURITY.md) says how to report a security problem in private.

I wrote Open House while looking for a home of my own. MIT licence. [Bahadir Gezer](https://bgezer.com)
