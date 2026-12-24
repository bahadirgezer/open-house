"""The cloud's Python may be older than the one these tests run on, and changes by itself (3.11 once, 3.13 some weeks later,
while the tests ran on 3.15). A file that only the newer one reads passes every other test, and stops each run in the cloud on its first
line. So each file is read here as 3.11 would, the oldest the project says it runs on (pyproject.toml): its grammar, what an
f-string may hold between its braces, and the names of the library that came later."""

import ast
import io
import tokenize
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
FILES = sorted([*(ROOT / "house").rglob("*.py"), *(ROOT / ".claude" / "hooks").glob("*.py")])
LATER = {"itertools": {"batched"}, "math": {"sumprod", "fma"}, "copy": {"replace"}, "typing": {"override", "TypeIs", "ReadOnly"},
         "warnings": {"deprecated"}, "os": {"process_cpu_count"}, "uuid": {"uuid6", "uuid7", "uuid8"}}


def too_new(source: str) -> list[str]:
    """What of this source Python 3.11 cannot read, or does not have, by its line."""
    try:
        tree = ast.parse(source, feature_version=(3, 11))
    except SyntaxError as e:
        return [f"line {e.lineno}: {e.msg}"]
    out = []
    inside: list[str] = []      # the quotes of the f-strings a token is in, the outermost first; Python 3.11 itself never says
    for t in tokenize.generate_tokens(io.StringIO(source).readline):
        kind = tokenize.tok_name[t.type]
        if kind == "FSTRING_END":
            inside.pop()
        around = inside[:-1] if kind == "FSTRING_MIDDLE" else inside
        if any(q in t.string for q in around):
            out.append(f"line {t.start[0]}: the quotes of an f-string, again between its braces")
        elif around and ("\\" in t.string or kind == "COMMENT" or kind == "NL" and any(len(q) == 1 for q in around)):
            out.append(f"line {t.start[0]}: a backslash, a comment or a new line between an f-string's braces")
        if kind == "FSTRING_START":
            inside.append(t.string.lstrip("fFrR"))
    named = {a.asname or a.name: a.name for n in ast.walk(tree) if isinstance(n, ast.Import) for a in n.names}
    for n in ast.walk(tree):
        if isinstance(n, ast.ImportFrom):
            out += [f"line {n.lineno}: {n.module}.{a.name}" for a in n.names if a.name in LATER.get(n.module or "", ())]
        elif isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name) and n.attr in LATER.get(named.get(n.value.id, ""), ()):
            out.append(f"line {n.lineno}: {named[n.value.id]}.{n.attr}")
    return out


@pytest.mark.parametrize("file", FILES, ids=lambda f: str(f.relative_to(ROOT)))
def test_the_oldest_python_we_promise_reads_every_file_of_the_run(file):
    assert too_new(file.read_text(encoding="utf-8")) == []


@pytest.mark.parametrize("source", ['f"{a["k"]}"', 'f"{f"{a}"}"', '''f"{f'say "{a}"'}"''', '''f"{'\\n'.join(a)}"''', 'f"{a +\n b}"', 'f"""{a  # why\n}"""',
                                    "type X = int", "def f[T](x: T): ...", "try: ...\nexcept A, B: ...", 't"{a}"',
                                    "from itertools import batched", "import itertools as it\nit.batched(a, 2)"])
def test_what_only_a_newer_python_reads_is_seen(source):
    assert len(too_new(source)) >= 1


@pytest.mark.parametrize("source", ['''f"{a['k']}"''', '''f"{a:>{b}}" "k" + f'{a["k"]}' ''', 'f"""{a[\'k\'] +\n b}"""', '''f"a\\n{', '.join(a)}"''',
                                    "try: ...\nexcept (A, B): ...", "import itertools\nitertools.pairwise(a)"])
def test_what_it_reads_is_let_be(source):
    assert too_new(source) == []
