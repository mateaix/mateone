## Summary

<!-- Briefly describe what this PR changes and why. -->

## Related Issue

Closes #

## Verification Checklist

- [ ] Architecture & hygiene checks pass: `python3 .harness/verify.py --static`
- [ ] Rust tests pass (if `rust/` touched): `cd rust && cargo test --workspace`
- [ ] Java DDD tests pass (if `java/` touched): `cd java && mvn -B test`
- [ ] Web tests & build pass (if `apps/web/` touched): `npm --prefix apps/web test && npm --prefix apps/web run build`
- [ ] All modified source files remain `<= 1500` lines and free of real credentials/personal paths
- [ ] Commits are signed off (`git commit -s`) per [CONTRIBUTING.md](CONTRIBUTING.md)
