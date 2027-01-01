-- MateOne V12 Billing Commerce Loop & Push Notification Center
-- Compatible with H2 (MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE) and PostgreSQL 15+

CREATE TABLE billing_orders (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    order_type VARCHAR(32) NOT NULL,
    offer_code VARCHAR(64) NOT NULL,
    purchase_option_id VARCHAR(64),
    idempotency_key VARCHAR(128) NOT NULL,
    amount_usd_micros BIGINT NOT NULL,
    currency VARCHAR(16) NOT NULL DEFAULT 'USD',
    status VARCHAR(24) NOT NULL,
    payment_provider VARCHAR(32) NOT NULL DEFAULT 'stripe',
    external_order_id VARCHAR(128),
    checkout_url VARCHAR(1024),
    metadata_json TEXT,
    paid_at BIGINT,
    expires_at BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);
CREATE UNIQUE INDEX uk_billing_orders_idem ON billing_orders(account_id, idempotency_key);
CREATE INDEX idx_billing_orders_account ON billing_orders(account_id, created_at);

CREATE TABLE billing_subscriptions (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    plan_code VARCHAR(64) NOT NULL,
    plan_tier VARCHAR(32) NOT NULL,
    status VARCHAR(24) NOT NULL,
    billing_cycle VARCHAR(24) NOT NULL DEFAULT 'monthly',
    monthly_grant_usd_micros BIGINT NOT NULL DEFAULT 0,
    current_period_start BIGINT NOT NULL,
    current_period_end BIGINT NOT NULL,
    cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
    pending_plan_code VARCHAR(64),
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);
CREATE INDEX idx_billing_subs_account ON billing_subscriptions(account_id, status);

CREATE TABLE billing_refund_requests (
    id VARCHAR(64) PRIMARY KEY,
    order_id VARCHAR(64) NOT NULL,
    account_id VARCHAR(64) NOT NULL,
    amount_usd_micros BIGINT NOT NULL,
    reason VARCHAR(512) NOT NULL,
    status VARCHAR(24) NOT NULL,
    reviewed_by VARCHAR(64),
    review_note VARCHAR(512),
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);
CREATE INDEX idx_billing_refunds_account ON billing_refund_requests(account_id, created_at);

CREATE TABLE billing_tax_invoices (
    id VARCHAR(64) PRIMARY KEY,
    order_id VARCHAR(64) NOT NULL,
    account_id VARCHAR(64) NOT NULL,
    invoice_type VARCHAR(24) NOT NULL,
    title VARCHAR(200) NOT NULL,
    tax_id VARCHAR(64),
    company_address VARCHAR(512),
    contact_name VARCHAR(100),
    contact_phone VARCHAR(40),
    contact_email VARCHAR(254),
    amount_usd_micros BIGINT NOT NULL,
    status VARCHAR(24) NOT NULL,
    invoice_no VARCHAR(64),
    download_url VARCHAR(1024),
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);
CREATE INDEX idx_billing_invoices_order ON billing_tax_invoices(order_id, status);
CREATE INDEX idx_billing_invoices_account ON billing_tax_invoices(account_id, created_at);

CREATE TABLE billing_gift_cards (
    id VARCHAR(64) PRIMARY KEY,
    code_hash VARCHAR(128) NOT NULL UNIQUE,
    code_preview VARCHAR(32) NOT NULL,
    face_code VARCHAR(32) NOT NULL,
    amount_usd_micros BIGINT NOT NULL,
    purchaser_account_id VARCHAR(64),
    redeemed_by_account_id VARCHAR(64),
    sender_name VARCHAR(80),
    message VARCHAR(240),
    status VARCHAR(24) NOT NULL,
    redeemed_at BIGINT,
    expires_at BIGINT,
    created_at BIGINT NOT NULL
);

CREATE TABLE device_push_tokens (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    device_id VARCHAR(128) NOT NULL,
    platform VARCHAR(24) NOT NULL,
    provider VARCHAR(24) NOT NULL,
    token VARCHAR(512) NOT NULL,
    token_epoch BIGINT NOT NULL DEFAULT 1,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);
CREATE UNIQUE INDEX uk_push_token_device ON device_push_tokens(account_id, device_id, provider);

CREATE TABLE cloud_notifications (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    category VARCHAR(32) NOT NULL,
    title VARCHAR(200) NOT NULL,
    body TEXT NOT NULL,
    payload_json TEXT,
    target_device_id VARCHAR(128),
    read_flag BOOLEAN NOT NULL DEFAULT FALSE,
    pushed_count INT NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    read_at BIGINT
);
CREATE INDEX idx_notifications_account ON cloud_notifications(account_id, read_flag, created_at);
