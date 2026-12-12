# Security Policy / 安全策略

## Built-in Security Controls

- **Sandbox Policy Engine (`rust/crates/agent-runtime/src/policy.rs`)**: Path traversal canonicalization, sensitive path denylists (`.ssh`, `.aws`, `.env`, `/etc/shadow`), destructive shell command blocking, HTTPS egress domain allowlists, and explicit approval gating.
- **Sandboxed MCP HTML & Rich Answer CSP Validator (`rust/crates/mcp-gateway/src/mcp_apps.rs`)**: Rejects outbound network calls, external URLs, inline DOM event handlers, `javascript:` URIs, and `<script>`/`<iframe>` injections.
- **Secret Vault**: API keys, IM credentials, SSH credentials, and custom MCP env secrets are encrypted at rest with `AES-256-GCM` (`AesGcmSecretVault`) and masked in API responses.
- **RBAC, Scoped Keys & Audit Hash Chains**: 5 workspace roles (`OWNER`/`ADMIN`/`MEMBER`/`BOT`/`VIEWER`), SHA-256 hashed API keys (`mo_live_*`), token-bucket rate limiting (`RateLimitFilter`), and tamper-evident SHA-256 audit hash chaining (`/api/v1/audit/verify`).

## Reporting a Vulnerability / 漏洞报告

Please **do not** file public GitHub/Gitea issues for suspected security vulnerabilities. Report privately to the maintainers with reproduction steps, affected component, and impact summary. We acknowledge security reports within 48 hours and target remediations before public disclosure.
