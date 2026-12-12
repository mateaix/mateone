CREATE TABLE memory_edges (
    id VARCHAR(64) PRIMARY KEY,
    account_id VARCHAR(64) NOT NULL,
    source_memory_id VARCHAR(64) NOT NULL,
    target_memory_id VARCHAR(64) NOT NULL,
    relation VARCHAR(64) NOT NULL,
    weight DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    created_at BIGINT NOT NULL
);

CREATE INDEX idx_memory_edges_account_source ON memory_edges(account_id, source_memory_id);
