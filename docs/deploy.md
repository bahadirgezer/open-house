# Where to run it

The daily search has five pieces. They can all be in one place, or each somewhere else. [Hunt, step by step](hunt.md) has the two ways that need the least: your own computer, and Cloudflare with a scheduled task at Claude. This page has a third: containers, on any machine that has Docker, at home or at a provider.

**What was tried, on 29 December 2026.** [A workflow](../.github/workflows/linux.yml) took the steps of this page on new machines of GitHub's with Ubuntu 26.04, on x64 and on ARM. Each time that was the site with two made-up homes, a whole run in which a stand-in gave the judges' answers, a run that began at its hour, a restart, and the images built once more. The site ran on a Mac too, under Node 22.18 and 24.22, and gave the same answers to 694 requests as Cloudflare's own program did there. **Nobody has tried yet:** a certificate from outside, alerts on a phone, a run with Claude itself in a container, and the providers below.

## Start a site on this computer

For a personal site that keeps your changes, run `node site/host/serve.mjs local` in the repository with Node 24 or 22.18 and later on the 22 line. The first run creates a database and a password. Open the printed address, sign in and save a search. Press Ctrl-C to stop. Use the same command next time. Your search and password stay the same.

The site listens on this computer only. It tries port 8787 on the first run, then a free port if necessary. To choose a port on first use, run `node site/host/serve.mjs local 8791`. The password is in `data/site/site.env`. Keep that folder private. To use another empty directory, run `HOUSE_DATA=/path/to/folder node site/host/serve.mjs local` on macOS or Linux. Always use that same directory to reopen it. If setup is interrupted, keep the old files and choose a new empty directory. No account, Docker, property reader or AI model is needed for the site.

