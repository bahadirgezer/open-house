"""Three ZIP files, for the AI apps and directories that take one: docs/any-ai.md says which app takes which.

    python3 bench/pack.py [DIR]
    python3 bench/pack.py --questions    # rebuild mcp/questions.md from mcp/review.json

open-house-skill.zip    the skill alone, in one folder: for "upload a skill"
open-house-plugin.zip   the plugin as OpenAI's apps take it, in one folder: for "upload a plugin"
open-house-server.zip   the address of the server in mcp/, with the texts and the test questions that OpenAI's directory asks for. That directory takes no plugin that is only a skill

All are made from plugins/open-house/ and mcp/, and nothing in them is written by hand twice. In place of Claude's own file the last two get the one that OpenAI's apps read,
.codex-plugin/plugin.json, with the texts of LISTING or SERVED, whose limits are those of https://developers.openai.com/plugins/deploy/submission.md on 29 December 2026."""

from __future__ import annotations

import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "plugins" / "open-house"
SKILL = PLUGIN / "skills" / "open-house"
LICENCE = next(f for f in (ROOT / "public" / "files" / "LICENSE", ROOT / "LICENSE") if f.exists())
OPENING = "For people who want to buy or rent a home. Paste a listing, your budget and your wishes to get a score out of 100, the costs you could miss and what to ask the agent."
LISTING = {
    "displayName": "Open House",
    # On 30 December 2026 the search of ChatGPT's directory went by the name, this line and, it seems, the keywords. It passed over the long description.
    "shortDescription": "Check homes for sale or rent",
    "longDescription": OPENING + "\n\n"
    "Give your assistant the ad, any photos and your wishes. It checks each home against your limits and puts your shortlist in order. "
    "An older ad for the same home can show what changed.\n\n"
    "It can’t search property sites, verify a listing or replace a visit, a survey or a lawyer.\n\n"
    "Your AI provider handles what you share. In a working folder your assistant can offer to save your wishes and answers.",
    "category": "Productivity",
    "capabilities": [],
    "websiteURL": "https://open-house.bgezer.com",
    "supportURL": "https://github.com/bahadirgezer/open-house/issues",
    "defaultPrompt": ["Does this home fit my budget once I add what I have to buy with it?", "These are two ads for the same home. What changed?", "Which of these three should I see first?"],
    # The blue of our pages by day and by night (bench/open-page.mjs), and the icon the other way round for a dark screen.
    "brandColor": "#1f5fbf",
    "brandColorDark": "#7eaaf2",
    "composerIcon": "./assets/icon.png",
    "composerIconDark": "./assets/icon-dark.png",
    "logo": "./assets/icon.png",
    "logoDark": "./assets/icon-dark.png",
}
MCP = ROOT / "mcp"
SERVER = "https://mcp.open-house.bgezer.com"
SERVED = LISTING | {
    "longDescription": OPENING + "\n\n"
    "It adds required extras to the price or rent, and shows what you might owe if a bill falls to you. "
    "Compare up to three homes on a card. Add an older ad to see what changed.\n\n"
    "It can’t search property sites, verify a listing or replace a visit, a survey or a lawyer.\n\n"
    "For a card, your chat shares its text, scores, costs and any matching firm limit with Open House, which keeps no copy. Say “text only” to skip the card.",
    "supportURL": f"{SERVER}/",
    "privacyPolicyURL": f"{SERVER}/privacy",
    "termsOfServiceURL": f"{SERVER}/terms",
}
# The eight questions in ChatGPT, for the reviewer: pictures of live chats with captions. It lies beside the example.
FILM = "https://open-house.bgezer.com/open-house-in-chatgpt.mp4"
QUESTIONS = "https://github.com/bahadirgezer/open-house/blob/main/mcp/questions.md"
NOTES = "First version. It adds up listing costs, checks a firm limit and compares up to three homes on a card. No sign-in."


def skill() -> dict[str, bytes]:
    """The skill without prompt.md, which holds the same words for a chat."""
    files = [SKILL / "SKILL.md", *sorted((SKILL / "notes").glob("*.md"))]
    return {f"{SKILL.name}/{f.relative_to(SKILL).as_posix()}": f.read_bytes() for f in files} | {f"{SKILL.name}/LICENSE.txt": LICENCE.read_bytes()}


def plugin() -> dict[str, bytes]:
    return _for_openai({"skills": "./skills/", "interface": LISTING}, {f.relative_to(PLUGIN).as_posix(): f.read_bytes() for f in sorted(PLUGIN.rglob("*"))
                                                                             if f.is_file() and f.name != ".DS_Store" and f.parent.name != ".claude-plugin"})


