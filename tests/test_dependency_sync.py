"""Ensure runtime dependency declarations stay in sync between pyproject.toml and requirements.txt."""

from __future__ import annotations

from pathlib import Path

try:
    import tomllib  # Python 3.11+
except ModuleNotFoundError:  # pragma: no cover
    import tomli as tomllib  # type: ignore[no-redef]


def _parse_requirements_txt(path: Path) -> list[str]:
    deps: list[str] = []
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.split("#", 1)[0].strip()
        if line:
            deps.append(line)
    return deps


def test_pyproject_and_requirements_match() -> None:
    root = Path(__file__).resolve().parent.parent
    pyproject = tomllib.loads((root / "pyproject.toml").read_text(encoding="utf-8"))
    pyproject_deps = sorted(str(d).strip() for d in pyproject["project"]["dependencies"])
    req_deps = sorted(_parse_requirements_txt(root / "requirements.txt"))
    assert pyproject_deps == req_deps, (
        f"Dependency mismatch between pyproject.toml and requirements.txt:\n"
        f"  pyproject.toml:   {pyproject_deps}\n"
        f"  requirements.txt: {req_deps}"
    )
