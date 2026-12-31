# How I tested it

The homes in these tests are made up, and the right verdict for each was written down first. No test used real homes, or asked whether the buyers were happy with the home in the end.

## Is it better than just asking?

I asked about 89 homes in Belgium, one at a time and always for the same buyer: what they want, every ad, and every photo. An image model made the photos.

**I had already changed Open House after testing it on these same homes,** so it may do less well on yours.

| The right verdict, of 89 homes | Asked plainly | With Open House and its notes on Belgium |
|---|---|---|
| OpenAI’s `gpt-6.3-astra`, through Codex | 68 and 71 | 78 and 80 |
| Claude Sonnet 5.6 | 69 and 67 | 73, 71, 73, 70, 71 and 74 |

Each number is one round of all 89.

- **Asked plainly:** "Is this home worth a visit for me? Begin with yes, maybe or no and a score out of 100, and say why in two or three sentences." Claude got a longer question that explained the three answers. In both of its columns it was also told how far each home is from a station and from the centre.
- **With Open House:** [its prompt](../plugins/open-house/skills/open-house/prompt.md) and the [notes on Belgium](notes-sources.md), whose words changed a little between Claude's rounds. The prompt is a shorter version of the one in [Can one prompt replace six weeks of work?](https://bgezer.com/writing/six-weeks/)
- **What that leaves out:** I didn't ask ChatGPT itself about the 89 homes. It only says "Latest", so I can't tell if it uses the same model. And [the page in your browser](https://open-house.bgezer.com/grade-a-home) sends the prompt without the notes. Claude was right on 67 that way.

**Can you trust an *opportunity*?** With Open House it was right 89 times of 92 with OpenAI's model, and 241 of 250 with Claude. But some good homes became a *maybe*. Of the 51 that were worth a visit, OpenAI's model found 44 and 45, and Claude 39 to 41.

AI models marked the reasons too: [what they found](judges.md#the-second-comparison-on-89-other-made-up-homes).

## Do the photos matter?

Yes. With the words of the ad alone, about one *opportunity* in seven was wrong. With the photos it was one in eighteen, though more of the good homes became a *maybe*. I asked both models about the 89 homes, with a short question instead of Open House's prompt.

## Does it work in other countries?

I made up twelve homes to buy or to rent in ten countries. On three of them *no* and *maybe* both count as right. Claude Sonnet 5.6 gave an accepted verdict for each of the twelve homes in five runs using the text alone. Repeating the same examples tests consistency. It tells us little about an unfamiliar home.

The twelve homes and their answers are [public](../bench/abroad.json). You can [test your own model](any-ai.md#test-your-own-model) with them, or see [how other models did](any-ai.md#how-well-each-model-does).

## The condo in the picture

On 30 December 2026 I asked ChatGPT on the web about it three times, each time in a new temporary chat with Open House selected:

> Is this one worth a visit for me? I can pay $400,000 at most, for the home and for anything I'd have to take over with it. I want two bedrooms, a balcony and a place to park.
>
> 2-bedroom condo in the South Loop, Chicago. $389,000\
> 2 beds, 2 baths, 1,140 sq ft, built 2004. HOA $587 a month.
>
> Bright corner unit with floor-to-ceiling windows and a balcony with lake views. Updated kitchen with quartz counters, hardwood floors, in-unit washer and dryer. One garage space is included. The building has a doorman, a gym and a roof deck. Special assessment for facade repairs: $21,400 remaining. Steps from the Roosevelt station, the lakefront and the museums. Easy to show, don't miss it!

Each time the card said *maybe*, 65, with $11,000 left at the asking price and $10,400 over the limit if the buyer has to pay the assessment. Only the words changed, and the picture shows the second card. In three more chats later that day the score was 69, 69 and 65.

Without Open House, ChatGPT also found the assessment three times out of three, added up the $410,400 and said to ask who pays. It wrote about 500 words each time and gave no score.

## Can it judge many homes in one message?

Yes. I gave both models the words of the 89 homes, one by one and then 11 or 12 in one message, again with a short question. Claude had 82.0% right one by one and 83.1% together, and OpenAI’s model 83.1% and 84.5%.
