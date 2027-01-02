CREATE TABLE im_account_defaults (
    account_id VARCHAR(64) PRIMARY KEY,
    default_bot_id VARCHAR(64),
    default_working_dir TEXT,
    group_policy VARCHAR(32) NOT NULL DEFAULT 'mention_only',
    auto_chunk BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at BIGINT NOT NULL
);
