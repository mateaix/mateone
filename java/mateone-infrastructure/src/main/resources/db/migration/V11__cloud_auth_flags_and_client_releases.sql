-- MateOne V11 Cloud Auth (OTP, QR Handoff, SSO Connections), Feature Flags & Client Releases
-- Compatible with H2 (MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE) and PostgreSQL 15+

CREATE TABLE auth_verification_codes (
    id VARCHAR(64) PRIMARY KEY,
    channel VARCHAR(16) NOT NULL,
    target VARCHAR(255) NOT NULL,
    purpose VARCHAR(32) NOT NULL,
    code_hash VARCHAR(128) NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 5,
    consumed BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL
);
CREATE INDEX idx_auth_otp_lookup ON auth_verification_codes(channel, target, purpose, consumed);

CREATE TABLE auth_qr_handoffs (
    id VARCHAR(64) PRIMARY KEY,
    creator_account_id VARCHAR(64),
    approved_account_id VARCHAR(64),
    scan_token_hash VARCHAR(128) NOT NULL UNIQUE,
    poll_secret_hash VARCHAR(128) NOT NULL,
    status VARCHAR(24) NOT NULL,
    claimer_device_id VARCHAR(128),
    claimer_device_name VARCHAR(128),
    claimer_platform VARCHAR(32),
    expires_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);
CREATE INDEX idx_qr_handoffs_status ON auth_qr_handoffs(status, expires_at);

CREATE TABLE auth_sso_connections (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL,
    org_slug VARCHAR(64) NOT NULL UNIQUE,
    email_domain VARCHAR(128) NOT NULL,
    provider_type VARCHAR(32) NOT NULL,
    display_name VARCHAR(128) NOT NULL,
    issuer_url VARCHAR(512),
    authorization_url VARCHAR(512),
    client_id VARCHAR(255),
    region VARCHAR(32) NOT NULL DEFAULT 'cn',
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);
CREATE INDEX idx_sso_domain ON auth_sso_connections(email_domain, enabled);

CREATE TABLE cloud_feature_flags (
    flag_key VARCHAR(128) PRIMARY KEY,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    rollout_percent INT NOT NULL DEFAULT 0,
    target_region VARCHAR(32),
    target_tenant_ids TEXT,
    min_client_version VARCHAR(32),
    payload_json TEXT,
    description VARCHAR(512),
    updated_by VARCHAR(64),
    updated_at BIGINT NOT NULL
);

CREATE TABLE client_releases (
    id VARCHAR(64) PRIMARY KEY,
    version VARCHAR(32) NOT NULL,
    channel VARCHAR(24) NOT NULL DEFAULT 'stable',
    target_os VARCHAR(32) NOT NULL,
    target_arch VARCHAR(32) NOT NULL,
    download_url VARCHAR(1024) NOT NULL,
    signature TEXT NOT NULL,
    sha256 VARCHAR(128),
    release_notes TEXT,
    min_supported_version VARCHAR(32),
    mandatory BOOLEAN NOT NULL DEFAULT FALSE,
    rollout_percent INT NOT NULL DEFAULT 100,
    published BOOLEAN NOT NULL DEFAULT TRUE,
    published_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL
);
CREATE UNIQUE INDEX uk_client_release_target ON client_releases(channel, target_os, target_arch, version);
