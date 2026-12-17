# MateOne Governance

MateOne is an open-source workspace licensed under the [Apache License 2.0](LICENSE).

## Roles

- **Contributors**: Anyone submitting bug reports, documentation updates, tests, or pull requests. All commits must include a Developer Certificate of Origin (`git commit -s`) per [CONTRIBUTING.md](CONTRIBUTING.md).
- **Reviewers & Maintainers**: Trusted contributors who triage issues, review PRs against `.harness/verify.py --static`, maintain backwards compatibility of dual-plane contracts, and tag releases.

## Decision Process

- **Day-to-day changes & bug fixes**: Require at least one maintainer review and green CI (`architecture-guard`, `rust-workspace`, `java-ddd-control-plane`, `web-react19`).
- **Architectural or protocol changes** (Rust crate boundaries, Flyway schema changes, `/v1` or `/api/v1` API contracts, security policy defaults): Open a design issue or RFC PR describing migration impact, security trade-offs, and rollback behavior before implementation.
- **Consensus & escalation**: Maintainers aim for lazy consensus after open review. If consensus stalls, maintainers decide by simple majority, prioritizing security, dual-plane isolation, and local-first reliability.

## Release Cadence & Versioning

- MateOne follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
- Releases are tagged as `vX.Y.Z` on `main`, triggering [.github/workflows/release.yml](.github/workflows/release.yml) and documented in [CHANGELOG.md](CHANGELOG.md).

## Code of Conduct

All participants are expected to uphold our [Code of Conduct](CODE_OF_CONDUCT.md).
