"""bench/pack.py: both ZIP files hold what the apps ask for. The rules as they stood on 29 December 2026:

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


def test_there_are_two(zips):
    assert set(zips) == {"open-house-skill.zip", "open-house-plugin.zip"}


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
    assert ours.items() <= its.items() and set(its) - set(ours) == {"open-house/.codex-plugin/plugin.json", "open-house/assets/icon.png", "open-house/LICENSE.txt"}
    assert [name for name in its if name.endswith("/SKILL.md")] == ["open-house/skills/open-house/SKILL.md"]
    assert all(leads(its, "open-house", link) for link in links(its["open-house/README.md"]))


def test_the_plugin_has_the_file_that_openai_reads(zips):
    its = zips["open-house-plugin.zip"]
    ours, claudes = json.loads(its["open-house/.codex-plugin/plugin.json"]), json.loads((pack.PLUGIN / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))
    assert all(ours[k] == claudes[k] for k in ("name", "version", "description", "author", "license")) and ours["skills"] == "./skills/"
    shown = ours["interface"]
    assert 0 < len(shown["displayName"]) <= 30 and 0 < len(shown["shortDescription"]) <= 30 and 0 < len(shown["longDescription"]) <= 4000 and shown["developerName"] == claudes["author"]["name"]
    assert len(set(shown["defaultPrompt"])) == len(shown["defaultPrompt"]) <= 3 and all(0 < len(p) <= 128 for p in shown["defaultPrompt"])
    assert shown["category"] and shown["capabilities"] == [] and all(shown[k].startswith("https://") for k in ("websiteURL", "supportURL"))
    for k in ("logo", "composerIcon"):
        icon = its[f"open-house/{shown[k].removeprefix('./')}"]
        wide, high = struct.unpack(">II", icon[16:24])
        assert shown[k].startswith("./") and icon.startswith(b"\x89PNG") and 48 <= wide == high <= 4096 and len(icon) <= 5 * 1024 * 1024


def test_the_same_files_give_the_same_zip(tmp_path):
    for name in ("one.zip", "two.zip"):
        pack.pack(tmp_path / name, pack.plugin())
    assert (tmp_path / "one.zip").read_bytes() == (tmp_path / "two.zip").read_bytes()


def test_what_a_mac_leaves_in_a_folder_stays_out(tmp_path, monkeypatch):
    shutil.copytree(pack.PLUGIN, tmp_path / "open-house")
    (tmp_path / "open-house" / ".DS_Store").write_bytes(b"\0")
    (tmp_path / "open-house" / "skills" / "open-house" / "notes" / ".DS_Store").write_bytes(b"\0")
    monkeypatch.setattr(pack, "PLUGIN", tmp_path / "open-house")
    monkeypatch.setattr(pack, "SKILL", tmp_path / "open-house" / "skills" / "open-house")
    assert not [name for name in [*pack.skill(), *pack.plugin()] if ".DS_Store" in name]
