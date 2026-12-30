# Open House

**Is this home worth a visit?** Give your AI assistant the listing and say what you want in a home. It answers *opportunity*, *maybe* or *no*, with a score out of 100, what doesn't add up and what to ask the agent.

## Try it

Once you have added Open House, send your assistant a listing in the chat, as text, a link, a PDF, screenshots or photos, and ask:

- *"Is this home one for us? We want two bedrooms near a station, and we can pay 380,000 with a place for the car."*
- *"Compare these three listings against my wishes, and rank them."*
- *"What are the red flags in this ad?"*

If it doesn't know yet what you want, it asks once. If it can't open a link, paste the ad and attach the photos.

No listing at hand? Try a made-up one: [a flat](https://open-house.bgezer.com/ads/2277103), [another flat](https://open-house.bgezer.com/ads/2284416) or [a house with a garden](https://open-house.bgezer.com/ads/2280015). They are in Dutch, and you can ask in English.

To try it without the plugin, open the form [on this page](https://open-house.bgezer.com/grade-a-home), fill it in and copy the question it writes into any AI chat. That question leaves out the notes on your country.

## An example

A buyer can pay 2,700 dollars a month for a house in Florida, with the loan, the tax and the insurance, and has two ads for the same house. The new one calls it "high and dry". The older one names flood zone AE, and 4,380 dollars a year for flood insurance.

By the new ad alone the month costs about 2,515 dollars. With the flood insurance it comes to about 2,880, so the answer is *no*. The house is made up. The answer came from Claude Sonnet 5.6.

## In which countries?

In any country, and in any language that your assistant reads. It has [notes/](skills/open-house/notes) on buying and renting in Belgium, the Netherlands, Germany, France, the United Kingdom and the United States, and each rule there has an official source. For the rest it goes by what the model knows. Check any rule that decides for you.

## How good is it?

I tested it with Claude Sonnet 5.6 on made-up homes whose right answer was written down first. On twelve homes in ten countries, asked five times each without photos and without the notes, the verdict was right 60 times out of 60. On three of them both *no* and *maybe* count as right. On 89 harder ones in Belgium, with photos, it was right for 70 to 73, in four rounds. A plain question had 69 right, so chance may explain the difference. What the skill adds is the same form for every home, so that you can compare them, and the notes. Sonnet isn't the only model I asked about the twelve homes: see [how three others did](https://github.com/bahadirgezer/open-house/blob/main/docs/any-ai.md#how-well-each-model-does).

## What it can't do

It doesn't search property sites. It can't check whether the seller is telling the truth, and it can be wrong. It doesn't replace a survey or legal advice.

## Your data

The company behind your assistant receives what you share: the listing, the photos, your wishes and your budget. Its terms apply, and its settings say whether it may train its AI on them. The plugin sends me nothing.

If you let your assistant work in a folder, it reads your wishes there from `wishes.md`, if you have that file. It offers to keep them there, and its answers in `homes/`. It should write nothing before you say yes. Keep those files out of public repositories.

## More

- [Grade a home with any AI](https://github.com/bahadirgezer/open-house/blob/main/docs/any-ai.md) shows how it works in one picture, and says how to add it to Claude, ChatGPT, Claude Code, Codex and many other apps.
- [prompt.md](skills/open-house/prompt.md) is the whole prompt, with blanks to fill in yourself.
- You can [test your own model](https://github.com/bahadirgezer/open-house/blob/main/docs/any-ai.md#test-your-own-model) on the twelve homes.
- [Notes on your own country](https://github.com/bahadirgezer/open-house/blob/main/CONTRIBUTING.md#notes-on-buying-or-renting-where-you-live) are welcome, if you'd like to share how buying or renting works where you live.
- It grew out of a longer prompt: [Can one prompt replace six weeks of work?](https://bgezer.com/writing/six-weeks/)

Something is wrong, or not clear? [Open an issue](https://github.com/bahadirgezer/open-house/issues). Everybody can read it, so leave out your address. [SECURITY.md](https://github.com/bahadirgezer/open-house/blob/main/SECURITY.md) says how to report a security problem in private.

MIT licence. I wrote Open House while looking for a home of my own. [Bahadir Gezer](https://bgezer.com).
