"""The skill of plugins/open-house/skills/house-hunting/: its two copies of the judging text are one, what installs it finds it, and the twelve homes that test it hold together."""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from bench import abroad, pack  # noqa: E402

PLUGIN = ROOT / "plugins" / "open-house"
HERE = PLUGIN / "skills" / "house-hunting"
SKILL, PROMPT = ((HERE / f).read_text(encoding="utf-8") for f in ("SKILL.md", "prompt.md"))
HOMES = json.loads(abroad.HOMES.read_text(encoding="utf-8"))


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
    readme = ROOT / "README.md"
    assert all(line in f.read_text(encoding="utf-8") for f in (PLUGIN / "README.md", readme)), "the line that installs it names what is there"


def test_the_plugin_meets_the_rules_of_the_directories():
    """claude.com/docs/plugins/pre-submission-checklist and developers.openai.com/plugins, read on 29 December 2026. Codex sees a plugin's skill only in skills/<name>/."""
    files = [f for f in PLUGIN.rglob("*") if f.is_file()]
    assert [f.parent.name for f in PLUGIN.glob("skills/*/SKILL.md")] == ["house-hunting"]
    assert {f.suffix for f in files} <= {".md", ".json", ".png"} and all(f.stat().st_size < 256 * 1024 and not f.is_symlink() for f in files)
    plugin = json.loads((PLUGIN / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))
    assert all(plugin.get(k) for k in ("description", "version", "author", "license"))
    assert len(re.sub(r"```.*?```", "", (PLUGIN / "README.md").read_text(encoding="utf-8"), flags=re.S).split()) > 40


def test_every_manifest_says_the_same():
    """Kimi reads .kimi-plugin/plugin.json and OpenAI's apps read .codex-plugin/plugin.json, which bench/pack.py writes. One field that differs would be a second version of the listing."""
    ours, kimi = (json.loads((PLUGIN / d / "plugin.json").read_text(encoding="utf-8")) for d in (".claude-plugin", ".kimi-plugin"))
    codex = json.loads(pack.plugin()["open-house/.codex-plugin/plugin.json"])
    for key in ("name", "version", "description", "homepage", "license", "keywords"):
        assert ours[key] == kimi[key] == codex[key], key
    assert ours["author"]["name"] == kimi["author"] == kimi["interface"]["developerName"] == codex["interface"]["developerName"]
    assert kimi["skills"] == codex["skills"] == "./skills/"
    assert all(codex["interface"][key] == said for key, said in kimi["interface"].items())
    assert all(len(codex["interface"][key]) <= most for key, most in (("displayName", 30), ("shortDescription", 30), ("longDescription", 4000)))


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
