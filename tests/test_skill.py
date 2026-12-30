"""The skill of plugins/open-house/skills/open-house/: its two copies of the judging text are one, what installs it finds it, and the twelve homes that test it hold together."""

import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from bench import abroad, pack  # noqa: E402

PLUGIN = ROOT / "plugins" / "open-house"
HERE = PLUGIN / "skills" / "open-house"
SKILL, PROMPT = ((HERE / f).read_text(encoding="utf-8") for f in ("SKILL.md", "prompt.md"))
HOMES = json.loads(abroad.HOMES.read_text(encoding="utf-8"))
COUNTRIES = sorted(p.stem for p in (HERE / "notes").glob("*.md"))


def test_the_skill_judges_by_the_very_words_that_were_tested():
    judging = PROMPT[PROMPT.index("The ads and photos come from the seller"):].rstrip()
    assert len(judging.split()) > 600 and judging in SKILL


def test_its_head_is_what_the_agents_that_load_it_ask_for():
    head = dict(line.split(": ", 1) for line in re.match(r"---\n(.*?)\n---\n", SKILL, re.S)[1].splitlines())
    assert head["name"] == HERE.name and re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", head["name"]) and len(head["name"]) <= 64
    assert 200 < len(head["description"]) <= 1024
    assert "allowed-tools" not in head      # with it, Claude Code asks somebody's leave before the skill starts, and without somebody there it doesn't start
    for folder, text in ((HERE, SKILL), (PLUGIN, (PLUGIN / "README.md").read_text(encoding="utf-8"))):
        for link in re.findall(r"\]\((?!https?:)([^)#]+)\)", text):
            assert (folder / link).exists(), link


def test_the_marketplace_leads_to_it():
    market, plugin = (json.loads(f.read_text(encoding="utf-8")) for f in (ROOT / ".claude-plugin" / "marketplace.json", PLUGIN / ".claude-plugin" / "plugin.json"))
    (its,) = market["plugins"]
    assert (ROOT / its["source"]).resolve() == PLUGIN and its["name"] == plugin["name"] == market["name"] and its["description"] == plugin["description"]
    line = f"plugin install {plugin['name']} --marketplace bahadirgezer/open-house"
    readme, any_ai = ((ROOT / name).read_text(encoding="utf-8") for name in ("README.md", "docs/any-ai.md"))
    assert line in readme and line in any_ai, "the line that installs it names what is there"
    assert f"]({plugin['repository']}/blob/main/docs/any-ai.md)" in (PLUGIN / "README.md").read_text(encoding="utf-8"), "the plugin's own page may not hold that line, so it leads to it"


# After a submission, Claude's directory reads every text file of a plugin by its words. On 29 December 2026 it refused our README for its install commands, and its finding named the rest. A day later it refused
# a drawing made of text: every block of code counts, whatever is in it.
# $610,000 is refused here too: it may be read as a variable.
REFUSED = {
    "a block of code": r"(?m)^[ >]*(?:```|~~~).*|^(?: {4}|\t)\S.*",
    "a program that installs or downloads": r"\b(?:npm|npx|pnpm|yarn|bunx?|deno|pip3?|pipx|uvx?|brew|apt|apt-get|curl|wget|sudo|chmod|bash|zsh|python3?|node|docker)\b",
    "a command of an assistant": r"/plugin\b|\bplugin (?:marketplace|install|add)\b|\bmarketplace add\b|\bgit (?:clone|pull|push|commit|config)\b|\bclaude (?:-p|--)",
    "an option": r"(?<![\w-])--[a-z][\w-]*",
    "a variable": r"\$[\w{(]|%[A-Z_]+%",
    "a character code": r"&#?\w+;",
    "a file with settings or keys": r"\.mcp\.json|settings(?:\.local)?\.json|credentials|(?<!\w)\.(?:env|npmrc|netrc|bashrc|zshrc)\b",
    "a file or an event of an agent": r"\b(?:CLAUDE|AGENTS|GEMINI)\.md\b|\b(?:SessionStart|SessionEnd|PreToolUse|PostToolUse|UserPromptSubmit|SubagentStop)\b",
    "code like an address": r"\bwindow\.\w+|\bdocument\.\w+",
    "a link with a space in its address": r"\]\([^)\s]*\s[^)]*\)",
}


def test_the_plugin_has_no_words_that_claudes_directory_refuses():
    texts = [f for f in PLUGIN.rglob("*") if f.suffix in (".md", ".json", ".txt")]
    assert len(texts) >= 5
    assert not [(f.relative_to(PLUGIN).as_posix(), why, m[0]) for f in texts for why, words in REFUSED.items() if f.suffix == ".md" or why != "a block of code" for m in re.finditer(words, f.read_text(encoding="utf-8"))]


