-- V13: Cloud three-way sharing grants, bot device ownership (monotonic migration epoch),
-- and official managed IM cloud routing with per-chat group policies.
-- Compatible with H2 PostgreSQL-mode and PostgreSQL 15+.

CREATE TABLE IF NOT EXISTS cloud_share_grants (
    id VARCHAR(64) PRIMARY KEY,
    grant_type VARCHAR(32) NOT NULL,
    owner_account_id VARCHAR(64) NOT NULL,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'org-default',
    resource_id VARCHAR(128) NOT NULL,
    resource_name VARCHAR(255),
    invite_token_hash VARCHAR(128) NOT NULL UNIQUE,
    invite_preview VARCHAR(64),
    grantee_account_id VARCHAR(64),
    guest_allowed BOOLEAN NOT NULL DEFAULT FALSE,
    permissions_json TEXT NOT NULL DEFAULT '["read"]',
    quota_limit_usd_micros BIGINT NOT NULL DEFAULT 0,
    quota_used_usd_micros BIGINT NOT NULL DEFAULT 0,
    max_uses INT NOT NULL DEFAULT 1,
    used_count INT NOT NULL DEFAULT 0,
    status VARCHAR(32) NOT NULL DEFAULT 'active',
    expires_at BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_share_grants_owner ON cloud_share_grants (owner_account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_share_grants_grantee ON cloud_share_grants (grantee_account_id, grant_type);
CREATE INDEX IF NOT EXISTS idx_share_grants_resource ON cloud_share_grants (grant_type, resource_id);

CREATE TABLE IF NOT EXISTS bot_device_bindings (
    bot_id VARCHAR(64) PRIMARY KEY,
    owner_account_id VARCHAR(64) NOT NULL,
    device_id VARCHAR(64) NOT NULL,
    migration_epoch BIGINT NOT NULL DEFAULT 1,
    previous_device_id VARCHAR(64),
    status VARCHAR(32) NOT NULL DEFAULT 'active',
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bot_device_owner ON bot_device_bindings (owner_account_id, updated_at);

CREATE TABLE IF NOT EXISTS im_user_identity_links (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    platform VARCHAR(32) NOT NULL,
    external_user_id VARCHAR(128) NOT NULL,
    external_display_name VARCHAR(128),
    preferred_device_id VARCHAR(64),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    CONSTRAINT uk_im_identity_platform_user UNIQUE (platform, external_user_id)
);

CREATE INDEX IF NOT EXISTS idx_im_identity_account ON im_user_identity_links (account_id);

CREATE TABLE IF NOT EXISTS im_chat_policies (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    tenant_id VARCHAR(64) NOT NULL DEFAULT 'org-default',
    platform VARCHAR(32) NOT NULL,
    external_chat_id VARCHAR(128) NOT NULL,
    chat_type VARCHAR(16) NOT NULL DEFAULT 'group',
    trigger_mode VARCHAR(32) NOT NULL DEFAULT 'mention',
    allowed_sender_ids TEXT,
    allow_legacy_members BOOLEAN NOT NULL DEFAULT TRUE,
    topic_mode_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    bot_id VARCHAR(64),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    CONSTRAINT uk_im_policy_platform_chat UNIQUE (platform, external_chat_id)
);

CREATE INDEX IF NOT EXISTS idx_im_policy_account ON im_chat_policies (account_id);

CREATE TABLE IF NOT EXISTS im_cloud_dispatches (
    id VARCHAR(64) PRIMARY KEY,
    platform VARCHAR(32) NOT NULL,
    external_chat_id VARCHAR(128) NOT NULL,
    external_message_id VARCHAR(128) NOT NULL,
    external_sender_id VARCHAR(128) NOT NULL,
    resolved_account_id VARCHAR(64),
    target_device_id VARCHAR(64),
    device_command_id VARCHAR(64),
    dispatch_type VARCHAR(32) NOT NULL DEFAULT 'message',
    status VARCHAR(32) NOT NULL,
    prompt_preview VARCHAR(255),
    detail VARCHAR(512),
    created_at BIGINT NOT NULL,
    CONSTRAINT uk_im_dispatch_platform_msg UNIQUE (platform, external_message_id)
);

CREATE INDEX IF NOT EXISTS idx_im_dispatch_account ON im_cloud_dispatches (resolved_account_id, created_at);
