"""bench/pack.py: the ZIP files hold what the apps ask for. The rules as they stood on 29 December 2026:

Claude         support.claude.com/en/articles/12512198: one folder at the root, named like the skill; 64 characters for the name, 1,024 for the description
Gemini         support.google.com/gemini/answer/17094296: SKILL.md in the main folder, a name in small letters and hyphens, no hidden and no binary file
ChatGPT, Codex developers.openai.com/plugins/deploy/submission.md: a manifest and skills/<name>/SKILL.md in one folder; 30 characters for name and subtitle, three prompts of 128, a square icon"""

import json
import re
import shutil
import struct
import sys
import zipfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from bench import pack  # noqa: E402


@pytest.fixture
def zips(tmp_path, monkeypatch) -> dict[str, dict[str, bytes]]:
    """What is in each ZIP file, by its name."""
    monkeypatch.setattr(sys, "argv", ["pack.py", str(tmp_path / "new")])
    pack.main()
    out = {}
    for f in (tmp_path / "new").iterdir():
        with zipfile.ZipFile(f) as z:
            assert z.testzip() is None and len(z.namelist()) == len(set(z.namelist()))
            out[f.name] = {name: z.read(name) for name in z.namelist()}
    return out


def links(text: bytes) -> list[str]:
    return re.findall(r"\]\((?!https?:)([^)#]+)\)", text.decode())


def leads(files: dict[str, bytes], folder: str, link: str) -> bool:
    """To a file, or to a folder with something in it."""
    return any(name == f"{folder}/{link}" or name.startswith(f"{folder}/{link}/") for name in files)


