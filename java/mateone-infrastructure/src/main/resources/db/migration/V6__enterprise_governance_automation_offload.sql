CREATE TABLE enterprise_governance_policies (
    tenant_id VARCHAR(64) PRIMARY KEY,
    organization_name VARCHAR(128) NOT NULL,
    policy_version INT NOT NULL DEFAULT 1,
    autopilot_json TEXT NOT NULL,
    dlp_json TEXT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE enterprise_shared_memories (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL,
    scope_id VARCHAR(128) NOT NULL,
    category VARCHAR(64) NOT NULL,
    title VARCHAR(200) NOT NULL,
    content TEXT NOT NULL,
    tags_json TEXT NOT NULL,
    importance INT NOT NULL DEFAULT 8,
    pinned BOOLEAN NOT NULL DEFAULT TRUE,
    author_name VARCHAR(128) NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE enterprise_pipeline_runs (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL,
    pipeline_id VARCHAR(64) NOT NULL,
    pipeline_name VARCHAR(200) NOT NULL,
    event_source VARCHAR(128) NOT NULL,
    summary TEXT NOT NULL,
    status VARCHAR(64) NOT NULL,
    risk_level VARCHAR(32) NOT NULL,
    approval_id VARCHAR(64),
    output_preview TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE enterprise_approval_cards (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL,
    title VARCHAR(200) NOT NULL,
    summary TEXT NOT NULL,
    channel VARCHAR(64) NOT NULL,
    risk_level VARCHAR(32) NOT NULL,
    requested_by VARCHAR(128) NOT NULL,
    pipeline_run_id VARCHAR(64),
    command_preview TEXT,
    status VARCHAR(32) NOT NULL,
    decided_by VARCHAR(128),
    decision_note TEXT,
    created_at BIGINT NOT NULL,
    decided_at BIGINT
);

CREATE TABLE enterprise_offload_jobs (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL,
    title VARCHAR(200) NOT NULL,
    target_type VARCHAR(64) NOT NULL,
    target_id VARCHAR(160) NOT NULL,
    target_label VARCHAR(160) NOT NULL,
    command_or_prompt TEXT NOT NULL,
    status VARCHAR(32) NOT NULL,
    progress_pct INT NOT NULL,
    stdout_preview TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX idx_ent_shared_memories_tenant ON enterprise_shared_memories(tenant_id, updated_at);
CREATE INDEX idx_ent_pipeline_runs_tenant ON enterprise_pipeline_runs(tenant_id, created_at);
CREATE INDEX idx_ent_approval_cards_tenant ON enterprise_approval_cards(tenant_id, created_at);
CREATE INDEX idx_ent_offload_jobs_tenant ON enterprise_offload_jobs(tenant_id, created_at);
