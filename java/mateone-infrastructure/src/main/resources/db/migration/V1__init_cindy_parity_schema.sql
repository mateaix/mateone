-- MateOne V1 Schema: 1:1 Cindy Parity + Multi-Language (en primary) & Dark Mode Preferences
-- Compatible with H2 (MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE) and PostgreSQL 15+

CREATE TABLE accounts (
    id VARCHAR(64) PRIMARY KEY,
    username VARCHAR(128) NOT NULL UNIQUE,
    email VARCHAR(255) UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    display_name VARCHAR(128) NOT NULL,
    region VARCHAR(32) NOT NULL DEFAULT 'global',
    locale VARCHAR(16) NOT NULL DEFAULT 'en',
    theme_mode VARCHAR(16) NOT NULL DEFAULT 'dark',
    theme_id VARCHAR(64) NOT NULL DEFAULT 'mateone-dark',
    skip_login_local BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(32) NOT NULL DEFAULT 'active',
    role VARCHAR(32) NOT NULL DEFAULT 'user',
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE user_appearance_settings (
    account_id VARCHAR(64) PRIMARY KEY,
    locale VARCHAR(16) NOT NULL DEFAULT 'en',
    theme_mode VARCHAR(16) NOT NULL DEFAULT 'dark',
    theme_id VARCHAR(64) NOT NULL DEFAULT 'mateone-dark',
    custom_tokens_json TEXT,
    updated_at BIGINT NOT NULL,
    CONSTRAINT fk_appearance_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE TABLE devices (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    device_name VARCHAR(128) NOT NULL,
    platform VARCHAR(32) NOT NULL,
    app_version VARCHAR(32) NOT NULL,
    device_info_json TEXT,
    remote_control_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    remote_desktop_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    online BOOLEAN NOT NULL DEFAULT FALSE,
    busy BOOLEAN NOT NULL DEFAULT FALSE,
    last_seen_at BIGINT NOT NULL,
    pairing_token VARCHAR(128),
    created_at BIGINT NOT NULL,
    CONSTRAINT fk_devices_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);
CREATE INDEX idx_devices_account ON devices(account_id);

CREATE TABLE sessions (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    device_id VARCHAR(64),
    title VARCHAR(255) NOT NULL,
    harness_kind VARCHAR(32) NOT NULL DEFAULT 'pi',
    model_id VARCHAR(128),
    provider_id VARCHAR(64),
    working_dir VARCHAR(1024),
    project_dir VARCHAR(1024),
    worktree_path VARCHAR(1024),
    status VARCHAR(32) NOT NULL DEFAULT 'active',
    source VARCHAR(32) NOT NULL DEFAULT 'desktop',
    companion_bot_id VARCHAR(64),
    pinned_at VARCHAR(64),
    snoozed_until VARCHAR(64),
    snoozed_at VARCHAR(64),
    user_send_at VARCHAR(64),
    last_activity_at VARCHAR(64),
    inbox_handled_at VARCHAR(64),
    im_inbox_bound BOOLEAN NOT NULL DEFAULT FALSE,
    waiting_for_input BOOLEAN NOT NULL DEFAULT FALSE,
    unread BOOLEAN NOT NULL DEFAULT FALSE,
    running BOOLEAN NOT NULL DEFAULT FALSE,
    quiet_run BOOLEAN NOT NULL DEFAULT FALSE,
    following BOOLEAN NOT NULL DEFAULT FALSE,
    project_muted BOOLEAN NOT NULL DEFAULT FALSE,
    turn_inbox_policy VARCHAR(16),
    context_window_used BIGINT NOT NULL DEFAULT 0,
    context_window_limit BIGINT NOT NULL DEFAULT 200000,
    metadata_json TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    CONSTRAINT fk_sessions_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);
CREATE INDEX idx_sessions_account_status ON sessions(account_id, status);

CREATE TABLE messages (
    id VARCHAR(64) PRIMARY KEY,
    session_id VARCHAR(64) NOT NULL,
    seq INT NOT NULL,
    role VARCHAR(32) NOT NULL,
    harness_kind VARCHAR(32),
    sender_id VARCHAR(128),
    sender_name VARCHAR(128),
    content_text TEXT,
    blocks_json TEXT,
    tool_calls_json TEXT,
    usage_json TEXT,
    pr_refs_json TEXT,
    created_at BIGINT NOT NULL,
    CONSTRAINT fk_messages_session FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);
CREATE INDEX idx_messages_session_seq ON messages(session_id, seq);

CREATE TABLE agent_handoffs (
    id VARCHAR(64) PRIMARY KEY,
    session_id VARCHAR(64) NOT NULL,
    from_harness VARCHAR(32) NOT NULL,
    to_harness VARCHAR(32) NOT NULL,
    summary_text TEXT NOT NULL,
    context_snapshot_json TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'completed',
    created_at BIGINT NOT NULL,
    CONSTRAINT fk_handoffs_session FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE TABLE task_tags (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    name VARCHAR(64) NOT NULL,
    color VARCHAR(32) NOT NULL,
    created_at BIGINT NOT NULL
);

CREATE TABLE session_task_tags (
    session_id VARCHAR(64) NOT NULL,
    tag_id VARCHAR(64) NOT NULL,
    PRIMARY KEY (session_id, tag_id)
);

CREATE TABLE bot_profiles (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    name VARCHAR(128) NOT NULL,
    avatar_json TEXT,
    role_prompt TEXT,
    system_instructions TEXT,
    default_harness VARCHAR(32) NOT NULL DEFAULT 'pi',
    default_model VARCHAR(128),
    skills_json TEXT,
    tools_json TEXT,
    version INT NOT NULL DEFAULT 1,
    is_cloud BOOLEAN NOT NULL DEFAULT FALSE,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE bot_groups (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    name VARCHAR(128) NOT NULL,
    description TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE bot_group_members (
    group_id VARCHAR(64) NOT NULL,
    bot_id VARCHAR(64) NOT NULL,
    role VARCHAR(32) NOT NULL DEFAULT 'member',
    joined_at BIGINT NOT NULL,
    PRIMARY KEY (group_id, bot_id)
);

CREATE TABLE bot_group_messages (
    id VARCHAR(64) PRIMARY KEY,
    group_id VARCHAR(64) NOT NULL,
    thread_root_id VARCHAR(64),
    sender_type VARCHAR(32) NOT NULL,
    sender_id VARCHAR(64) NOT NULL,
    content_text TEXT NOT NULL,
    metadata_json TEXT,
    created_at BIGINT NOT NULL
);

CREATE TABLE bot_group_plans (
    id VARCHAR(64) PRIMARY KEY,
    group_id VARCHAR(64) NOT NULL,
    title VARCHAR(255) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'active',
    created_at BIGINT NOT NULL
);

CREATE TABLE bot_group_plan_steps (
    id VARCHAR(64) PRIMARY KEY,
    plan_id VARCHAR(64) NOT NULL,
    step_order INT NOT NULL,
    description TEXT NOT NULL,
    assignee_bot_id VARCHAR(64),
    status VARCHAR(32) NOT NULL DEFAULT 'pending'
);

CREATE TABLE orca_teams (
    id VARCHAR(64) PRIMARY KEY,
    session_id VARCHAR(64) NOT NULL,
    account_id VARCHAR(64) NOT NULL,
    title VARCHAR(255) NOT NULL,
    lead_harness VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'active',
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE orca_workers (
    id VARCHAR(64) PRIMARY KEY,
    team_id VARCHAR(64) NOT NULL,
    name VARCHAR(64) NOT NULL,
    role VARCHAR(32) NOT NULL,
    harness_kind VARCHAR(32) NOT NULL,
    model_id VARCHAR(128),
    worktree_path VARCHAR(1024),
    host_device_id VARCHAR(64),
    status VARCHAR(32) NOT NULL DEFAULT 'waiting',
    attention_ack_at BIGINT,
    last_report_text TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE orca_saved_teams (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    name VARCHAR(128) NOT NULL,
    topology_json TEXT NOT NULL,
    created_at BIGINT NOT NULL
);

CREATE TABLE review_start_receipts (
    id VARCHAR(64) PRIMARY KEY,
    session_id VARCHAR(64) NOT NULL,
    reviewer_worker_id VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL,
    created_at BIGINT NOT NULL
);

CREATE TABLE custom_providers (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    name VARCHAR(128) NOT NULL,
    protocol_type VARCHAR(32) NOT NULL,
    base_url VARCHAR(512) NOT NULL,
    api_key_encrypted TEXT NOT NULL,
    models_json TEXT NOT NULL,
    share_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    CONSTRAINT fk_custom_providers_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);
CREATE INDEX idx_custom_providers_account ON custom_providers(account_id);

CREATE TABLE subscription_accounts (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    provider_type VARCHAR(64) NOT NULL,
    label VARCHAR(128) NOT NULL,
    credentials_encrypted TEXT NOT NULL,
    plan_tier VARCHAR(64) NOT NULL DEFAULT 'pro',
    quota_remaining_pct INT NOT NULL DEFAULT 100,
    cooldown_until BIGINT NOT NULL DEFAULT 0,
    priority INT NOT NULL DEFAULT 100,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    CONSTRAINT fk_subscriptions_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);
CREATE INDEX idx_subscriptions_account ON subscription_accounts(account_id);

CREATE TABLE model_favorites (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    provider_id VARCHAR(64) NOT NULL,
    model_id VARCHAR(128) NOT NULL,
    created_at BIGINT NOT NULL,
    CONSTRAINT uq_model_fav UNIQUE (account_id, provider_id, model_id)
);

CREATE TABLE daily_model_usage (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    usage_date VARCHAR(16) NOT NULL,
    provider_id VARCHAR(64) NOT NULL,
    model_id VARCHAR(128) NOT NULL,
    harness_kind VARCHAR(32) NOT NULL,
    input_tokens BIGINT NOT NULL DEFAULT 0,
    output_tokens BIGINT NOT NULL DEFAULT 0,
    cache_read_tokens BIGINT NOT NULL DEFAULT 0,
    cache_write_tokens BIGINT NOT NULL DEFAULT 0,
    cost_usd_micros BIGINT NOT NULL DEFAULT 0,
    request_count BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX idx_daily_usage_account_date ON daily_model_usage(account_id, usage_date);

CREATE TABLE schedules (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    name VARCHAR(128) NOT NULL,
    cron_expr VARCHAR(128) NOT NULL,
    agent_kind VARCHAR(32) NOT NULL DEFAULT 'pi',
    execution_mode VARCHAR(32) NOT NULL DEFAULT 'agent',
    workspace_kind VARCHAR(32) NOT NULL DEFAULT 'project',
    working_dir VARCHAR(1024),
    prompt_or_command TEXT NOT NULL,
    notify_config_json TEXT,
    webhook_token VARCHAR(128),
    status VARCHAR(32) NOT NULL DEFAULT 'active',
    next_run_at BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE schedule_runs (
    id VARCHAR(64) PRIMARY KEY,
    schedule_id VARCHAR(64) NOT NULL,
    fire_source VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL,
    phase VARCHAR(32) NOT NULL,
    output_summary TEXT,
    started_at BIGINT NOT NULL,
    finished_at BIGINT
);

CREATE TABLE session_goals (
    id VARCHAR(64) PRIMARY KEY,
    session_id VARCHAR(64) NOT NULL,
    account_id VARCHAR(64) NOT NULL,
    title VARCHAR(255) NOT NULL,
    objective TEXT NOT NULL,
    acceptance_criteria TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'active',
    progress_pct INT NOT NULL DEFAULT 0,
    verdict_json TEXT,
    checkpoints_json TEXT,
    next_check_at BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE memory_entries (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    scope VARCHAR(32) NOT NULL,
    scope_id VARCHAR(128),
    title VARCHAR(255) NOT NULL,
    content TEXT NOT NULL,
    tags_json TEXT,
    importance INT NOT NULL DEFAULT 5,
    embedding_json TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);
CREATE INDEX idx_memory_account_scope ON memory_entries(account_id, scope);

CREATE TABLE im_bindings (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    platform VARCHAR(32) NOT NULL,
    external_channel_id VARCHAR(128) NOT NULL,
    session_id VARCHAR(64),
    bot_id VARCHAR(64),
    credentials_encrypted TEXT,
    sync_cursor VARCHAR(255),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE im_messages (
    id VARCHAR(64) PRIMARY KEY,
    binding_id VARCHAR(64) NOT NULL,
    direction VARCHAR(16) NOT NULL,
    external_message_id VARCHAR(128),
    sender_id VARCHAR(128),
    content_text TEXT NOT NULL,
    attachments_json TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'delivered',
    created_at BIGINT NOT NULL
);

CREATE TABLE session_pr_refs (
    id VARCHAR(64) PRIMARY KEY,
    session_id VARCHAR(64) NOT NULL,
    provider VARCHAR(32) NOT NULL,
    repo_slug VARCHAR(255) NOT NULL,
    pr_number BIGINT NOT NULL,
    pr_url VARCHAR(512) NOT NULL,
    state VARCHAR(32) NOT NULL,
    ci_status VARCHAR(32),
    mergeable BOOLEAN,
    last_checked_at BIGINT NOT NULL
);

CREATE TABLE github_observations (
    id VARCHAR(64) PRIMARY KEY,
    pr_ref_id VARCHAR(64) NOT NULL,
    observation_type VARCHAR(64) NOT NULL,
    payload_json TEXT NOT NULL,
    resolved BOOLEAN NOT NULL DEFAULT FALSE,
    created_at BIGINT NOT NULL
);

CREATE TABLE auto_review_projections (
    id VARCHAR(64) PRIMARY KEY,
    session_id VARCHAR(64) NOT NULL,
    pr_ref_id VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL,
    summary TEXT,
    updated_at BIGINT NOT NULL
);

CREATE TABLE skills (
    id VARCHAR(64) PRIMARY KEY,
    slug VARCHAR(128) NOT NULL UNIQUE,
    name VARCHAR(128) NOT NULL,
    summary VARCHAR(512) NOT NULL,
    content_markdown TEXT NOT NULL,
    tags_json TEXT,
    author VARCHAR(128) NOT NULL,
    downloads BIGINT NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL
);

CREATE TABLE plugins (
    id VARCHAR(64) PRIMARY KEY,
    plugin_id VARCHAR(64) NOT NULL UNIQUE,
    name VARCHAR(128) NOT NULL,
    version VARCHAR(32) NOT NULL,
    schema_version INT NOT NULL DEFAULT 3,
    manifest_json TEXT NOT NULL,
    installed_by_account_id VARCHAR(64),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at BIGINT NOT NULL
);

CREATE TABLE custom_mcp_servers (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    name VARCHAR(128) NOT NULL,
    transport VARCHAR(32) NOT NULL,
    endpoint_or_command VARCHAR(512) NOT NULL,
    env_encrypted TEXT,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at BIGINT NOT NULL
);

CREATE TABLE ghost_cards (
    id VARCHAR(64) PRIMARY KEY,
    session_id VARCHAR(64) NOT NULL,
    plugin_id VARCHAR(64) NOT NULL,
    card_json TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'active',
    created_at BIGINT NOT NULL
);

CREATE TABLE mcp_app_view_states (
    id VARCHAR(64) PRIMARY KEY,
    session_id VARCHAR(64) NOT NULL,
    plugin_id VARCHAR(64) NOT NULL,
    view_key VARCHAR(128) NOT NULL,
    state_json TEXT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE ssh_hosts (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    alias VARCHAR(128) NOT NULL,
    hostname VARCHAR(255) NOT NULL,
    port INT NOT NULL DEFAULT 22,
    username VARCHAR(128) NOT NULL,
    auth_method VARCHAR(32) NOT NULL DEFAULT 'key',
    credentials_encrypted TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'disconnected',
    last_connected_at BIGINT,
    created_at BIGINT NOT NULL
);

CREATE TABLE cloud_computers (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    name VARCHAR(128) NOT NULL,
    region VARCHAR(64) NOT NULL,
    spec VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'stopped',
    endpoint_url VARCHAR(512),
    created_at BIGINT NOT NULL
);

CREATE TABLE media_blobs (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    mime_type VARCHAR(128) NOT NULL,
    byte_size BIGINT NOT NULL,
    storage_path VARCHAR(1024) NOT NULL,
    created_at BIGINT NOT NULL
);

CREATE TABLE session_shares (
    id VARCHAR(64) PRIMARY KEY,
    session_id VARCHAR(64) NOT NULL,
    owner_account_id VARCHAR(64) NOT NULL,
    share_token VARCHAR(128) NOT NULL UNIQUE,
    visibility VARCHAR(32) NOT NULL DEFAULT 'link',
    expires_at BIGINT,
    created_at BIGINT NOT NULL
);