The site starts empty. It does not collect listings or ask a judge. For the fifteen saved homes use `node look.mjs`. For an example with a working daily run use [Hunt](hunt.md#on-your-own-computer) instead. These are separate sites with separate data. If a saved site’s port is busy, stop the other site first.

## Put it on a server

The container steps work wherever you have Docker Compose, a domain name and persistent storage. The same application runs on different hosts. This page does not say how to move a site between hosting providers. You can [try a restore](#restore-a-copy) on a fresh instance.

## The five pieces

| Piece | What it does | What it needs | Where it can be |
|---|---|---|---|
| **The ads** | Brings in the homes that are for sale | A property site whose terms allow it | [The readers](sources.md) that you switch on |
| **The run** | Once a day: collects the ads, joins those of one home, asks the judges | Python with uv, Claude Code, 4 GB of memory, and time: up to an hour, by estimate. After four hours it is stopped | A scheduled task at Claude, your own computer, a machine with Docker, GitHub Actions |
| **The site** | Shows the homes, and keeps your search, your wishes and your answers in its database | Node and a real disk, or a Cloudflare account. An address with https | Cloudflare, your own computer, a machine with Docker |
| **The alerts** | Tell your phone about a home | A site with https that your phone can open | They come with the site |
| **The AI** | Reads and judges | A paid Claude plan, or a key for Claude's API | [Signing in to Claude](#signing-in-to-claude) |

The run knows two things about the site: its address and one token. So you can mix them:

- **Both on one machine** with 4 GB of memory. That is what [the steps](#with-containers) make.
- **The site on a small machine, the run at Claude.** Take steps 1 and 2 of [this page](#with-containers), and steps 1, 4 and 5 of [Hunt, in the cloud](hunt.md#in-the-cloud). No command has made your settings here, so do it yourself: type `cp -n config/my.example.toml config/my.toml`, and put your site's address in that file, after `site =`. It is the only file that you push in step 4. The task's token is the `HOUSE_TOKEN` that `docker compose run --rm --entrypoint cat site /data/run.env` shows. Choose **Run now** on the task's page, and look on your site for what came of it: `house doctor` knows only a site on Cloudflare. Nobody has tried this mix.
- **The site on Cloudflare, the run on a machine of your own** or in GitHub Actions. [`deploy/run.py`](../deploy/run.py) does one run. It needs uv, Claude Code, and [three lines](#signing-in-to-claude) in its environment. Nobody has tried this mix either.

## The places

At all of them you do the same: get a small machine with Linux, put Docker on it, and take [the steps below](#with-containers). Prices are for a month and without tax, read on 29 December 2026 from the pages that are linked. What Claude costs comes on top.

| Place | What to take | A month | What to watch out for | Tried? |
|---|---|---|---|---|
| **Your own computer** | [Hunt, on your own computer](hunt.md#on-your-own-computer) | Nothing | It works while the computer is on. No alerts on your phone, since there is no https | Yes, with two example homes |
| **Cloudflare and Claude** | [Hunt, in the cloud](hunt.md#in-the-cloud) | [$5](https://developers.cloudflare.com/workers/platform/pricing/) | The run counts for your Claude plan | The site was made and taken down. The scheduled task was not tried |
| **A computer at home** that stays on, such as a Raspberry Pi | 4 GB of memory or more, and Linux of 64 bits | Its electricity | Your router has to pass ports 80 and 443 on to it. A memory card can die, and your homes are on it | No |
| **Hetzner** | CX23: 2 processors, 4 GB, 40 GB of disk | [€5.99](https://www.hetzner.com/cloud/cost-optimized/), with an address | On that day the page called every size of this kind unavailable | No |
| **DigitalOcean** | Basic Droplet: 2 processors, 4 GB, 80 GB of disk | [$24](https://www.digitalocean.com/pricing/droplets) | For the site alone, 1 GB at $6 should do | No |
| **AWS** | Lightsail: 2 processors, 4 GB, 80 GB of disk | [$24](https://aws.amazon.com/lightsail/pricing/), with an address | For the site alone, 1 GB at $7 should do. EC2 bills the disk and the address apart | No |
| **Google Cloud** | Compute Engine e2-medium: 2 shared processors, 4 GB, and a balanced disk of 30 GB | About $31 in Iowa: [$24.46](https://cloud.google.com/products/compute/pricing/general-purpose), [$3.00 for the disk](https://cloud.google.com/compute/disks-image-pricing) and [$3.65 for the address](https://cloud.google.com/vpc/network-pricing) | Most other regions cost more | No |
| **Azure** | Virtual machine B2als v2: 2 processors, 4 GB, and a Standard SSD of 32 GB | About $38 in West Europe: $31.54, $2.40 for the disk and $3.65 for the address, by [Azure's list](https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices) | A machine that you shut down from the inside is still billed. Stop it in the portal | No |
| **GitHub Actions,** for the run alone | A private repository, and a workflow that you write: it installs uv and Claude Code, and starts [`deploy/run.py`](../deploy/run.py) with [three secrets](#signing-in-to-claude) | Nothing within [the $12 that GitHub Free includes](https://docs.github.com/en/billing/concepts/product-billing/github-actions). At $0.006 a minute that is 2,000 minutes, or an hour a day | [A scheduled start can come late](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows). The site needs an address that GitHub can reach | No |

**Why 4 GB?** [Claude Code asks for it](https://code.claude.com/docs/en/setup#system-requirements), so the run needs it. The site alone took between 130 and 190 MB on a Mac.

**Why not Cloud Run, Lambda or App Service?** The database is one SQLite file. It wants one machine and a disk of its own. Those services start several copies of a program, and their disks are emptied or lie on a network, where [SQLite's way of writing does not work](https://sqlite.org/wal.html).

**Why https?** A browser keeps you signed in only over https, or at `http://localhost` on the computer itself. A phone takes alerts only from a site with https.

## With containers

[compose.yaml](../deploy/compose.yaml) starts three containers: the site, the run, and Caddy, which gets the certificate for https. No image of them is published. The first start builds yours, which takes some minutes.

**1. A machine with Docker, and a name.** Put [Docker](https://docs.docker.com/engine/install/) with Compose on the machine. Other programs may run on it too, but ports 80 and 443 have to be free. Let those two in from everywhere, port 22 for yourself, and nothing else. Let a name of yours point to the machine's address. Put that name in the place of `homes.example.org` in every step. When Docker answers "permission denied", put `sudo` before each `docker`.

**2. The site.** These five lines are one command: where one fails, those after it are not done. The fourth shows your password. Keep it in your password manager. Once the first line has worked, it can’t be typed again: go to `open-house/deploy`, and start at the line that failed.

```bash
git clone https://github.com/bahadirgezer/open-house &&
cd open-house/deploy &&
echo "ADDRESS=homes.example.org" >> .env &&
docker compose run --rm site new https://homes.example.org &&
docker compose up -d
```

To print this command with your hostname filled in before running it, run `python3 deploy/steps.py --preview flat.example.org` from the repository root (without changing any files or calling Docker).

Open your address, sign in, and say what you look for, as for [your own search](hunt.md#your-own-search). For alerts on your phone, go on with steps 7 and 8 of [Hunt, in the cloud](hunt.md#in-the-cloud). For the site alone, with the run somewhere else, that is all, and a machine with 1 GB of memory should do.

Type everything that follows in this folder, `open-house/deploy`.

**3. What the run has to know.** This brings the token that the site made for it, and makes the file for your settings. Typed once more, it leaves both as they are.

```bash
mkdir -p -m 700 ../data
[ -s ../data/run.env ] || docker compose run --rm -T --entrypoint cat site /data/run.env > ../data/run.env
[ -e ../config/my.toml ] || cp ../config/my.example.toml ../config/my.toml
```

Add the line for Claude to `../data/run.env`, from [below](#signing-in-to-claude). In `../config/my.toml`, name the readers that you want and your contact, as [Hunt says](hunt.md#real-ads).

**4. The run, every day** at 8:07 in Belgium:

```bash
echo "COMPOSE_PROFILES=run" >> .env
docker compose up -d
```

To see one now: `docker compose run --rm run deploy/run.py`.

Only Caddy can be reached from outside. None of the three runs as root. The run reads what strangers wrote, so it can open neither the site's database nor its secrets.

## Signing in to Claude

A container has no browser to sign in with, so Claude Code goes by a line in `data/run.env`. Take one of the two:

| | The line | Who pays |
|---|---|---|
| **Your Claude plan** | `CLAUDE_CODE_OAUTH_TOKEN='...'` Type `claude setup-token` on a computer with a browser, and it shows one. [It holds for a year](https://code.claude.com/docs/en/authentication#generate-a-long-lived-token) | It counts for your plan |
| **An API key** | `ANTHROPIC_API_KEY='...'` You make one in the [Claude Console](https://platform.claude.com) | The key is billed |

With both lines there, [Claude Code takes the key](https://code.claude.com/docs/en/authentication#authentication-precedence). Use your own plan or key: Anthropic does not let one person's plan [serve others](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use).

With the two lines that the site wrote there, `HOUSE_SITE` and `HOUSE_TOKEN`, these are the three that a run needs. For a site on Cloudflare, `house setup` shows the address and the token once.

## Keeping it

| | In `open-house/deploy`, type |
|---|---|
| Is it well? | `docker compose exec site node site/host/serve.mjs check` |
| What the site said lately | `docker compose logs -n 50 site` |
| What the last run said | `docker compose logs -n 200 run` |
| A copy of the database | `docker compose exec site node site/host/serve.mjs copy` |
| A newer version | `git pull`, then `docker compose build --pull` and `docker compose up -d` |

**The copy lies on the same machine,** beside the database. When the machine or its disk is lost, the copy is lost too, and with it every home, answer and note. Most providers can keep a copy of the whole disk for you every day, for a little more a month. Have that done if you would miss them.

**A newer version** may bring new tables. The site then first makes such a copy, and adds them. Code that is older than its database does not start. On Cloudflare, `house setup` reads the stored ads again after an update, for parking and extra costs. Nothing does that here yet: an ad gets it when a run reads it again. The VAT of a new build is read by the judge, so a home gets it the next time it is judged.

## Restore a copy

For the Node host, including Docker. Use a trusted SQLite backup made with `copy`. It contains private data. Keep it outside Git and keep another copy off the machine. The database does not include your site secrets, Claude credentials or reader configuration.

**Check the backup first.** On a machine with Node 24, use a fresh directory. From the repository root, replace the path with your copy. These commands create a separate local site. They leave the original alone.

```text
export HOUSE_DATA="$(mktemp -d)"
node site/host/serve.mjs new http://localhost:8791
node site/host/serve.mjs restore /path/to/backup.sqlite
node site/host/serve.mjs
```

Sign in with the new password at `http://localhost:8791`. Check a saved search and a known home. Stop the test with Ctrl-C and unset `HOUSE_DATA`. Keep the test directory private. The host checks database integrity and refuses a newer schema or an existing database.

**Recover in Docker.** Use an empty volume on a fresh machine. In step 2 remove the final `&&` and the entire `docker compose up -d` line before running the first four lines. Keep the new password. Do not start the site yet. Mount the backup read-only from an absolute path that the container’s node user can read.

```text
docker compose run --rm --no-deps -v /path/to/backup.sqlite:/tmp/backup.sqlite:ro site restore /tmp/backup.sqlite
```

Only once the restore succeeds, start the site. Before turning on daily runs, repeat step 3 with a fresh `run.env` for the new site. Check access and notifications. Keep the old site and backup until you have verified the new one. The local restore is covered by the [host test](../site/host/serve.test.mjs).

## Taking it away

**This deletes everything:** the site with every home, answer and note, its copies, the run, and the images. Then delete the folder too, since the token and your line for Claude are in it.

```bash
docker compose --profile run down --volumes --rmi all
```

At a provider, delete the machine, and also its disk, its address and its snapshots: each is billed for as long as it exists.
