CREATE TABLE subagent_runs (
    id VARCHAR(64) PRIMARY KEY,
    parent_session_id VARCHAR(64) NOT NULL,
    account_id VARCHAR(64) NOT NULL,
    role VARCHAR(64) NOT NULL,
    harness_kind VARCHAR(32) NOT NULL,
    model_id VARCHAR(128),
    prompt TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'running',
    summary TEXT,
    started_at BIGINT NOT NULL,
    completed_at BIGINT
);

CREATE TABLE subagent_transcript_entries (
    id VARCHAR(64) PRIMARY KEY,
    run_id VARCHAR(64) NOT NULL,
    seq INTEGER NOT NULL,
    role VARCHAR(32) NOT NULL,
    content TEXT NOT NULL,
    tool_name VARCHAR(128),
    created_at BIGINT NOT NULL
);

CREATE INDEX idx_subagent_runs_parent ON subagent_runs(parent_session_id, started_at);
CREATE INDEX idx_subagent_transcript_run_seq ON subagent_transcript_entries(run_id, seq);
