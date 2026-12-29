# Hunt: a search of your own

Try a run with two made-up homes [on your own computer](#on-your-own-computer). You don’t need a Cloudflare account for that. For a daily search and alerts on your phone, set up your site [in the cloud](#in-the-cloud).

I tested the local setup and [deployment on an existing Cloudflare account](#in-the-cloud), but I haven’t tested the scheduled task or phone alerts with this setup.

## On your own computer

It needs macOS or Linux, git, [Node](https://nodejs.org) 22 (22.18 or later) or 24, [uv](https://docs.astral.sh/uv/), and [Claude Code](https://code.claude.com/docs/en/setup), signed in with a paid Claude plan.

**1. Get the code and its packages.**

```bash
git clone https://github.com/bahadirgezer/open-house
cd open-house
uv sync
(cd site && corepack pnpm install)
```

Type everything that follows in this folder, `open-house`.

**2. Make the site.**

```bash
uv run python -m house setup --local
```

It makes an empty database, a password for you and a token for the run, all in `out/local/`. Then it shows the password.

**3. Start it,** in a terminal that stays open. Ctrl-C stops it.

```bash
(cd site && corepack pnpm exec wrangler dev --local --config ../out/local/wrangler.jsonc)
```

**4. Sign in.** Open <http://localhost:8787> in Chrome or Firefox and type the password.

**5. Say what you look for.** These values fit the two made-up homes of step 6.

1. Under **The search**, tap the row under **Where** ("0 postcodes"), type `Mechelen` and choose "Mechelen, 2800" in the list.
2. Go back to **The search**: up to `380000`, bedrooms `2+`.
3. Choose **Add a place**. Name it `Station`, type `Mechelen` under "Where it is" and choose "Mechelen, Station" in the list.
   In a hunt of your own, give a place every spot that would do. With a limit on it, a home is dropped before a judge reads the ad if its own point on the map lies more than 50 metres beyond that limit from every spot you gave, even beside a station that you left out. A home without a point of its own is kept.
4. **Save**. One Save keeps all three. The page says "Not used yet" until a run has searched with it.
5. Under **Guidance**, write what you want in your own words, and **Save**. For these homes, for instance:

```text
1. A home to live in ourselves, in or around Mechelen.
2. Near the station. Under 2 km is good, 4 km is the limit.
3. At least two bedrooms.
4. 380,000 euros is the most we can pay, with a place for the car in it.
5. Light. Sun in the living room or on a terrace.
6. No big building works. Painting and a new kitchen are fine.
```

[Three searches over the same homes](../examples/README.md#three-searches-over-the-same-homes) show how much the wishes decide.

**6. Put two made-up homes in,** in a second terminal, in the same folder. The first line tells this terminal where the site is and gives it the run's token.

```bash
. out/local/run.env
uv run python -m bench.example_collect
uv run python -m house load out/examples.json --kind mac
```

**7. Run,** in the same terminal as step 6, which knows where the site is. A run is a session of Claude Code that does what the program tells it, step by step. The first judge assesses both homes. The second checks any opportunities. It takes a few minutes and counts for your Claude plan.

```bash
claude -p "Read ROUTINE.md in this folder and follow it exactly, but leave --collect out of its first step." --model claude-sonnet-5-6 --allowedTools "Bash(uv run python -m house:*)" Read Agent "Edit(out/**)"
```

It may begin with a warning that this folder is not trusted. The command itself says what the run may use, so that does no harm.

**8. Check the run.**

```bash
uv run python -m house doctor --local
```

Each line begins with `well` or `NO`, and below a `NO` stands what to do. It asks each model that a run uses for one word. The two homes are now on **Today**.

Prices in the lists include the extras that you must buy with the home, as far as House Hunt recognises them in the ads. If none of them is a parking space, the prices also include an optional garage, or a space that could be one. The **Maximum** price filter ignores optional costs, so you can still find a home you could afford without the garage.

The run prints no words from an ad or a judge’s answer because an ad could try to steer the session. Look for withheld site replies in `out/run/site-said.txt` and the reasons for a refused answer in `out/run/<run>/<hunt>/screen.problems.txt` or `out/run/<run>/<hunt>/<home>/<stage>.problems.txt`.

Open either home and its photos won’t load in your browser because they point to a made-up site, `site-a.example`.

**Once more?** For half an hour after a run ends, the program still takes it for the current one. `rm -rf out/run` makes it forget that; then load and run again.

**To take it all away,** stop the site and delete the folder `out` with `rm -rf out`. This also deletes everything `house try` made in `out/try`.

If another program already uses port 8787, type `uv run python -m house setup --local --port 8790`. It keeps what is there. The site's address is then the one that `setup` shows.

### Real ads

Check the terms on each [property site](sources.md) before you switch its reader on. Leave it off if the site forbids automated reading.

Your settings stand in `config/my.toml`. If you have that file already, keep it. If not, this makes it from the example, and never goes over one that is there:

```bash
cp -n config/my.example.toml config/my.toml
```

In it, name the readers that you want in `on`, by their names in `schema/sources.json`, and put your own e-mail address or page in `contact`. Every request carries it, so that a site can ask you to stop. `doctor --local` then says whether the file is right.

From then on, leave the words `but leave --collect out of its first step` out of step 7. A first run in a new search has much to read: up to an hour, and up to 90 homes to judge. **This was tried up to its first step, not with a real site.**

## In the cloud

**What I tested on 27 December 2026.** The Cloudflare account already had a hunt on the paid plan. I created a second site, ran `house doctor`, deployed the site again and took it down. It had no search, homes or runs. The older site still answered afterwards.

| Step | What to look for | What I verified |
|---|---|---|
| `wrangler login` | A browser opens, and `house setup` no longer says that nobody is signed in | I was already signed in |
| `house setup` | It ends with an address, then the password and the token, once each. `site/made.json` is there | It took about a minute. I didn’t test choosing a `workers.dev` name on a new account. |
| The address | It may take some minutes. Then it asks for the password, and takes it | The prompt appeared at once. I didn’t enter the password. |
| The paid plan's limits | Every page is drawn, The search too, and `wrangler tail` shows no "exceeded" | No |
| The timers | Cloudflare's page of the Worker lists two, and at 17 past the hour one has run | Both were set. I didn’t check whether they ran. |
| `house doctor`, before the first run | A `NO` for each thing that is still to do, and `well` for the database, the secrets and the address | Yes |
| `house setup` once more | It ends with "has the code of this folder now". The old password still opens the site | I saw the message after half a minute. I didn’t test the old password. |
| `gh repo create`, and the push | The repository is private, and `house doctor` says so | No |
| Connecting GitHub at claude.ai | The task's form offers your repository | No |
| The environment and its network secret | A run gets past its first step. `401` in what it says means that the token does not arrive | No |
| The scheduled task | After **Run now**, `house doctor` says when the run came, from which commit and how it ended. The next day another came by itself | No |
| A reader on a property site, from the cloud | **Health** names each reader with ads read, and no block | No |
| The phone | The test arrives, and later a push for a new home | No |
| `git pull` of a newer version | It meets no change of yours, and `house setup` then sends it | No |
| `house setup --take-down` | It names what it deletes. Afterwards Cloudflare lists neither, and whatever else the account had is still there | Yes, also when it was cut off halfway and typed again |

It needs, beside the above, a GitHub account and a [Cloudflare](https://dash.cloudflare.com) account on its paid Workers plan, 5 dollars a month. The free plan is not promised: a page of the search takes more computing than it allows. And it needs at least one reader switched on. A key for Claude's API is not enough here: the run is a scheduled task of a Claude plan.

**What a command does, and what only you can.** Everything on Cloudflare is made by `house setup`, from `site/wrangler.jsonc`. What it made it writes down in `site/made.json`: the name, the database's id, the address, the timers, and the names of the secrets, never what they hold. `house doctor` compares your account with that record, and `house setup --take-down` deletes what stands in it. These steps remain clicks:

- the accounts, and Cloudflare's paid plan;
- the yes to `wrangler login`;
- at claude.ai: connecting GitHub, the environment with its network secret, and the scheduled task;
- on the phone: the Home Screen and the yes to notifications.

**1. A private repository of your own.** On GitHub, make a new **private** repository, empty (or, with GitHub's own program: `gh repo create my-hunt --private`). Not a fork: a fork of a public repository is public. Then, with your own names in it:

```bash
git clone https://github.com/bahadirgezer/open-house my-hunt
cd my-hunt
git remote rename origin open-house
git remote add origin https://github.com/YOU/my-hunt.git
git push -u origin main
uv sync
(cd site && corepack pnpm install)
```

**2. Sign in to Cloudflare.** A browser opens.

```bash
(cd site && corepack pnpm exec wrangler login)
```

**3. Make the site.**

```bash
uv run python -m house setup
```

It makes a database, its tables, four secrets and the site on your account, and writes `site/wrangler.jsonc`, `site/made.json` and `config/my.toml`. A new account is asked for a name: your site will be at `https://house.NAME.workers.dev`. Cut off halfway, type it again: it goes on where it was. One case is left: if the connection breaks in the very moment that the database is made, the next try finds a database that nothing says is yours. It then asks for another name.

The Worker and the database are both called `house`. If your account has something of that name already, the command stops and leaves it alone. Then choose another name, as you do for a second hunt beside the first, which needs a folder and a repository of its own:

```bash
uv run python -m house setup --name house-2
```

At the end it shows the password, and then the run's token, **once each**. Put both in your password manager. After each it waits until you press Return.

**4. Sign in** at the address that it shows, and say what you look for: The search, at least one place, and Guidance, as in step 5 above, with your own wishes.

**5. The readers and your contact.** `house setup` has written `config/my.toml` for you, with your site's address in it: **do not copy the example over it.** Change two lines in it: in `on`, the readers that you want, by their names in `schema/sources.json`, after you have read those sites' terms; in `contact`, your own e-mail address or page.

Then send three files to your repository, since a run in the cloud sees only what was pushed. They hold your account's id of the database, your site's address and your contact, and no secret. A private repository may hold them, a public one should not.

```bash
git add config/my.toml site/wrangler.jsonc site/made.json
git commit -m "My settings"
git push
```

**6. The task in the cloud.** This prints every field that you fill in:

```bash
uv run python -m house setup --task
```

At [claude.ai/code](https://claude.ai/code): connect GitHub and give it your private repository. Make a cloud environment with **Full** network access and, once it is saved, the run's token as its network secret. The token is added to requests on their way to your site, so no session ever holds it. Then make the scheduled task at [claude.ai/code/routines](https://claude.ai/code/routines).

**7. Run it once by hand:** **Run now** on the task's page. It says before it judges how many homes wait. When it has ended:

```bash
uv run python -m house doctor
```

If no run arrived, it names the three things that go wrong, in the order in which they do. It also says when your account no longer has what `site/made.json` says. Only the timers it cannot compare: wrangler does not tell them, and every deploy sets them from `site/wrangler.jsonc`.

**8. Your phone,** before you go on: a home that is found while no phone is set up is only on Today, and is not pushed later. Open the site on the phone, add it to the Home Screen, open it from there, and under **Settings**, **Notifications** turn them on and send the test.

**9. Teach it your taste.** Open **Teach it your taste**, answer what you like, and choose **Done, turn pushes on**. Nothing is pushed before that, and what was judged before is not pushed later. The site [decides which homes reach your phone](how-it-works.md#what-reaches-your-phone).

**Changing your wishes.** Your answers and notes go to the judges of that home alone. To change your wishes for the whole hunt, edit **Guidance**. If a home still fits your search, it goes back in the queue when any of these apply.

- The screen ruled it out.
- It has a final verdict.
- The first judge gave it at least 65 points, or the site sent no score with the assessment.

An assessment below 65 can stand until the information about the home changes.

**A newer version of the code:** `git pull open-house main`, `git push`, then `uv run python -m house setup`. Typed again, `house setup` sends the code of this folder as it is now, adds the tables that are new, and keeps every secret. It stops when this folder is older than what runs, but **it notices that only by the tables**: when the database was given a table file that this folder lacks. An older version with the same tables goes over the newer one without a word. So pull first, always.

For a local site, run `uv run python -m house setup --local` again and restart the site. With or without `--local`, setup checks stored ads for parking and extra costs on your computer and updates the prices without asking a model.

Update the site before the next run so the second judge can read any assessment still waiting for a decision. An earlier verdict stands while the wishes and facts behind it are the same. If settling a disagreement changes something that matters, such as the energy label, the home goes back in the queue.

**To take it all away:** this deletes the Worker and the database that `site/made.json` names, and nothing else. It shows them first, and waits until you have typed the name. **Then wrangler asks twice more,** once for the Worker and once for the database: say yes to both. It cannot be undone. Cut off between the two, type it again: it shows what is left, and goes on.

```bash
uv run python -m house setup --take-down
```

It stops when `site/made.json` is not there, when neither thing is on the account that is signed in, or when something of that name on your account is not what was made here. The scheduled task and the environment you delete yourself, at [claude.ai/code](https://claude.ai/code).
