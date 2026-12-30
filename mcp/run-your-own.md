# Run your own

## On your computer

You need Python 3.9 or later and no other package. Get the code and see which countries your server lists. Add a country to see what the assistant gets for a home there.

```bash
git clone https://github.com/bahadirgezer/open-house
cd open-house
python3 mcp/run.py --guide
python3 mcp/run.py --guide US
```

Then add it to the program you use, still in the folder `open-house`. The first line is for Claude Code, the second for Codex. The `--scope user` option makes it available in every Claude Code project.

```bash
claude mcp add --scope user open-house -- python3 "$PWD/mcp/run.py"
codex mcp add open-house -- python3 "$PWD/mcp/run.py"
```

The program starts the server when it needs it, and stops it again. The server sends nothing over the internet.

For a program that wants an address, start it by hand and give it `http://127.0.0.1:8765/mcp`. Only your own computer can reach that.

```bash
python3 mcp/run.py --http 8765
```

I tried these ways on a Mac, and not on Windows or Linux.

## Online, at Cloudflare

You need [uv](https://docs.astral.sh/uv/), [Node](https://nodejs.org) 22 or 24, and a Cloudflare account. If others will use your server, first put your own name and address into [privacy.md](privacy.md), [terms.md](terms.md), `FRONT` in [web.py](src/open_house/web.py) and `CARD` in [talk.py](src/open_house/talk.py). The server shows the first three at `/privacy`, `/terms` and `/`. `CARD` is for directories, which find it through `/.well-known/ai-catalog.json`.

From the folder `open-house`:

```bash
cd mcp
corepack pnpm install
uv run pywrangler deploy
```

The first time it asks you to sign in. At the end it prints your server's address. Put `/mcp` after it when you give it to an AI assistant. This says whether it answers as your own computer does, and how fast:

```bash
python3 run.py --same https://YOUR-SERVER.workers.dev/mcp
```

**What it costs.** Cloudflare's [paid plan](https://developers.cloudflare.com/workers/platform/pricing/) is $5 a month. It includes ten million requests and 30 million milliseconds of computing. The computing runs out first: on our server a question in a chat makes several requests and takes about 50 milliseconds. So about 600,000 questions a month are included, and a million would cost about $0.40 more. The free plan stops a request after 10 milliseconds of computing. Our median is 7 and our average 12.6, so it would stop some requests.

**The rate limit.** Anybody with the address can ask. [The server](wrangler.jsonc) accepts 3,000 requests a minute at each Cloudflare location, from everybody together. This puts no ceiling on your monthly bill. On a paid plan, set [a spending alert and a limit](https://developers.cloudflare.com/billing/manage/spend-management/) in Cloudflare. The limit stops all Workers in your account until the next month, and it can come a little late.

**Taking it back.** `uv run pywrangler rollback` goes back to the version before. `uv run pywrangler delete` takes the server away.

## Change what it says

It gives out [the text of the skill](../plugins/open-house/skills/open-house/SKILL.md), so your server says what you change there.

It also gives out the [notes](../plugins/open-house/skills/open-house/notes) on the home’s country, if there are any. To add a country, [write its notes and list their sources](../CONTRIBUTING.md#notes-on-buying-or-renting-where-you-live), and name the file after the country.
