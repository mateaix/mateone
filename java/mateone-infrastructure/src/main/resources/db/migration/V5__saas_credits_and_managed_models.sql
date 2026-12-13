CREATE TABLE account_wallets (
    account_id VARCHAR(64) PRIMARY KEY,
    plan_tier VARCHAR(32) NOT NULL DEFAULT 'starter',
    balance_usd_micros BIGINT NOT NULL DEFAULT 5000000,
    monthly_grant_usd_micros BIGINT NOT NULL DEFAULT 5000000,
    total_spent_usd_micros BIGINT NOT NULL DEFAULT 0,
    total_recharged_usd_micros BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
);

CREATE TABLE credit_ledger_entries (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    entry_type VARCHAR(32) NOT NULL,
    amount_usd_micros BIGINT NOT NULL,
    balance_after_micros BIGINT NOT NULL,
    provider_id VARCHAR(64),
    model_id VARCHAR(128),
    input_tokens BIGINT NOT NULL DEFAULT 0,
    output_tokens BIGINT NOT NULL DEFAULT 0,
    description VARCHAR(512),
    created_at BIGINT NOT NULL
);

CREATE INDEX idx_credit_ledger_account_created ON credit_ledger_entries(account_id, created_at);

CREATE TABLE managed_cloud_models (
    id VARCHAR(64) PRIMARY KEY,
    model_id VARCHAR(128) NOT NULL UNIQUE,
    display_name VARCHAR(128) NOT NULL,
    vendor VARCHAR(64) NOT NULL,
    protocol_type VARCHAR(32) NOT NULL,
    upstream_base_url VARCHAR(512) NOT NULL,
    api_key_encrypted TEXT,
    input_cost_per_mtok_micros BIGINT NOT NULL DEFAULT 0,
    output_cost_per_mtok_micros BIGINT NOT NULL DEFAULT 0,
    context_window INT NOT NULL DEFAULT 128000,
    supports_thinking BOOLEAN NOT NULL DEFAULT FALSE,
    supports_vision BOOLEAN NOT NULL DEFAULT FALSE,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INT NOT NULL DEFAULT 100,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);