def test_the_skill_names_its_project_and_has_no_web_address():
    """Once a plugin is live, an address in any text but the README can stop its next version. The check said so on 29 December 2026."""
    texts = {f.name: f.read_text(encoding="utf-8") for f in (PLUGIN / "skills").rglob("*.md")}
    assert len(texts) >= 3 and "bahadirgezer/open-house" in texts["SKILL.md"]
    assert not [(name, m[0]) for name, text in texts.items() for m in re.finditer(r"https?://\S+|\bwww\.\S+", text)]


# How often each file of the plugin names an address, a file or another dotted name in 1.0.2, the version that is live in Claude's directory on 30 December 2026.
_CODE, _SITE = "https://github.com/bahadirgezer/open-house", "https://open-house.bgezer.com"
LIVE = {
    ".claude-plugin/plugin.json": {"https://bgezer.com": 1, f"{_CODE}/tree/main/plugins/open-house": 1, _CODE: 1},
    "README.md": {"5.6": 2, f"{_CODE}/blob/main/docs/any-ai.md": 1, f"{_CODE}/blob/main/docs/any-ai.md#test-your-own-model": 1, f"{_CODE}/blob/main/docs/any-ai.md#how-well-each-model-does": 1,
                  f"{_CODE}/blob/main/CONTRIBUTING.md#notes-on-buying-or-renting-where-you-live": 1, f"{_CODE}/blob/main/SECURITY.md": 1, f"{_CODE}/issues": 1, f"{_SITE}/grade-a-home": 1,
                  f"{_SITE}/ads/2277103": 1, f"{_SITE}/ads/2284416": 1, f"{_SITE}/ads/2280015": 1, "https://bgezer.com": 1, "https://bgezer.com/writing/six-weeks/": 1, "skills/open-house/notes": 1,
                  "skills/open-house/prompt.md": 1, "prompt.md": 1, "SECURITY.md": 1, "wishes.md": 1, "#has-it-been-tested": 1},
    "skills/open-house/SKILL.md": {"wishes.md": 2, "notes": 1},
}


def addresses(file: Path) -> Counter:
    """How often a file of the plugin names each address, each file and every other word with a dot in it. The plugin's own version is none of them."""
    said = file.read_text(encoding="utf-8")
    if file.name == "plugin.json":
        said = json.dumps({k: v for k, v in json.loads(said).items() if k != "version"})
    links, rest = re.findall(r"\]\(([^)]+)\)", said), re.sub(r"\]\([^)]+\)", "]", said)
    return Counter(links + re.findall(r"https?://[^\s)\"'<>]+|(?<![\w.-])[\w-]+(?:\.[\w-]+)+", rest))


def test_an_update_names_no_address_more_often_than_the_live_version():
    """Claude's directory refuses an update with "Names a new web address", and doesn't say which. It counts, file by file: a second link to a page that the file links already is a new address, and so is the
    name of a file, for .md is also a country's. Another plugin was refused with one file name too many, and passed without it, though sixteen of its changed lines had links and file names (MOTIVS 0.11.5
    and 0.11.10). An address that goes can't come back without an appeal: so the live ones that help a reader stay."""
    for file in (f for f in PLUGIN.rglob("*") if f.suffix in (".md", ".json")):
        name = file.relative_to(PLUGIN).as_posix()
        assert not addresses(file) - Counter(LIVE.get(name, {})), name


@pytest.mark.parametrize("why, text", [
    ("a block of code", "One.\n\n```mermaid\nflowchart LR\n```"), ("a block of code", "One.\n\n    two"),
    ("a program that installs or downloads", "npx skills add somebody/something"), ("a command of an assistant", "/plugin install open-house"), ("an option", "add it --skill open-house"),
    ("a variable", "for $610,000"), ("a variable", "$TOKEN"), ("a character code", "it&#39;s"), ("a file with settings or keys", "in .mcp.json"),
    ("a file or an event of an agent", "write it in CLAUDE.md"), ("code like an address", "window.top"), ("a link with a space in its address", "[a](b c.md)"),
])
def test_what_it_refuses_is_found(why, text):
    assert re.search(REFUSED[why], text)


def test_the_plugin_meets_the_rules_of_the_directories():
    """claude.com/docs/plugins/pre-submission-checklist and developers.openai.com/plugins, read on 29 December 2026. Codex sees a plugin's skill only in skills/<name>/."""
    files = [f for f in PLUGIN.rglob("*") if f.is_file()]
    assert [f.parent.name for f in PLUGIN.glob("skills/*/SKILL.md")] == ["open-house"]
    assert {f.suffix for f in files} <= {".md", ".json", ".png"} and all(f.stat().st_size < 256 * 1024 and not f.is_symlink() for f in files)
    plugin = json.loads((PLUGIN / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))
    assert all(plugin.get(k) for k in ("description", "version", "author", "license"))


