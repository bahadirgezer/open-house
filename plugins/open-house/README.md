# Open House

**Is this home worth a visit?** Give your AI assistant the listing and say what you want in a home. It answers *opportunity* (go and see it), *maybe* or *no*, with a score out of 100, what doesn't add up and what to ask the agent.

## Try it

Once you have added Open House, send your assistant a listing in the chat, as text, a link, a PDF, screenshots or photos, and ask:

- *"Is this home one for us? We want two bedrooms near a station, and we can pay 380,000, parking included"*
- *"Compare these three listings against my wishes, and rank them"*
- *"What are the red flags in this ad?"*

If it doesn't know yet what you want, it asks once. If it can't open a link, paste the ad and attach the photos.

## An example

A buyer can pay 2,700 dollars a month for a house in Florida, with the loan, the tax and the insurance, and has two ads for the same house. The new one calls it "high and dry". The older one names flood zone AE, and 4,380 dollars a year for flood insurance.

Going by the new ad, the month would cost about 2,515 dollars. With the flood insurance it comes to about 2,880, so the answer is *no*. The house is made up. Claude Sonnet 5.6 gave this answer.

## In which countries?

In any country, and in any language that your assistant reads. The plugin has notes on buying and renting in Belgium, the Netherlands, Germany, France, the United Kingdom and the United States, and the project lists an official source for each rule. For other countries it goes by what the model knows. If a rule could change your decision, check it with an official source.

## Where it runs

I tried it in Claude Code and Codex. [Grade a home with any AI](https://github.com/bahadirgezer/open-house/blob/main/docs/any-ai.md) says how to get it there, and into Claude, ChatGPT and more than 70 other apps and agents that take a skill.

In any other AI chat it works as a prompt. Paste the ad [on this page](https://open-house.bgezer.com/grade-a-home), say what you want, and copy the prompt it makes into your chat. Then attach the photos, if your chat takes them. The prompt comes without the notes on your country.

## Ads to try it on

Try it on these made-up ads: [a flat](https://open-house.bgezer.com/ads/2277103), [another flat](https://open-house.bgezer.com/ads/2284416) and [a house with a garden](https://open-house.bgezer.com/ads/2280015).

They are in Dutch, and you can ask in English.

## How good is it?

I tested its instructions with Claude Sonnet 5.6 on made-up homes whose right answer was written down first. I asked about each of twelve homes in ten countries five times, without photos and without the notes, and the verdict was right 60 times out of 60. England and Scotland count as two countries there. On three of the twelve, both *no* and *maybe* count as right. On 89 harder ones in Belgium, with photos, it was right for 70 to 73, in four rounds. A plain question had 69 right, so chance may explain the difference. What Open House adds is a fixed form for the answer, the notes, and an order to see several homes in.

The twelve homes and their right answers are public, so you can [test your own model](https://github.com/bahadirgezer/open-house/blob/main/docs/any-ai.md#test-your-own-model) with them, or see [how three others did](https://github.com/bahadirgezer/open-house/blob/main/docs/any-ai.md#how-well-each-model-does). The 89 homes in Belgium aren't published.

## What it can't do

It doesn't search property sites. It can't check whether the seller is telling the truth, and it can be wrong. It doesn't replace a survey or legal advice.

## Your data

If your assistant runs online, the company behind it receives what you share: the listing, the photos, your wishes and your budget. Its terms apply, and its settings say whether it may train its AI on them. The plugin sends me nothing.

If you let your assistant work in a folder, it looks for your wishes in a file called `wishes.md` there. It offers to save your wishes there and its answers in `homes/`. It should write nothing before you say yes. Keep those files out of public repositories.

## Help

Something is wrong, or not clear? [Open an issue](https://github.com/bahadirgezer/open-house/issues). Everybody can read it, so leave out your address. If you find a hole, such as an ad that gets your assistant to do more than read it, [SECURITY.md](https://github.com/bahadirgezer/open-house/blob/main/SECURITY.md) says where to write.

MIT licence. Made by [Bahadir Gezer](https://bgezer.com).
