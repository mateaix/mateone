CREATE TABLE enterprise_roi_telemetry (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL,
    account_id VARCHAR(64) NOT NULL,
    department VARCHAR(128) NOT NULL,
    period_ym VARCHAR(16) NOT NULL,
    actual_spend_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
    baseline_spend_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
    saved_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
    cache_hit_rate_pct DOUBLE PRECISION NOT NULL DEFAULT 0,
    dlp_protected_events BIGINT NOT NULL DEFAULT 0,
    dlp_blocked_events BIGINT NOT NULL DEFAULT 0,
    ai_accepted_suggestions INT NOT NULL DEFAULT 0,
    ai_total_suggestions INT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX uk_ent_roi_telemetry_seat ON enterprise_roi_telemetry(tenant_id, period_ym, account_id);
CREATE INDEX idx_ent_roi_telemetry_tenant_period ON enterprise_roi_telemetry(tenant_id, period_ym);