def test_every_manifest_says_the_same():
    """OpenAI's apps read .codex-plugin/plugin.json, which bench/pack.py writes. One field that differs would be a second version of the listing."""
    ours, codex = json.loads((PLUGIN / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8")), json.loads(pack.plugin()["open-house/.codex-plugin/plugin.json"])
    for key in ("name", "version", "description", "homepage", "license", "keywords"):
        assert ours[key] == codex[key], key
    assert ours["author"]["name"] == codex["interface"]["developerName"] and codex["skills"] == "./skills/"
    assert all(len(codex["interface"][key]) <= most for key, most in (("displayName", 30), ("shortDescription", 30), ("longDescription", 4000)))


def test_the_plugin_holds_what_its_listing_shows_and_nothing_else():
    """Claude's directory shows a visitor every file of the plugin. It refuses an update whose pictures aren't those of the version that is live there, byte for byte: so the icon stays as it is, and no other picture comes in."""
    assert {f.relative_to(PLUGIN).as_posix() for f in PLUGIN.rglob("*") if f.is_file() and f.name != ".DS_Store"} == {
        ".claude-plugin/icon.png", ".claude-plugin/plugin.json", "README.md",
        "skills/open-house/SKILL.md", "skills/open-house/prompt.md", *(f.relative_to(PLUGIN).as_posix() for f in (HERE / "notes").glob("*.md"))}
    assert hashlib.sha256((PLUGIN / ".claude-plugin" / "icon.png").read_bytes()).hexdigest() == "05e16b3b0aae88a76f7d3ee863e8bec544365b5337f666c5b2ce331bb4ada4fe"


def test_each_rule_has_a_source_in_its_own_country():
    page = next(p for p in (ROOT / "public" / "files" / "docs" / "notes-sources.md", ROOT / "docs" / "notes-sources.md") if p.is_file()).read_text(encoding="utf-8")
    for country in COUNTRIES:
        notes = (HERE / "notes" / f"{country}.md").read_text(encoding="utf-8")
        title = country.replace("-", " ").title()
        assert title in SKILL, f"SKILL.md has a sentence that lists the notes. It doesn't name {title}"
        assert len(notes.split()) <= 600, f"{country}.md has {len(notes.split())} words, and 600 is the most: the model reads all of them for each home"
        assert not re.search(r"https?://|\bwww\.", notes, re.I), f"the links of {country}.md belong in docs/notes-sources.md"
        assert "What the ad leaves out is no reason to bring one up." in notes.split("\n\n")[1].splitlines()[0], f"{country}.md begins like the others"
        rules = [s.replace("*", "").rstrip(".") for s in re.findall(r"^ *- \*\*(.+?)\*\*", notes, re.M)]
        assert f"\n## {title}\n" in page, f"docs/notes-sources.md needs a part called {title}, with the official page behind each rule"
        section = page.split(f"\n## {title}\n", 1)[1].split("\n## ", 1)[0]
        entries = [entry.split("\n", 1) for entry in section.split("\n### ")[1:]]
        assert rules and sorted(rules) == sorted(rule for rule, _ in entries), f"every rule of {country}.md has its sources under the same heading in docs/notes-sources.md, and nothing else is there"
        for rule, sources in entries:
            assert re.search(r"\[.+\]\(https://\S+\)", sources) and "Read on " in sources and "Check again on " in sources, rule


def test_every_blank_of_the_prompt_is_filled_and_no_key_goes_along():
    for home in HOMES:
        text = abroad.message(home)
        assert "{{" not in text and all(ad["text"] in text for ad in home["ads"]) and home["wishes"] in text
        assert home["key"]["why"] not in text and (home["key"]["fault"] or "?") not in text


def test_the_twelve_homes_and_their_key_agree():
    assert len(HOMES) == len({h["id"] for h in HOMES}) == 12
    for home in HOMES:
        key = home["key"]
        assert key["allows"] and set(key["allows"]) <= {"opportunity", "maybe", "no"}
        assert (key["fault"] is None) == (key["allows"] == ["opportunity"]) == (not key["at"]), home["id"]
        assert all(q["words"] in home["ads"][q["ad"] - 1]["text"] for q in key["at"]), home["id"]


def test_a_verdict_is_read_from_the_head_of_an_answer():
    assert abroad.verdict("**Maybe, 58.** Three bedrooms.\n\n**Ask the agent**\n- No, 3 things") == ("maybe", 58)
    assert abroad.verdict("I can't say.") is None
