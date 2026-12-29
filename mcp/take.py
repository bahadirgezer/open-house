"""Lays a copy of the skill and of the two pages for people beside the server, where Cloudflare's tool looks for them. git ignores the copies.

    python3 take.py

A copy that is the same already is left alone: the tool looks for changes in that folder, and would start again and again."""

from pathlib import Path

HERE = Path(__file__).resolve().parent
SKILL = "plugins/open-house/skills/open-house"
PAGES = ("privacy.md", "terms.md")


def take(here: Path = HERE) -> int:
    """How many of the copies are new."""
    skill, new = here.parent / SKILL, 0
    for its, to in [(f, here / "src" / SKILL / f.relative_to(skill)) for f in (skill / "SKILL.md", *sorted((skill / "notes").glob("*.md")))] + [(here / name, here / "src" / name) for name in PAGES]:
        said = its.read_bytes()
        if not to.exists() or to.read_bytes() != said:
            to.parent.mkdir(parents=True, exist_ok=True)
            to.write_bytes(said)
            new += 1
    return new


if __name__ == "__main__":
    take()