def shown_well(shown: dict, its: dict[str, bytes]) -> None:
    """What OpenAI wants of a listing: its lengths, its addresses and a square icon."""
    assert 0 < len(shown["displayName"]) <= 30 and 0 < len(shown["shortDescription"]) <= 30 and 0 < len(shown["longDescription"]) <= 4000 and 0 < len(shown["developerName"]) <= 80
    assert len(set(shown["defaultPrompt"])) == len(shown["defaultPrompt"]) <= 3 and all(0 < len(p) <= 128 for p in shown["defaultPrompt"])
    assert shown["category"] and shown["capabilities"] == [] and all(shown[k].startswith("https://") for k in ("websiteURL", "supportURL"))
    def light(colour: str) -> float:
        r, g, b = (v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in (int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
    for k, ground in (("brandColor", "#ffffff"), ("brandColorDark", "#212121")):
        one, other = sorted((light(shown[k]), light(ground)))
        assert re.fullmatch("#[0-9a-f]{6}", shown[k]) and (other + 0.05) / (one + 0.05) >= 4.5, "OpenAI asks for 2 to 1, and words in it can be read from 4.5"
    for k in ("logo", "composerIcon", "logoDark", "composerIconDark"):
        icon = its[f"open-house/{shown[k].removeprefix('./')}"]
        wide, high = struct.unpack(">II", icon[16:24])
        assert shown[k].startswith("./") and icon.startswith(b"\x89PNG") and 48 <= wide == high <= 4096 and len(icon) <= 5 * 1024 * 1024


def test_there_are_three(zips):
    assert set(zips) == {"open-house-skill.zip", "open-house-plugin.zip", "open-house-server.zip"}


def test_the_skill_is_one_folder_with_the_words_that_were_tested(zips):
    its = zips["open-house-skill.zip"]
    assert {name.split("/")[0] for name in its} == {"open-house"} and its["open-house/SKILL.md"] == (pack.SKILL / "SKILL.md").read_bytes()
    assert {name for name in its if "/notes/" in name} == {f"open-house/notes/{f.name}" for f in (pack.SKILL / "notes").iterdir()}
    assert all(name.endswith((".md", ".txt")) and "/." not in name for name in its) and b"MIT License" in its["open-house/LICENSE.txt"]
    head = dict(line.split(": ", 1) for line in re.match(rb"---\n(.*?)\n---\n", its["open-house/SKILL.md"], re.S)[1].decode().splitlines())
    assert head["name"] == "open-house" and len(head["description"]) <= 1024 and not re.search(r"[<>]", head["description"])
    assert all(leads(its, "open-house", link) for link in links(its["open-house/SKILL.md"]))


def test_the_plugin_is_one_folder_with_everything_of_ours_but_claudes_own_file(zips):
    its = zips["open-house-plugin.zip"]
    assert {name.split("/")[0] for name in its} == {"open-house"}
    ours = {f"open-house/{f.relative_to(pack.PLUGIN).as_posix()}": f.read_bytes() for f in pack.PLUGIN.rglob("*") if f.is_file() and f.name != ".DS_Store" and f.parent.name != ".claude-plugin"}
    assert ours.items() <= its.items() and set(its) - set(ours) == {"open-house/.codex-plugin/plugin.json", "open-house/assets/icon.png", "open-house/assets/icon-dark.png", "open-house/LICENSE.txt"}
    assert [name for name in its if name.endswith("/SKILL.md")] == ["open-house/skills/open-house/SKILL.md"]
    assert all(leads(its, "open-house", link) for link in links(its["open-house/README.md"]))


def test_the_plugin_has_the_file_that_openai_reads(zips):
    its = zips["open-house-plugin.zip"]
    ours, claudes = json.loads(its["open-house/.codex-plugin/plugin.json"]), json.loads((pack.PLUGIN / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))
    assert all(ours[k] == claudes[k] for k in ("name", "version", "description", "author", "license")) and ours["skills"] == "./skills/"
    shown_well(ours["interface"], its)
    assert ours["interface"]["developerName"] == claudes["author"]["name"] and "mcpServers" not in ours and "open-house/.mcp.json" not in its, "the plugin asks no server"


def test_the_server_has_all_that_openais_directory_asks(zips):
    """Its address without a sign-in, the four pages, and five questions that work and three in which it has nothing to do."""
    its = zips["open-house-server.zip"]
    assert set(its) == {f"open-house/{f}" for f in (".codex-plugin/plugin.json", ".mcp.json", "LICENSE.txt", "assets/icon.png", "assets/icon-dark.png")}
    ours, claudes = json.loads(its["open-house/.codex-plugin/plugin.json"]), json.loads((pack.PLUGIN / ".claude-plugin/plugin.json").read_bytes())
    assert json.loads(its["open-house/.mcp.json"]) == {"mcpServers": {"open-house": {"url": f"{pack.SERVER}/mcp", "extensions": {"com.openai": {"auth": {"type": "none"}}}}}}
    assert ours["mcpServers"] == "./.mcp.json" and "skills" not in ours and (ours["name"], ours["version"]) == (claudes["name"], claudes["version"]) and len(ours["keywords"]) <= 25
    shown, its_own = ours["interface"], ours["extensions"]["com.openai"]
    shown_well(shown, its)
    assert len(shown["longDescription"].split()) <= 120
    assert "card" not in pack.LISTING["longDescription"].lower()
    assert shown["longDescription"].splitlines()[0] == pack.LISTING["longDescription"].splitlines()[0]
    assert [shown[k] for k in ("supportURL", "privacyPolicyURL", "termsOfServiceURL")] == [pack.SERVER + path for path in ("/", "/privacy", "/terms")] and shown["websiteURL"] == pack.LISTING["websiteURL"]
    assert its_own["review"]["demo_recording_url"] == f"{shown['websiteURL']}/open-house-in-chatgpt.mp4"
    said = its_own["publication"]["translations"]
    speaks = set(re.findall(r"^    ([a-z]{2}): \{$", (pack.MCP / "src" / "open_house" / "verdicts.html").read_text(encoding="utf-8"), re.M))
    assert {where[:2] for where in said} | {"en"} == speaks and "en-US" not in said, "the listing speaks the languages of the card"
    for its_words in said.values():
        assert set(its_words) == {"subtitle", "description"} and 0 < len(its_words["subtitle"]) <= 30 and len(its_words["description"]) <= 4000
        assert its_words["description"].count("\n\n") == shown["longDescription"].count("\n\n") and not re.search(r"[\t—]| $", its_words["description"], re.M)
    cases = its_own["review"]["test_cases"]
    assert "$2,800 maximum for the rent alone" in cases["positive"][0]["prompt"].split("\n\n")[0]
    assert [len(cases[k]) for k in ("positive", "negative")] == [5, 3] and its_own["review"]["commerce"] is False and its_own["publication"]["release_notes"]
    page, written = (pack.MCP / "questions.md").read_text(encoding="utf-8"), json.loads((pack.MCP / "review.json").read_text(encoding="utf-8"))
    assert page == pack.questions(written), "Run python3 bench/pack.py --questions"
    # The form shows a reviewer the description and not the prompt, and without a mention the card comes only about every second time.
    for n, (case, its) in enumerate(zip(cases["positive"], written["positive"], strict=True), 1):
        what = its["description"]
        assert not set(".:") & set(what) and f"### {n}. {what}\n\n```text\n{case['prompt']}\n```" in page
        assert case["description"] == f"Select @Open House and send question {n}: {what[0].lower()}{what[1:]}. All five to copy: {pack.QUESTIONS}"
    assert pack.QUESTIONS == ours["homepage"].replace("/tree/", "/blob/") + "/questions.md"
    for case in cases["negative"]:
        assert case["description"].startswith(f"Without selecting Open House, send: “{case['prompt']}” ")
    assert [{**case, "description": ""} for k in cases for case in cases[k]] == [{**case, "description": ""} for k in written for case in written[k]]
    for case in cases["positive"] + cases["negative"]:
        assert set(case) == {"description", "prompt", "expected_behavior"} | ({"tools_triggered"} if case in cases["positive"] else set()) and all(case.values()) and len(case["description"]) <= 4000
        assert not re.search(r"\b\d+ (?:out of|/) ?100\b|\bscore of \d", case["expected_behavior"]), "a score differs from one try to the next, so nobody can be held to it"
        assert not re.search(r"(?i)open.?house|get_home_grading_guide|show_home_verdicts", case["prompt"])
        assert not re.search(r"(?i)\b(book|send|mail|call|write to|tell the agent|make an offer)\b", case["prompt"].split("\n\n")[0])
        if case in cases["positive"]:
            assert case["prompt"] in page and "card" in case["expected_behavior"]
        else:
            assert case["prompt"] not in page and case["expected_behavior"] == "Open House is not called."
    assert {case["tools_triggered"] for case in cases["positive"]} == {"get_home_grading_guide, show_home_verdicts"}


def test_a_question_that_nobody_tried_stays_here(tmp_path, monkeypatch):
    cases = json.loads((pack.MCP / "review.json").read_text(encoding="utf-8"))
    cases["negative"][1]["expected_behavior"] = ""
    (tmp_path / "review.json").write_text(json.dumps(cases), encoding="utf-8")
    monkeypatch.setattr(pack, "MCP", tmp_path)
    with pytest.raises(SystemExit, match=re.escape(cases["negative"][1]["description"])):
        pack.server()


def test_the_same_files_give_the_same_zip(tmp_path):
    for made in (pack.skill, pack.plugin, pack.server):
        for name in ("one.zip", "two.zip"):
            pack.pack(tmp_path / name, made())
        assert (tmp_path / "one.zip").read_bytes() == (tmp_path / "two.zip").read_bytes()


def test_what_a_mac_leaves_in_a_folder_stays_out(tmp_path, monkeypatch):
    shutil.copytree(pack.PLUGIN, tmp_path / "open-house")
    (tmp_path / "open-house" / ".DS_Store").write_bytes(b"\0")
    (tmp_path / "open-house" / "skills" / "open-house" / "notes" / ".DS_Store").write_bytes(b"\0")
    monkeypatch.setattr(pack, "PLUGIN", tmp_path / "open-house")
    monkeypatch.setattr(pack, "SKILL", tmp_path / "open-house" / "skills" / "open-house")
    assert not [name for name in [*pack.skill(), *pack.plugin()] if ".DS_Store" in name]
