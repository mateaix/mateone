-- V14: Cloud published artifacts & revisions, E2EE collab relay session broker,
-- client diagnostic feedback reports, telemetry events, and cloud tool metering logs.
-- Compatible with H2 PostgreSQL-mode and PostgreSQL 15+.

CREATE TABLE IF NOT EXISTS cloud_published_artifacts (
    id VARCHAR(64) PRIMARY KEY,
    owner_account_id VARCHAR(64) NOT NULL,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'org-default',
    slug VARCHAR(96) NOT NULL UNIQUE,
    title VARCHAR(255) NOT NULL,
    summary VARCHAR(512),
    content_type VARCHAR(64) NOT NULL DEFAULT 'text/html',
    visibility VARCHAR(24) NOT NULL DEFAULT 'unlisted',
    passcode_hash VARCHAR(128),
    current_revision INT NOT NULL DEFAULT 1,
    content_sha256 VARCHAR(64) NOT NULL,
    content_body TEXT NOT NULL,
    view_count BIGINT NOT NULL DEFAULT 0,
    status VARCHAR(24) NOT NULL DEFAULT 'published',
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_artifacts_owner ON cloud_published_artifacts (owner_account_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_artifacts_tenant ON cloud_published_artifacts (tenant_id, visibility);

CREATE TABLE IF NOT EXISTS cloud_artifact_revisions (
    id VARCHAR(64) PRIMARY KEY,
    artifact_id VARCHAR(64) NOT NULL,
    revision_number INT NOT NULL,
    content_type VARCHAR(64) NOT NULL,
    content_sha256 VARCHAR(64) NOT NULL,
    content_body TEXT NOT NULL,
    changelog VARCHAR(512),
    published_by VARCHAR(64) NOT NULL,
    created_at BIGINT NOT NULL,
    CONSTRAINT uk_artifact_rev UNIQUE (artifact_id, revision_number)
);

CREATE TABLE IF NOT EXISTS collab_relay_sessions (
    id VARCHAR(64) PRIMARY KEY,
    owner_account_id VARCHAR(64) NOT NULL,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'org-default',
    device_id VARCHAR(64) NOT NULL,
    room_id VARCHAR(96) NOT NULL UNIQUE,
    relay_endpoint VARCHAR(255) NOT NULL,
    e2ee_key_fingerprint VARCHAR(128) NOT NULL,
    allow_guests BOOLEAN NOT NULL DEFAULT FALSE,
    max_peers INT NOT NULL DEFAULT 4,
    active_peers INT NOT NULL DEFAULT 1,
    status VARCHAR(24) NOT NULL DEFAULT 'active',
    expires_at BIGINT NOT NULL,
    last_heartbeat_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_relay_owner_status ON collab_relay_sessions (owner_account_id, status);

CREATE TABLE IF NOT EXISTS client_diagnostic_reports (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'org-default',
    category VARCHAR(32) NOT NULL,
    severity VARCHAR(24) NOT NULL DEFAULT 'medium',
    app_version VARCHAR(32),
    platform VARCHAR(32),
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    diagnostics_json TEXT,
    status VARCHAR(24) NOT NULL DEFAULT 'open',
    resolution_note VARCHAR(512),
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_diag_account ON client_diagnostic_reports (account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_diag_status ON client_diagnostic_reports (status, created_at);

CREATE TABLE IF NOT EXISTS cloud_telemetry_events (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'org-default',
    device_id VARCHAR(64),
    app_version VARCHAR(32),
    platform VARCHAR(32),
    event_name VARCHAR(96) NOT NULL,
    success BOOLEAN NOT NULL DEFAULT TRUE,
    latency_ms BIGINT NOT NULL DEFAULT 0,
    metadata_json TEXT,
    created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_telemetry_tenant_event ON cloud_telemetry_events (tenant_id, event_name, created_at);

CREATE TABLE IF NOT EXISTS cloud_tool_usage_logs (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'org-default',
    tool_name VARCHAR(64) NOT NULL,
    idempotency_key VARCHAR(128),
    units INT NOT NULL DEFAULT 1,
    billable_cost_usd_micros BIGINT NOT NULL DEFAULT 0,
    free_tier_used BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(24) NOT NULL DEFAULT 'completed',
    created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tool_usage_account_day ON cloud_tool_usage_logs (account_id, tool_name, created_at);
