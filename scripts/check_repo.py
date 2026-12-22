"""Check the repo rules in AGENTS.md that no runtime validator enforces."""

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

LINK_RE = re.compile(r"\]\(([^)\s]+)\)")
CODE_RE = re.compile(r"```.*?```|`[^`\n]*`", re.DOTALL)
SKIP_LINK_PREFIXES = ("http://", "https://", "mailto:", "#")
REQUIRED_PHRASES = ("Use when", "Not for")
PAREN_RE = re.compile(r"\(([^)]*)\)")
POINTER_RE = re.compile(r"/?([a-z]+(?:-[a-z]+)+)")
WORD_POINTER_RE = re.compile(r"/?([a-z]+)")
TOOL_RE = re.compile(r"([A-Za-z]\w*)(\([^)]*\))?")
# Names a description may point at that live outside this repo: host commands
# and other marketplaces' skills.
EXTERNAL_SKILLS = frozenset(
    {
        "code-review",
        "simplify",
        "security-review",
        "claude-md-management",
        "code-simplifier",
    }
)


def is_quoted(value: str) -> bool:
    return len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'"


def read_frontmatter(path: Path) -> dict[str, str]:
    """Return the flat `key: value` pairs of a markdown file's frontmatter."""
    return {
        key: value[1:-1].replace('\\"', '"') if is_quoted(value) else value
        for key, value in raw_frontmatter(path).items()
    }


def raw_frontmatter(path: Path) -> dict[str, str]:
    """Return the frontmatter's flat `key: value` pairs with their quotes kept."""
    lines = path.read_text(encoding="utf-8").splitlines()
    if not lines or lines[0].strip() != "---":
        return {}
    fields: dict[str, str] = {}
    for line in lines[1:]:
        if line.strip() == "---":
            break
        key, sep, value = line.partition(":")
        if not sep or line.startswith((" ", "\t", "-")):
            continue
        fields[key.strip()] = value.strip()
    return fields


def check_manifests(root: Path) -> list[str]:
    marketplace = json.loads(
        (root / ".claude-plugin/marketplace.json").read_text(encoding="utf-8")
    )
    errors = []
    listed = {(root / entry["source"]).resolve() for entry in marketplace["plugins"]}
    for plugin_dir in sorted(root.glob("plugins/*/")):
        if plugin_dir.resolve() not in listed:
            errors.append(
                f"{plugin_dir.relative_to(root).as_posix()}: not listed in marketplace.json"
            )
    for entry in marketplace["plugins"]:
        manifest_path = root / entry["source"] / ".claude-plugin/plugin.json"
        if not manifest_path.is_file():
            errors.append(f"{entry['name']}: missing {manifest_path}")
            continue
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        if manifest.get("name") != entry["name"]:
            errors.append(
                f"{entry['name']}: plugin.json name is {manifest.get('name')!r}"
            )
        if manifest.get("description") != entry.get("description"):
            errors.append(
                f"{entry['name']}: description differs between plugin.json and marketplace.json"
            )
    return errors


def pointers(description: str) -> list[str]:
    """Return the skill names a description points at in parentheses.

    A hyphenated name is a pointer anywhere. A single word is one only after
    "Not for", where every parenthesis names the skill to use instead.
    """
    names = [
        name
        for group in PAREN_RE.findall(description)
        for name in POINTER_RE.findall(group)
    ]
    for group in PAREN_RE.findall(description.partition("Not for")[2]):
        for item in group.split(","):
            if match := WORD_POINTER_RE.fullmatch(item.strip()):
                names.append(match[1])
    return names


def unscoped_tools(fields: dict[str, str]) -> list[str]:
    """Return the `allowed-tools` entries that would run a mutating step unprompted."""
    banned = {"Bash", "PowerShell"}
    if fields.get("disable-model-invocation") != "true":
        banned |= {"Write", "Edit"}
    return [
        tool
        for tool, scope in TOOL_RE.findall(fields.get("allowed-tools", ""))
        if tool in banned and scope in ("", "(*)")
    ]


def check_mods(root: Path) -> list[str]:
    readme = (root / "README.md").read_text(encoding="utf-8")
    mods = sorted(p.parents[1] for p in root.glob("plugins/*/hooks/hooks.json"))
    return [
        f"{mod.relative_to(root).as_posix()}: no **{mod.name}** bullet in README.md"
        for mod in mods
        if f"**{mod.name}**" not in readme
    ]


