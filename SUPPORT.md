# Support / 支持与求助

Need help setting up, troubleshooting, or contributing to **MateOne**? Follow the paths below so questions reach maintainers with the right context.

## 1. Self-Check & Documentation First

- Run the built-in environment doctor from the repository root:
  ```bash
  make doctor
  ```
- Review the guides:
  - [Quick Start & Architecture](README.md) ([简体中文](README.zh-CN.md))
  - [Deployment & Local Development](docs/DEPLOYMENT.md)
  - [Local CLI & Rust Bridge Troubleshooting](docs/CLI_AND_BRIDGE.md)
  - [All Documentation](docs/README.md)

## 2. Asking Questions & Reporting Bugs

- **Usage questions & ideas**: Open a thread in **GitHub Discussions** (include your OS, connection mode — Hybrid / Remote Backend / Local Offline — and `make doctor` summary).
- **Reproducible bugs**: Use the [Bug Report](.github/ISSUE_TEMPLATE/bug_report.yml) template and attach logs from `.dev-logs/` or `mateone probe` output (redact any API keys first).
- **Feature proposals**: Use the [Feature Request](.github/ISSUE_TEMPLATE/feature_request.yml) template.

## 3. Security Vulnerabilities

**Do not** disclose security vulnerabilities in public issues or discussions. Follow the private reporting channels in [SECURITY.md](SECURITY.md).
