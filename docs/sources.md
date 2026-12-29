# The property sites

Open House has readers for four property sites. All four are off by default. Look and Run use none of them.

## Before you switch one on

Read the terms of each site. You decide whether they let you use the reader. Leave it off if they forbid automated reading. You can use [Run](../README.md#run) with an ad and photos you have permission to share with the model.

| Reader | Terms read on 28 December 2026 |
|---|---|
| `immoweb` | [Immoweb](https://www.immoweb.be/en/page/terms-of-use) forbids automated or systematic reading and copying. |
| `immovlan` | [Immovlan](https://immovlan.be/fr/conditions-generales) limits use to personal consultation and forbids copying. |
| `immoscoop` | [Immoscoop](https://www.immoscoop.be/juridische-info/algemene-voorwaarden) restricts copying. |
| `notaris` | [Notaris](https://immo.notaris.be/fr/conditions-utilisation/) allows personal use and forbids commercial copying. |

## How to switch one on

In `config/my.toml`, name the reader and give your e-mail address or a page where you can be reached. [Hunt](hunt.md#real-ads) says how to make the file.

```toml
on = ["notaris"]
contact = "you@example.com"
```

Without a contact nothing is read. To switch a reader off, take its name out. If you collect by hand, the `sources` in your search file can only name readers you have switched on.

## How a reader behaves

- Several sites can be read at the same time. Each reader asks for one page at a time and waits 3 to 6 seconds between pages.
- Each request carries the program's name and your contact. If a site asks you to stop, stop.
- **It stops at the first refusal.** When a site refuses a page, asks for a proof that a person is there, or says that it is too much, that site is not asked for another page in that run. The program does not try to pass such a check, and does not try another way.
- By default, `start --collect` opens up to 250 ads per site per run. The limit covers new ads, changes and repeat readings. Set `--max-details` to change the limit (`MAX_DETAILS` in `house/run.py`). If you run `collect` by hand, there is no such limit unless you set it. Notaris gives the ads in the search results, so it needs no page per ad.
- If a search runs to the end and an ad disappears, the reader can check its page. These checks and checks for missing postcodes share a limit of 300 pages per site, on top of the 250. It can also open up to three ads still in the results to check that it can read them. Notaris makes neither check.
- Photos are fetched apart from the pages. The program checks whether the reader is on for the site's own addresses and for picture servers it knows. It can still fetch a photo from another server when the reader is off. While it fetches one home's photos, requests to the same server start at least a second apart. It can fetch for two homes at the same time. For a judge who looks at photos, the program asks for the first 12 per home at most. The room reader can see up to 60. A photo already in its place on disk is used again.
- **The switch does not cover your browser.** Your pages show an ad's photos straight from the property site's servers: up to 30 on a home's page, also when that reader is off. Your browser does not tell the server which page it was on.

The address registers limit how often you may ask them, so do not run the program more often than the [routine](../ROUTINE.md) does.

## What you keep and share

Your database keeps the ad's words, facts and photo addresses. If a reader cannot make sense of a page, the run can keep the first such page per site in full to help you find the fault. With `collect --raw-dir`, you also save each page that answered successfully.

Open House sends the ads, photos and your wishes to Claude to judge the homes.

## In the code

Each reader is one file in `house/sources/`. Immovlan and Immoscoop make their search addresses from [OpenStreetMap names](../site/postcodes/SOURCE.md). Each reader lists its exceptions. Immoscoop searches by village. When the postcode map names only some of the villages, the reader also uses `house/sources/villages.json`. The names are © OpenStreetMap contributors, under ODbL 1.0. Immoscoop’s own search pages tell us which villages have a search.

A fifth reader takes ads from one site's e-mail alerts. It uses the owner's mailbox, so this repository leaves it out.
