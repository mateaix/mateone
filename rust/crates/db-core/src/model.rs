use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DbEngine {
    #[default]
    Postgresql,
    Mysql,
    Mariadb,
    Tidb,
    Oceanbase,
    Polardb,
    Starrocks,
    Doris,
    Cockroachdb,
    Timescaledb,
    Opengauss,
    Kingbase,
    Sqlite,
    Duckdb,
    Mssql,
    Clickhouse,
    Redis,
    Valkey,
    Mongodb,
    Oracle,
    Dm8,
    Snowflake,
    Bigquery,
    Cassandra,
    Elasticsearch,
    Influxdb,
    Neo4j,
    Dynamodb,
    Generic,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DbWireFamily {
    PostgresWire,
    MysqlWire,
    SqliteFile,
    MssqlWire,
    ClickHouseHttp,
    RedisResp,
    MongoWire,
    ElasticsearchHttp,
    Unsupported,
}

impl DbEngine {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Postgresql => "postgresql",
            Self::Mysql => "mysql",
            Self::Mariadb => "mariadb",
            Self::Tidb => "tidb",
            Self::Oceanbase => "oceanbase",
            Self::Polardb => "polardb",
            Self::Starrocks => "starrocks",
            Self::Doris => "doris",
            Self::Cockroachdb => "cockroachdb",
            Self::Timescaledb => "timescaledb",
            Self::Opengauss => "opengauss",
            Self::Kingbase => "kingbase",
            Self::Sqlite => "sqlite",
            Self::Duckdb => "duckdb",
            Self::Mssql => "mssql",
            Self::Clickhouse => "clickhouse",
            Self::Redis => "redis",
            Self::Valkey => "valkey",
            Self::Mongodb => "mongodb",
            Self::Oracle => "oracle",
            Self::Dm8 => "dm8",
            Self::Snowflake => "snowflake",
            Self::Bigquery => "bigquery",
            Self::Cassandra => "cassandra",
            Self::Elasticsearch => "elasticsearch",
            Self::Influxdb => "influxdb",
            Self::Neo4j => "neo4j",
            Self::Dynamodb => "dynamodb",
            Self::Generic => "generic",
        }
    }

    pub fn display_name(&self) -> &'static str {
        match self {
            Self::Postgresql => "PostgreSQL",
            Self::Mysql => "MySQL",
            Self::Mariadb => "MariaDB",
            Self::Tidb => "TiDB",
            Self::Oceanbase => "OceanBase",
            Self::Polardb => "PolarDB",
            Self::Starrocks => "StarRocks",
            Self::Doris => "Apache Doris",
            Self::Cockroachdb => "CockroachDB",
            Self::Timescaledb => "TimescaleDB",
            Self::Opengauss => "openGauss",
            Self::Kingbase => "KingbaseES",
            Self::Sqlite => "SQLite",
            Self::Duckdb => "DuckDB",
            Self::Mssql => "SQL Server",
            Self::Clickhouse => "ClickHouse",
            Self::Redis => "Redis",
            Self::Valkey => "Valkey",
            Self::Mongodb => "MongoDB",
            Self::Oracle => "Oracle",
            Self::Dm8 => "DM8",
            Self::Snowflake => "Snowflake",
            Self::Bigquery => "BigQuery",
            Self::Cassandra => "Cassandra",
            Self::Elasticsearch => "Elasticsearch",
            Self::Influxdb => "InfluxDB",
            Self::Neo4j => "Neo4j",
            Self::Dynamodb => "DynamoDB",
            Self::Generic => "Database",
        }
    }

    pub fn wire_family(&self) -> DbWireFamily {
        match self {
            Self::Postgresql
            | Self::Cockroachdb
            | Self::Timescaledb
            | Self::Opengauss
            | Self::Kingbase => DbWireFamily::PostgresWire,
            Self::Mysql
            | Self::Mariadb
            | Self::Tidb
            | Self::Oceanbase
            | Self::Polardb
            | Self::Starrocks
            | Self::Doris => DbWireFamily::MysqlWire,
            Self::Sqlite => DbWireFamily::SqliteFile,
            Self::Mssql => DbWireFamily::MssqlWire,
            Self::Clickhouse => DbWireFamily::ClickHouseHttp,
            Self::Redis | Self::Valkey => DbWireFamily::RedisResp,
            Self::Mongodb => DbWireFamily::MongoWire,
            Self::Elasticsearch => DbWireFamily::ElasticsearchHttp,
            _ => DbWireFamily::Unsupported,
        }
    }

    pub fn default_port(&self) -> u16 {
        match self {
            Self::Postgresql | Self::Timescaledb | Self::Opengauss => 5432,
            Self::Cockroachdb => 26257,
            Self::Kingbase => 54321,
            Self::Mysql | Self::Mariadb | Self::Polardb => 3306,
            Self::Tidb => 4000,
            Self::Oceanbase => 2881,
            Self::Starrocks | Self::Doris => 9030,
            Self::Mssql => 1433,
            Self::Clickhouse => 8123,
            Self::Redis | Self::Valkey => 6379,
            Self::Mongodb => 27017,
            Self::Oracle => 1521,
            Self::Dm8 => 5236,
            Self::Cassandra => 9042,
            Self::Elasticsearch => 9200,
            Self::Influxdb => 8086,
            Self::Neo4j => 7687,
            Self::Sqlite | Self::Duckdb | Self::Snowflake | Self::Bigquery | Self::Dynamodb | Self::Generic => 0,
        }
    }

    pub fn is_file_based(&self) -> bool {
        matches!(self, Self::Sqlite | Self::Duckdb)
    }

    pub fn from_token(raw: &str) -> Option<Self> {
        let s = raw.trim().to_ascii_lowercase();
        match s.as_str() {
            "postgres" | "postgresql" | "pg" | "pgsql" | "supabase" | "neon" => Some(Self::Postgresql),
            "mysql" | "mysqld" => Some(Self::Mysql),
            "mariadb" => Some(Self::Mariadb),
            "tidb" => Some(Self::Tidb),
            "oceanbase" | "ob" => Some(Self::Oceanbase),
            "polardb" | "polar" => Some(Self::Polardb),
            "starrocks" => Some(Self::Starrocks),
            "doris" | "apachedoris" => Some(Self::Doris),
            "cockroach" | "cockroachdb" | "crdb" => Some(Self::Cockroachdb),
            "timescale" | "timescaledb" => Some(Self::Timescaledb),
            "opengauss" | "gaussdb" => Some(Self::Opengauss),
            "kingbase" | "kingbasees" => Some(Self::Kingbase),
            "sqlite" | "sqlite3" | "libsql" => Some(Self::Sqlite),
            "duckdb" => Some(Self::Duckdb),
            "mssql" | "sqlserver" | "microsoftsqlserver" => Some(Self::Mssql),
            "clickhouse" | "ch" => Some(Self::Clickhouse),
            "redis" | "rediss" => Some(Self::Redis),
            "valkey" => Some(Self::Valkey),
            "mongo" | "mongodb" | "mongodb+srv" => Some(Self::Mongodb),
            "oracle" | "oci" => Some(Self::Oracle),
            "dm" | "dm8" | "dameng" => Some(Self::Dm8),
            "snowflake" => Some(Self::Snowflake),
            "bigquery" | "bq" => Some(Self::Bigquery),
            "cassandra" => Some(Self::Cassandra),
            "elasticsearch" | "es" | "opensearch" => Some(Self::Elasticsearch),
            "influx" | "influxdb" => Some(Self::Influxdb),
            "neo4j" => Some(Self::Neo4j),
            "dynamodb" | "dynamo" => Some(Self::Dynamodb),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DbEnvironment {
    #[default]
    Dev,
    Staging,
    Prod,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DbSslMode {
    #[default]
    Disable,
    Prefer,
    Require,
    VerifyFull,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DbConnectionStatus {
    #[default]
    Unknown,
    Connected,
    Error,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbCapabilities {
    pub has_pg_stat_statements: bool,
    pub has_performance_schema: bool,
    pub has_sys_schema: bool,
    pub can_explain: bool,
    pub is_superuser_or_admin: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbFingerprint {
    pub server_version: String,
    pub variant: String,
    pub charset: Option<String>,
    pub timezone: Option<String>,
    pub is_read_only_replica: bool,
    pub capabilities: DbCapabilities,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbConnectionAsset {
    pub id: String,
    pub name: String,
    pub engine: DbEngine,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detected_variant: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detected_version: Option<String>,
    #[serde(default)]
    pub environment: DbEnvironment,
    #[serde(default = "default_true")]
    pub read_only_lock: bool,
    #[serde(default)]
    pub host: String,
    #[serde(default)]
    pub port: u16,
    #[serde(default)]
    pub database: String,
    #[serde(default)]
    pub username: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    #[serde(default)]
    pub ssl_mode: DbSslMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ssh_host_id: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default = "default_true")]
    pub mask_sensitive_columns: bool,
    #[serde(default = "default_max_rows")]
    pub max_rows: u32,
    #[serde(default = "default_timeout_secs")]
    pub timeout_secs: u64,
    #[serde(default)]
    pub has_password_secret: bool,
    #[serde(default)]
    pub status: DbConnectionStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_latency_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fingerprint: Option<DbFingerprint>,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub notes: String,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertDbConnectionRequest {
    #[serde(default)]
    pub id: Option<String>,
    pub name: String,
    pub engine: DbEngine,
    #[serde(default)]
    pub environment: DbEnvironment,
    #[serde(default)]
    pub read_only_lock: Option<bool>,
    #[serde(default)]
    pub host: String,
    #[serde(default)]
    pub port: u16,
    #[serde(default)]
    pub database: String,
    #[serde(default)]
    pub username: String,
    /// Write-only secret; stored in OS Keyring / AES-GCM vault, never returned.
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub clear_password: bool,
    #[serde(default)]
    pub file_path: Option<String>,
    #[serde(default)]
    pub ssl_mode: DbSslMode,
    #[serde(default)]
    pub ssh_host_id: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub mask_sensitive_columns: Option<bool>,
    #[serde(default)]
    pub max_rows: Option<u32>,
    #[serde(default)]
    pub timeout_secs: Option<u64>,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SchemaOverview {
    pub schemas: Vec<String>,
    pub default_schema: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableSummary {
    pub schema: String,
    pub name: String,
    pub table_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub estimated_rows: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size_bytes: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ColumnInfo {
    pub name: String,
    pub data_type: String,
    pub nullable: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_value: Option<String>,
    pub is_primary_key: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexInfo {
    pub name: String,
    pub columns: Vec<String>,
    pub unique: bool,
    pub primary: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub index_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForeignKeyInfo {
    pub name: String,
    pub column: String,
    pub ref_table: String,
    pub ref_column: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableDetail {
    pub schema: String,
    pub name: String,
    pub columns: Vec<ColumnInfo>,
    pub primary_key: Vec<String>,
    pub indexes: Vec<IndexInfo>,
    pub foreign_keys: Vec<ForeignKeyInfo>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ddl: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub estimated_rows: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size_bytes: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryResult {
    pub columns: Vec<String>,
    pub column_types: Vec<String>,
    pub rows: Vec<Vec<Value>>,
    pub row_count: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub affected_rows: Option<u64>,
    pub elapsed_ms: u64,
    pub truncated: bool,
    #[serde(default)]
    pub limit_injected: bool,
    #[serde(default)]
    pub masked_columns: Vec<String>,
    pub executed_sql: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExplainResult {
    pub sql: String,
    pub plan_text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plan_json: Option<Value>,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredDataSource {
    pub id: String,
    pub engine: DbEngine,
    pub name: String,
    pub source: String,
    pub source_detail: String,
    pub host: String,
    pub port: u16,
    pub database: String,
    pub username: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    pub ssl_mode: DbSslMode,
    pub has_secret: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub secret_preview: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detected_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detected_variant: Option<String>,
    pub confidence: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbConnectionTestResult {
    pub ok: bool,
    pub latency_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detected_variant: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detected_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fingerprint: Option<DbFingerprint>,
}

fn default_true() -> bool {
    true
}

fn default_max_rows() -> u32 {
    200
}

fn default_timeout_secs() -> u64 {
    15
}
