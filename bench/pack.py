"""Two ZIP files of the skill, for the AI apps that take one: docs/any-ai.md says which takes which.

    python3 bench/pack.py [DIR]

open-house-skill.zip  the skill alone, in one folder: for "upload a skill"
open-house-plugin.zip    the plugin as OpenAI's apps take it, in one folder: for "upload a plugin", and for their directory

Both are made from plugins/open-house/, and nothing in them is written by hand twice. In place of Claude's own file the plugin gets the one that OpenAI's apps read, .codex-plugin/plugin.json, with
the texts of LISTING, whose limits are those of https://developers.openai.com/plugins/deploy/submission.md on 29 December 2026."""

from __future__ import annotations

import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "plugins" / "open-house"
SKILL = PLUGIN / "skills" / "open-house"
LICENCE = next(f for f in (ROOT / "public" / "files" / "LICENSE", ROOT / "LICENSE") if f.exists())
LISTING = {
    "displayName": "Open House",
    "shortDescription": "Is this home worth a visit?",
    "longDescription": "I wrote Open House while looking for a home. Give it a listing and say what you want to buy or rent.\n\n"
    "If you give it several homes, it grades each one separately against the same wishes before it ranks them in a table. You can also give it two ads for the same home. It points out where they "
    "disagree and what to ask the agent.\n\n"
    "It doesn't search property sites and can't check whether the seller is telling the truth. It has notes on buying in Belgium. Elsewhere it relies on what the model knows, so check any rule that "
    "decides for you. It can't replace a survey or legal advice.\n\n"
    "In a working folder it offers to keep your wishes in wishes.md and its answers in homes/. What you share goes to your AI provider, on that provider's terms.",
    "category": "Productivity",
    "capabilities": [],
    "websiteURL": "https://open-house.bgezer.com",
    "supportURL": "https://github.com/bahadirgezer/open-house/issues",
    "defaultPrompt": ["Is this home worth a visit? Here's the ad and what we're looking for.", "These are two ads for the same flat. What doesn't agree?", "Which of these homes should we go and see first?"],
    "composerIcon": "./assets/icon.png",
    "logo": "./assets/icon.png",
}


def skill() -> dict[str, bytes]:
    """The skill without prompt.md, which holds the same words for a chat."""
    files = [SKILL / "SKILL.md", *sorted((SKILL / "notes").glob("*.md"))]
    return {f"{SKILL.name}/{f.relative_to(SKILL).as_posix()}": f.read_bytes() for f in files} | {f"{SKILL.name}/LICENSE.txt": LICENCE.read_bytes()}


def plugin() -> dict[str, bytes]:
    its, icon = json.loads((PLUGIN / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8")), (PLUGIN / ".claude-plugin" / "icon.png").read_bytes()
    files = {f.relative_to(PLUGIN).as_posix(): f.read_bytes() for f in sorted(PLUGIN.rglob("*")) if f.is_file() and f.name != ".DS_Store" and f.parent.name != ".claude-plugin"}
    ours = {k: its[k] for k in ("name", "version", "description", "author", "homepage", "repository", "license", "keywords")}
    ours |= {"skills": "./skills/", "interface": LISTING | {"developerName": its["author"]["name"]}}
    files |= {".codex-plugin/plugin.json": (json.dumps(ours, indent=2, ensure_ascii=False) + "\n").encode(), "assets/icon.png": icon, "LICENSE.txt": LICENCE.read_bytes()}
    return {f"{its['name']}/{name}": files[name] for name in sorted(files)}


def pack(to: Path, files: dict[str, bytes]) -> None:
    """The same files give the same ZIP: every date in it is 1 January 1980."""
    with zipfile.ZipFile(to, "w", zipfile.ZIP_DEFLATED) as z:
        for name, what in files.items():
            one = zipfile.ZipInfo(name)
            one.compress_type, one.external_attr = zipfile.ZIP_DEFLATED, 0o100644 << 16
            z.writestr(one, what)


def main() -> None:
    to = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    to.mkdir(parents=True, exist_ok=True)
    for name, files in (("open-house-skill.zip", skill()), ("open-house-plugin.zip", plugin())):
        pack(to / name, files)
        print(f"{to / name}: {len(files)} files, {(to / name).stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
