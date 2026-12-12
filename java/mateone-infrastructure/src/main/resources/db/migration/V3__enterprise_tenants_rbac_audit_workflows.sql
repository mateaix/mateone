CREATE TABLE tenants (
    id VARCHAR(64) PRIMARY KEY,
    slug VARCHAR(128) NOT NULL UNIQUE,
    name VARCHAR(128) NOT NULL,
    plan VARCHAR(32) NOT NULL DEFAULT 'team',
    status VARCHAR(32) NOT NULL DEFAULT 'active',
    created_by_account_id VARCHAR(64) NOT NULL,
    created_at BIGINT NOT NULL
);

CREATE TABLE workspace_members (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL,
    account_id VARCHAR(64) NOT NULL,
    role VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'active',
    created_at BIGINT NOT NULL,
    CONSTRAINT uq_workspace_member UNIQUE (tenant_id, account_id)
);

CREATE TABLE scoped_api_keys (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL,
    account_id VARCHAR(64) NOT NULL,
    name VARCHAR(128) NOT NULL,
    key_prefix VARCHAR(32) NOT NULL,
    key_hash VARCHAR(128) NOT NULL,
    scopes_json TEXT NOT NULL,
    revoked BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at BIGINT,
    created_at BIGINT NOT NULL
);

CREATE TABLE security_audit_logs (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64) NOT NULL,
    account_id VARCHAR(64) NOT NULL,
    action VARCHAR(128) NOT NULL,
    resource_type VARCHAR(64) NOT NULL,
    resource_id VARCHAR(128),
    outcome VARCHAR(32) NOT NULL,
    detail_json TEXT,
    prev_hash VARCHAR(128) NOT NULL,
    entry_hash VARCHAR(128) NOT NULL,
    created_at BIGINT NOT NULL
);

CREATE TABLE workflow_dags (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(64),
    account_id VARCHAR(64) NOT NULL,
    name VARCHAR(128) NOT NULL,
    description VARCHAR(512),
    definition_json TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'active',
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE workflow_runs (
    id VARCHAR(64) PRIMARY KEY,
    dag_id VARCHAR(64) NOT NULL,
    tenant_id VARCHAR(64),
    account_id VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL,
    node_states_json TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    finished_at BIGINT
);

CREATE INDEX idx_workspace_members_account ON workspace_members(account_id, tenant_id);
CREATE INDEX idx_scoped_api_keys_tenant ON scoped_api_keys(tenant_id, created_at);
CREATE INDEX idx_security_audit_tenant_created ON security_audit_logs(tenant_id, created_at);
CREATE INDEX idx_workflow_runs_dag ON workflow_runs(dag_id, created_at);
