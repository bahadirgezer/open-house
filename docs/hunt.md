# Hunt: a search of your own

Hunt looks for homes to buy in Flanders and Brussels every day, judges them by your wishes and shows them on a site of your own. You can begin in three ways.

**Let your AI agent set it up.** Give this to Claude Code, or to another agent that can type commands on your computer:

```text
Set up the daily search of https://github.com/bahadirgezer/open-house on this computer. Follow its docs/hunt.md. First show me that it works, with the two example homes. Then tell me what I still have to do myself.
```

**Or type four commands.** You need macOS or Linux, git (a Mac offers to install it when you first type `git`), [Node](https://nodejs.org) 24 or the newest 22, [uv](https://docs.astral.sh/uv/), and [Claude Code](https://code.claude.com/docs/en/setup), signed in with a paid Claude plan. Once you have them, open a new window of the Terminal app and type one line at a time:

```bash
git clone https://github.com/bahadirgezer/open-house
cd open-house
uv run python -m house setup --local --example
uv run python -m house run
```

The third makes a site on your computer and starts it, with a made-up search and two made-up homes in it. It shows the address, for Chrome or Firefox, and the password. The fourth lets the judges see the homes. Together they took under three minutes when I tried them. The run counts towards your Claude plan: $0.55 at list price.

**Or go on to [the cloud](#in-the-cloud),** for a search that goes on when your computer is off, with alerts on your phone. [Where to run it](deploy.md) has other places, such as a small Linux machine with Docker.

## What I have tried

| What | Tried? |
|---|---|
| The third and fourth command above | Yes, three times, on a Mac on 29 December 2026. With nothing downloaded before, they took 54 and 88 seconds. Not on Linux |
| An AI agent that sets it up by itself | Yes, with an earlier version of this page. Not with this one |
| Typing in your own search | Yes, on a site on your own computer |
| A run every day on your own computer | Yes, on a Mac: it began by itself on two occasions, with the example homes. Not for days in a row, and not on Linux |
| A run that reads a property site, set up as this page says | No |
| A site on Cloudflare: made, checked, sent again, taken down | Yes, on 27 December 2026, on an account that had the paid plan already. Another site on it still answered afterwards |
| Signing in to Cloudflare during the set-up, or with a new account | No |
| The private repository, the task in the cloud and its network secret | No |
| The site’s timers on Cloudflare | They were set. I didn’t check whether they ran |
| Alerts on a phone | No |
| A newer version of the code on a site with homes in it | No |

## On your own computer

Type these in the folder `open-house`: in a new window, `cd open-house` comes first. Each is safe to type twice.

| To | Type |
|---|---|
| start the site, or see its address and password again | `uv run python -m house site` |
| stop it | `uv run python -m house site --stop` |
| let a run begin, which reads new ads and has new homes judged | `uv run python -m house run` |
| see what stands in the way, and what to do about it | `uv run python -m house doctor --local` |
| delete the site and all that is in it | `uv run python -m house setup --local --take-down` |

The site goes on when you close the terminal. `doctor` asks each model that a run uses for one word, about $0.10 at list price in all: add `--no-models` to leave that out. The last command asks first. For an agent: start a run in the background, where it says how far it is, and add `--yes` to the last command once the person has agreed.

After the first run both homes are on **Today**. One is the [bright flat](https://open-house.bgezer.com/p/p_5afcdde156b0d740) of the example online: it costs €342,000, and you must buy a parking space of €19,000 with it. There it got 78 points, and the other home 66. Judges don’t answer the same twice: in two runs on 29 December the flat got 80 both times, and the other home 57 and 62.

### Your own search

**1. Delete the example and make an empty site.**

```bash
uv run python -m house setup --local --take-down
uv run python -m house setup --local
```

**2. Say what you look for.** On the site, open **Settings**, then **The search**. Choose where, up to which price and how many bedrooms. Choose **Add a place**, such as your work or a station, and **Save**. Go back to **Settings**, open **Guidance**, write what you want in your own words, and **Save**. [Three searches over the same homes](../examples/README.md#three-searches-over-the-same-homes) show how much the wishes decide.

If you set a limit on a place, a home further away is dropped before a judge reads its ad. So give the place every spot that would do, such as each station.

**3. [Switch on a property site](#real-ads)** and let a run begin. The first one can take an hour, and judges up to 90 homes: [what that takes](how-it-works.md#what-a-day-takes) of your Claude plan.

### Real ads

Check the terms of each [property site](sources.md) before you switch its reader on. Leave it off if the site forbids automated reading. This makes your settings, and leaves a file that is there as it is:

```bash
cp -n config/my.example.toml config/my.toml
```

Open `config/my.toml` in a text editor: on a Mac, `open -e config/my.toml` does that. In `on`, name the readers that you want, and in `contact` put your own e-mail address or page: [this is how the two lines look](sources.md#how-to-switch-one-on). Every request carries your contact, so that a site can ask you to stop.

### Every day

```bash
uv run python -m house daily --at 8:00
```

It first asks each model for one word, as `doctor` does. From then on a run begins every day at 8:00, by your computer’s own scheduler: launchd on a Mac, cron on Linux. Type `uv run python -m house daily` to see how the last ones went, and add `--off` to take it away.

A Mac that sleeps at that time begins when it wakes. A computer that is off skips the day. macOS may keep a program that starts by itself out of Documents, Desktop and Downloads, so keep the folder elsewhere. You see the homes on this computer only, and get no alerts.

### When something goes wrong

If the terminal says `command not found` of something that you have just installed, open a new window. For everything else, ask `doctor` first.

A run shows no words of an ad or a judge, because an ad could try to steer whoever reads along. Its session may type only a run’s own commands, and cannot open the folder with your site’s password. What the session said is in `out/local/run.log`, and why an answer was refused in a `problems.txt` under `out/run/`.

**For a newer version** type `git pull`, then `uv run python -m house setup --local`. It keeps what is in your site.

## In the cloud

You also need a GitHub account and a [Cloudflare](https://dash.cloudflare.com) account on its paid Workers plan, $5 a month. The free plan may stop at a page that takes much computing. A key for Claude’s API is not enough: the run is a scheduled task of a Claude plan.

**1. Make a private repository.** On GitHub, make a new repository that is **private** and empty. Don’t fork: a fork of a public repository is public. Then, with your own names:

```bash
git clone https://github.com/bahadirgezer/open-house my-hunt
cd my-hunt
git remote rename origin open-house
git remote add origin https://github.com/YOU/my-hunt.git
git push -u origin main
```

GitHub takes no password here. If it asks for one, get [GitHub’s own program](https://cli.github.com), type `gh auth login`, and push again.

**2. Make the site.**

```bash
uv run python -m house setup
```

Your browser opens if nobody is signed in to Cloudflare: say yes there. A new account is asked for a name, and your site will be at `https://house.NAME.workers.dev`. At the end you see the password and the run’s token, **once each**. Put both in your password manager. Cut off, type it again: it goes on where it was.

What it made stands in `site/made.json`. If your account has something else called `house`, it stops and leaves that alone. Then add another name, such as `--name house-2`. A second hunt needs that too, in a folder and a repository of its own.

**3. Say what you look for** at the address that it shows, as for [your own search](#your-own-search).

**4. Switch on a property site.** The command made `config/my.toml` with your site’s address in it, so don’t copy the example over it. Fill in `on` and `contact`, as for [real ads](#real-ads). Then push three files, since a run in the cloud sees only what was pushed. They hold no secret.

```bash
git add config/my.toml site/wrangler.jsonc site/made.json
git commit -m "My settings"
git push
```

**5. Make the task.** This prints every field that you fill in:

```bash
uv run python -m house setup --task
```

At [claude.ai/code](https://claude.ai/code), connect GitHub and give it your private repository. Make an environment with **Full** network access, and once it is saved, give it the run’s token as its network secret. Then make the scheduled task at [claude.ai/code/routines](https://claude.ai/code/routines).

**6. Choose Run now** on the task’s page. When the run has ended, this says how it went, or which three things to look at if none arrived:

```bash
uv run python -m house doctor
```

**7. Set up your phone** before you go on: a home that was found without one is not pushed later. Open the site on the phone, add it to the Home Screen and open it from there. Under **Settings**, **Notifications**, turn them on and send the test.

**8. Teach it your taste.** Open **Teach it your taste**, answer what you like, and choose **Done, turn pushes on**. Nothing is pushed before that. [What reaches your phone](how-it-works.md#what-reaches-your-phone) says how the site decides.

### Later

**Other wishes:** change them under **Guidance**. Homes that the screen ruled out, that had a second judge or that got 65 points or more are judged again if they still fit your search. The others keep their verdict until something about the home changes.

**A newer version:** type this before the next run. It keeps every secret and what is in your site. Always pull first, because `house setup` sees that your folder is older than the site only when a table is missing.

```bash
git pull --no-rebase --no-edit open-house main
git push
uv run python -m house setup
```

**Take it all away:** this deletes the Worker and the database named in `site/made.json`, and nothing else. It waits until you have typed the name. Then wrangler asks twice more: say yes to both. It cannot be undone. Delete the task and the environment yourself at [claude.ai/code](https://claude.ai/code).

```bash
uv run python -m house setup --take-down
```
