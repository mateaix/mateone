# Security Policy / 安全策略

## Built-in Security Controls

- **Local HTTP Origin & Token Guard (`rust/crates/core/src/http_security.rs`)**: All four local Rust services (`llm-bridge`, `agent-runtime`, `relay`, `mcp-gateway`) enforce a strict loopback/Tauri `Origin` allowlist (`localhost`, `127.0.0.1`, `[::1]`, `tauri://localhost`, plus optional `MATEONE_LOCAL_CORS_ORIGINS`) to block cross-site requests from untrusted web pages, and support shared-secret bearer auth via `MATEONE_LOCAL_TOKEN`.
- **Production Secret Guard (`SecurityConfigurationValidator`)**: Non-local Java deployments (`backend` mode or `prod` / `production` profiles) fail fast on startup if default or short (`< 32` chars) `MATEONE_JWT_SECRET` or `MATEONE_CRYPTO_KEY` values are present.
- **Sandbox Policy Engine (`rust/crates/agent-runtime/src/policy.rs`)**: Path traversal canonicalization, sensitive path denylists (`.ssh`, `.aws`, `.env`, `/etc/shadow`), destructive shell command blocking, HTTPS egress domain allowlists, and explicit approval gating.
- **Sandboxed MCP HTML & Rich Answer CSP Validator (`rust/crates/mcp-gateway/src/mcp_apps.rs`)**: Rejects outbound network calls, external URLs, inline DOM event handlers, `javascript:` URIs, and `<script>`/`<iframe>` injections.
- **Secret Vault**: API keys, IM credentials, SSH credentials, and custom MCP env secrets are encrypted at rest with `AES-256-GCM` (`AesGcmSecretVault`) and masked in API responses.
- **RBAC, Scoped Keys & Audit Hash Chains**: 5 workspace roles (`OWNER`/`ADMIN`/`MEMBER`/`BOT`/`VIEWER`), SHA-256 hashed API keys (`mo_live_*`), token-bucket rate limiting (`RateLimitFilter`), and tamper-evident SHA-256 audit hash chaining (`/api/v1/audit/verify`).

## Reporting a Vulnerability / 漏洞报告

Please **do not** file public issues for suspected security vulnerabilities.

- Email: `security@mate.vip`
- Or open a private advisory via the repository's **Security Advisories** tab.

Please include reproduction steps, affected component/version, and impact summary. We acknowledge security reports within 48 hours and coordinate fixes prior to public disclosure.
