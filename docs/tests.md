# How I tested it

The homes in these tests are made up, and AI models wrote most of them. For each one the right verdict, and what decides it, were written down before the test. Then every home was one message to the model, with [the prompt](../plugins/open-house/skills/open-house/prompt.md) word for word.

| Homes | What came out with Claude Sonnet 5.6 |
|---|---|
| 12 to buy or rent in ten countries, asked five times each on 29 December 2026, without photos | The right verdict 60 times out of 60. On three of the twelve, *no* and *maybe* both count as right. An earlier test gave 59, with a *maybe* for a flat that should have been a *no*. |
| 89 in Belgium, with ads in Dutch and French, photos, and faults planted in most of them | The right verdict on 73. It named every fault that decided the answer. Six answers held something that isn't so. |

At list price a home with photos cost about five cents and took 23 seconds. One without photos cost under two cents and took 11.

**What it got wrong.** On the 89 it was mostly too careful: ten times it said *maybe* where the answer was *opportunity*.

**What the local notes add.** The skill has [notes on Belgium](../plugins/open-house/skills/open-house/notes/belgium.md), and those answers were given with them. Without them the same model was right on 67 of the 89: eight homes worse, two better. That can still be chance. [The page in your browser](https://open-house.bgezer.com/grade-a-home) has no local notes, so it says 67.

**What the tests can't show.** On the twelve homes only the verdict was checked, and not the reasons. On the 89 homes AI models marked the reasons too: [who marked them](judges.md#the-second-comparison-on-89-other-made-up-homes). They aren't published. No test used real homes, or asked whether the buyers were happy with the home in the end.

**Where the prompt comes from.** It is a shorter version of the one in [Can one prompt replace six weeks of work?](https://bgezer.com/writing/six-weeks/), which had 76 of the 89 verdicts right.

**Try it yourself.** The twelve homes and their right answers are [public](../bench/abroad.json), so you can [test your own model](any-ai.md#test-your-own-model) with them, or see [how other models did](any-ai.md#how-well-each-model-does).
