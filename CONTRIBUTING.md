# Contributing to ApexGrid

Thank you for your interest in contributing to **ApexGrid**! We welcome bug reports, documentation improvements, test additions, and feature pull requests.

## Development Setup

1. **Fork and clone** the repository:
   ```bash
   git clone https://github.com/dineshdhayfule/F1-Race-Predictions.git
   cd F1-Race-Predictions
   ```

2. **Create a virtual environment** (Python 3.10–3.13):
   ```bash
   python -m venv .venv
   # Windows: .venv\Scripts\activate
   # macOS/Linux: source .venv/bin/activate
   ```

3. **Install editable with dev dependencies**:
   ```bash
   pip install -e ".[dev]"
   ```

## Quality Checks

Before opening a pull request, please run linting and tests locally:

```bash
# Lint check
ruff check src tests

# Fast unit/integration test suite (offline, no network calls)
pytest -m "not slow" -q

# Full test suite (includes slow ML/simulation end-to-end tests)
pytest -q
```

## Project Guidelines

- **Zero Temporal Data Leakage:** Never use post-stage or future-round information in earlier prediction stages (`pre_fp1` through `after_qualifying`). Always preserve stage masks and walk-forward validation boundaries.
- **Offline-Safe Tests:** Tests must not make live network requests (`tests/conftest.py` enforces offline guards). Use synthetic DataFrames or mocks for external APIs (FastF1, OpenF1, Jolpica).
- **Dual-Mode Packaging:** Avoid hardcoding repository-relative paths; resolve configs and user data through `apexgrid.utils.paths`.
- **Keep Changes Focused:** Match existing code style, include concise docstrings on new public functions/classes, and add regression tests for bug fixes.

## Pull Request Process

1. Create a feature or fix branch from `main`.
2. Ensure `ruff check src tests` and `pytest -m "not slow" -q` pass.
3. Open a Pull Request using the PR template with a clear description of the change and test coverage.

By participating in this project, you agree to abide by our [Code of Conduct](CODE_OF_CONDUCT.md).