def questions(cases: dict) -> str:
    """Only the five examples about homes belong on the reader's page."""
    blocks = ["<!-- Generated from mcp/review.json by python3 bench/pack.py --questions -->",
              "# Five questions to try",
              "Copy an example into your chat. In ChatGPT, type `@Open House` and select it first. "
              "The homes are made up. Scores may vary. Add “text only” to skip the card."]
    for n, case in enumerate(cases["positive"], 1):
        blocks.extend([f"### {n}. {case['description'].rstrip('.')}", f"```text\n{case['prompt']}\n```", "**What to expect**", case["expected_behavior"]])
    return "\n\n".join(blocks) + "\n"


def for_the_reviewer(cases: dict) -> dict:
    """OpenAI's form shows a case's description and not its prompt, so each description says what to select and what to send."""
    return {"positive": [case | {"description": f"Select @Open House and send question {n}: {case['description'][0].lower()}{case['description'][1:]}. All five to copy: {QUESTIONS}"}
                         for n, case in enumerate(cases["positive"], 1)],
            "negative": [case | {"description": f"Without selecting Open House, send: “{case['prompt']}” {case['description']}"} for case in cases["negative"]]}


def in_other_languages() -> dict[str, dict[str, str]]:
    """The short line and the description for people who use ChatGPT in Dutch, French or German: the languages that the card speaks too."""
    its = json.loads((MCP / "translations.json").read_text(encoding="utf-8"))
    return {where: {"subtitle": said["subtitle"], "description": "\n\n".join(said["description"])} for where, said in its.items()}


def server() -> dict[str, bytes]:
    """The skill isn't in it: the server gives the same words by itself. The questions for the reviewer are those of mcp/review.json: five that work, and three in which it has nothing to do."""
    cases = json.loads((MCP / "review.json").read_text(encoding="utf-8"))
    if new := [case["description"] for case in cases["positive"] + cases["negative"] if not case["expected_behavior"]]:
        raise SystemExit(f"Put each of these to an assistant first, and write what came into mcp/review.json: {'; '.join(new)}")
    ours = {"homepage": "https://github.com/bahadirgezer/open-house/tree/main/mcp", "mcpServers": "./.mcp.json", "interface": SERVED,
            "extensions": {"com.openai": {"review": {"demo_recording_url": FILM, "test_cases": for_the_reviewer(cases), "commerce": False}, "publication": {"release_notes": NOTES, "translations": in_other_languages()}}}}
    where = {"mcpServers": {"open-house": {"url": f"{SERVER}/mcp", "extensions": {"com.openai": {"auth": {"type": "none"}}}}}}
    return _for_openai(ours, {".mcp.json": _json(where)})


def _for_openai(its: dict, files: dict[str, bytes]) -> dict[str, bytes]:
    """These files in one folder, with the manifest that OpenAI's apps read: Claude's own, and what is only `its`."""
    claudes = json.loads((PLUGIN / ".claude-plugin/plugin.json").read_bytes())
    said = {k: claudes[k] for k in ("name", "version", "description", "author", "homepage", "repository", "license", "keywords")} | its
    said["interface"] = said["interface"] | {"developerName": claudes["author"]["name"]}
    files = files | {".codex-plugin/plugin.json": _json(said), "assets/icon.png": (PLUGIN / ".claude-plugin/icon.png").read_bytes(),
                     "assets/icon-dark.png": (MCP / "icon-dark.png").read_bytes(), "LICENSE.txt": LICENCE.read_bytes()}
    return {f"{claudes['name']}/{name}": files[name] for name in sorted(files)}


def _json(what: dict) -> bytes:
    return (json.dumps(what, indent=2, ensure_ascii=False) + "\n").encode()


def pack(to: Path, files: dict[str, bytes]) -> None:
    """The same files give the same ZIP: every date in it is 1 January 1980."""
    with zipfile.ZipFile(to, "w", zipfile.ZIP_DEFLATED) as z:
        for name, what in files.items():
            one = zipfile.ZipInfo(name)
            one.compress_type, one.external_attr = zipfile.ZIP_DEFLATED, 0o100644 << 16
            z.writestr(one, what)


def main() -> None:
    if sys.argv[1:] == ["--questions"]:
        cases = json.loads((MCP / "review.json").read_text(encoding="utf-8"))
        (MCP / "questions.md").write_text(questions(cases), encoding="utf-8")
        return
    to = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    to.mkdir(parents=True, exist_ok=True)
    for name, files in (("open-house-skill.zip", skill()), ("open-house-plugin.zip", plugin()), ("open-house-server.zip", server())):
        pack(to / name, files)
        print(f"{to / name}: {len(files)} files, {(to / name).stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
