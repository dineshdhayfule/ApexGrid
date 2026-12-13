## Summary

<!-- Briefly describe what this PR changes and why. -->

## Type of Change

- [ ] Bug fix (non-breaking change fixing an issue)
- [ ] New feature / enhancement
- [ ] Refactor / cleanup
- [ ] Documentation or tests only

## Checklist

- [ ] `ruff check src tests` passes with zero errors
- [ ] `pytest -m "not slow" -q` passes locally
- [ ] Changes preserve stage-gating and zero temporal data leakage (`pre_fp1` through `after_qualifying`)
- [ ] Added or updated tests covering the change