def check_components(root: Path) -> list[str]:
    errors = []
    readme = (root / "README.md").read_text(encoding="utf-8")
    skills = sorted(root.glob("plugins/*/skills/*/SKILL.md"))
    agents = sorted(root.glob("plugins/*/agents/*.md"))
    known = {p.parent.name for p in skills} | {p.stem for p in agents}
    for path in skills + agents:
        rel = path.relative_to(root).as_posix()
        expected = path.parent.name if path.name == "SKILL.md" else path.stem
        fields = read_frontmatter(path)
        if not is_quoted(raw_frontmatter(path).get("description", '""')):
            errors.append(f"{rel}: description is not quoted")
        if fields.get("name") != expected:
            errors.append(f"{rel}: name {fields.get('name')!r} != {expected!r}")
        description = fields.get("description", "")
        for phrase in REQUIRED_PHRASES:
            if phrase not in description:
                errors.append(f"{rel}: description lacks {phrase!r}")
        for pointer in pointers(description):
            if pointer not in known and pointer not in EXTERNAL_SKILLS:
                errors.append(f"{rel}: description points at unknown skill {pointer!r}")
        for tool in unscoped_tools(fields):
            errors.append(f"{rel}: allowed-tools pre-approves unscoped {tool}")
        if f"**{expected}**" not in readme:
            errors.append(f"{rel}: no **{expected}** bullet in README.md")
        plugin_readme = root / "plugins" / path.relative_to(root).parts[1] / "README.md"
        if plugin_readme.is_file() and f"**{expected}**" not in plugin_readme.read_text(
            encoding="utf-8"
        ):
            errors.append(
                f"{rel}: no **{expected}** bullet in {plugin_readme.relative_to(root).as_posix()}"
            )
    for path in root.glob("plugins/*/skills/**/*.md"):
        text = path.read_text(encoding="utf-8")
        rel = path.relative_to(root).as_posix()
        if "../../" in text or "CLAUDE_PLUGIN_ROOT" in text:
            errors.append(
                f"{rel}: skills may reach only their own or a sibling directory"
            )
    return errors


def check_links(root: Path) -> list[str]:
    errors = []
    docs = [root / "README.md", root / "AGENTS.md", *root.glob("plugins/**/*.md")]
    for path in docs:
        prose = CODE_RE.sub("", path.read_text(encoding="utf-8"))
        for target in LINK_RE.findall(prose):
            if target.startswith(SKIP_LINK_PREFIXES) or any(c in target for c in "<{$"):
                continue
            file_part = target.split("#", 1)[0]
            if file_part and not (path.parent / file_part).exists():
                errors.append(
                    f"{path.relative_to(root).as_posix()}: broken link {target}"
                )
    return errors


def git_show(root: Path, ref: str, rel: str) -> str | None:
    result = subprocess.run(
        ["git", "show", f"{ref}:{rel}"], cwd=root, capture_output=True, text=True
    )
    return result.stdout if result.returncode == 0 else None


def version_of(text: str | None) -> str | None:
    return json.loads(text)["version"] if text else None


def version_error(
    label: str, changed: str, base: str, old: str | None, new: str
) -> str | None:
    """A version must move forward from `base`; None when it did, or `base` has none."""
    if old is None:
        return None
    if old == new:
        return f"{label}: {changed} since {base} but version is still {old}"
    if tuple(map(int, new.split("."))) < tuple(map(int, old.split("."))):
        return f"{label}: version went backwards since {base}, {old} -> {new}"
    return None


def check_versions(root: Path, base: str) -> list[str]:
    """Every plugin changed since `base` bumps its own and the marketplace version."""
    changed = subprocess.run(
        ["git", "diff", "--name-only", base, "--", "plugins", ".claude-plugin"],
        cwd=root,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.split()
    plugins = sorted({p.split("/")[1] for p in changed if p.startswith("plugins/")})
    errors = []
    for name in plugins:
        rel = f"plugins/{name}/.claude-plugin/plugin.json"
        current = root / rel
        if not current.is_file():
            continue
        error = version_error(
            name,
            "changed",
            base,
            version_of(git_show(root, base, rel)),
            version_of(current.read_text(encoding="utf-8")),
        )
        if error:
            errors.append(error)
    if changed:
        rel = ".claude-plugin/marketplace.json"
        error = version_error(
            "marketplace",
            "plugins changed",
            base,
            version_of(git_show(root, base, rel)),
            version_of((root / rel).read_text(encoding="utf-8")),
        )
        if error:
            errors.append(error)
    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--root", type=Path, default=Path(__file__).resolve().parents[1]
    )
    parser.add_argument("--base", help="git ref to check version bumps against")
    args = parser.parse_args(argv)
    errors = (
        check_manifests(args.root)
        + check_components(args.root)
        + check_mods(args.root)
        + check_links(args.root)
    )
    if args.base:
        errors += check_versions(args.root, args.base)
    for error in errors:
        print(error, file=sys.stderr)
    print(f"{len(errors)} problem(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
