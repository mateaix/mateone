import type { DbEngineId } from './icons/dbIcons';

export function formatRowCount(n?: number | null): string {
  if (n === null || n === undefined || !Number.isFinite(n) || n < 0) return '—';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

export function formatBytes(bytes?: number | null): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes >= 1_073_741_824) return `${(bytes / 1_073_741_824).toFixed(1)} GB`;
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${Math.round(bytes)} B`;
}

export interface BrowseQueryOptions {
  limit: number;
  offset: number;
  whereClause?: string;
  sortCol?: string;
  sortDir?: 'ASC' | 'DESC';
}

function quoteIdent(ident: string, quote: '"' | '`' | '['): string {
  if (quote === '[') return `[${ident.replace(/\]/g, ']]')}]`;
  const escaped = quote === '"' ? ident.replace(/"/g, '""') : ident.replace(/`/g, '``');
  return `${quote}${escaped}${quote}`;
}

export function buildBrowseTableQuery(
  engine: DbEngineId,
  schema: string,
  table: string,
  opts: BrowseQueryOptions,
): string {
  const limit = Math.max(1, Math.min(500, Math.floor(opts.limit)));
  const offset = Math.max(0, Math.floor(opts.offset));
  const where = opts.whereClause?.trim() ?? '';
  const sortCol = opts.sortCol?.trim() ?? '';
  const sortDir = opts.sortDir === 'DESC' ? 'DESC' : 'ASC';

  if (engine === 'mongodb') {
    let filterObj: Record<string, unknown> = {};
    if (where.startsWith('{')) {
      try {
        filterObj = JSON.parse(where) as Record<string, unknown>;
      } catch {
        filterObj = {};
      }
    }
    return JSON.stringify({ collection: table, filter: filterObj, limit }, null, 2);
  }

  if (engine === 'elasticsearch') {
    let queryObj: Record<string, unknown> = { match_all: {} };
    if (where.startsWith('{')) {
      try {
        queryObj = JSON.parse(where) as Record<string, unknown>;
      } catch {
        queryObj = { match_all: {} };
      }
    } else if (where) {
      queryObj = { query_string: { query: where } };
    }
    return JSON.stringify({ index: table, query: queryObj, size: limit, from: offset }, null, 2);
  }

  if (engine === 'redis' || engine === 'valkey') {
    if (table.endsWith('*')) {
      return `SCAN 0 MATCH ${table} COUNT ${limit}`;
    }
    return `GET ${table}`;
  }

  if (engine === 'mssql') {
    const qTable = schema
      ? `${quoteIdent(schema, '[')}.${quoteIdent(table, '[')}`
      : quoteIdent(table, '[');
    const whereSql = where ? ` WHERE ${where}` : '';
    if (offset > 0 || sortCol) {
      const orderCol = sortCol ? quoteIdent(sortCol, '[') : '(SELECT NULL)';
      return `SELECT * FROM ${qTable}${whereSql} ORDER BY ${orderCol} ${sortDir} OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY;`;
    }
    return `SELECT TOP ${limit} * FROM ${qTable}${whereSql};`;
  }

  const isMysqlFamily =
    engine === 'mysql' ||
    engine === 'mariadb' ||
    engine === 'tidb' ||
    engine === 'oceanbase' ||
    engine === 'polardb' ||
    engine === 'starrocks' ||
    engine === 'doris' ||
    engine === 'clickhouse';
  const quote: '"' | '`' = isMysqlFamily ? '`' : '"';
  const qTable =
    schema && engine !== 'sqlite'
      ? `${quoteIdent(schema, quote)}.${quoteIdent(table, quote)}`
      : quoteIdent(table, quote);
  const whereSql = where ? `\nWHERE ${where}` : '';
  const orderSql = sortCol ? `\nORDER BY ${quoteIdent(sortCol, quote)} ${sortDir}` : '';
  const offsetSql = offset > 0 ? ` OFFSET ${offset}` : '';
  return `SELECT *\nFROM ${qTable}${whereSql}${orderSql}\nLIMIT ${limit}${offsetSql};`;
}

export function escapeSqlLiteral(value: string): string {
  return value.replace(/'/g, "''");
}

function isMysqlFamilyEngine(engine: DbEngineId): boolean {
  return (
    engine === 'mysql' ||
    engine === 'mariadb' ||
    engine === 'tidb' ||
    engine === 'oceanbase' ||
    engine === 'polardb' ||
    engine === 'starrocks' ||
    engine === 'doris'
  );
}

function getEngineQuote(engine: DbEngineId): '"' | '`' | '[' {
  if (engine === 'mssql') return '[';
  if (isMysqlFamilyEngine(engine) || engine === 'clickhouse') return '`';
  return '"';
}

function formatQualifiedTable(engine: DbEngineId, schema: string, table: string): string {
  const quote = getEngineQuote(engine);
  return schema && engine !== 'sqlite'
    ? `${quoteIdent(schema, quote)}.${quoteIdent(table, quote)}`
    : quoteIdent(table, quote);
}

export function buildStructureTableQuery(
  engine: DbEngineId,
  schema: string,
  table: string,
): string {
  const escapedSchema = escapeSqlLiteral(schema);
  const escapedTable = escapeSqlLiteral(table);

  if (
    engine === 'postgresql' ||
    engine === 'cockroachdb' ||
    engine === 'kingbase' ||
    engine === 'opengauss' ||
    engine === 'timescaledb'
  ) {
    const pgSchema = escapedSchema || 'public';
    return [
      'SELECT',
      '  ordinal_position AS "#",',
      '  column_name AS "字段名",',
      '  data_type AS "类型",',
      '  is_nullable AS "可空",',
      '  column_default AS "默认值"',
      'FROM information_schema.columns',
      `WHERE table_schema = '${pgSchema}'`,
      `  AND table_name = '${escapedTable}'`,
      'ORDER BY ordinal_position;',
    ].join('\n');
  }

  if (isMysqlFamilyEngine(engine)) {
    const schemaExpr = schema ? `'${escapedSchema}'` : 'DATABASE()';
    return [
      'SELECT',
      '  ORDINAL_POSITION AS `#`,',
      '  COLUMN_NAME AS `字段名`,',
      '  COLUMN_TYPE AS `类型`,',
      '  IS_NULLABLE AS `可空`,',
      '  COLUMN_KEY AS `键`,',
      '  COLUMN_DEFAULT AS `默认值`,',
      '  COLUMN_COMMENT AS `备注`',
      'FROM information_schema.COLUMNS',
      `WHERE TABLE_SCHEMA = ${schemaExpr}`,
      `  AND TABLE_NAME = '${escapedTable}'`,
      'ORDER BY ORDINAL_POSITION;',
    ].join('\n');
  }

  if (engine === 'sqlite') {
    return `PRAGMA table_info("${table.replace(/"/g, '""')}");`;
  }

  if (engine === 'duckdb') {
    return [
      'SELECT column_name, data_type, is_nullable, column_default',
      'FROM information_schema.columns',
      `WHERE table_name = '${escapedTable}'`,
      'ORDER BY ordinal_position;',
    ].join('\n');
  }

  if (engine === 'clickhouse') {
    const dbCond = schema ? `database = '${escapedSchema}' AND ` : '';
    return [
      'SELECT name, type, default_kind, default_expression, comment',
      'FROM system.columns',
      `WHERE ${dbCond}table = '${escapedTable}'`,
      'ORDER BY position;',
    ].join('\n');
  }

  if (engine === 'mssql') {
    const schemaCond = schema ? `TABLE_SCHEMA = '${escapedSchema}' AND ` : '';
    return [
      'SELECT ORDINAL_POSITION, COLUMN_NAME, DATA_TYPE, IS_NULLABLE, COLUMN_DEFAULT',
      'FROM INFORMATION_SCHEMA.COLUMNS',
      `WHERE ${schemaCond}TABLE_NAME = '${escapedTable}'`,
      'ORDER BY ORDINAL_POSITION;',
    ].join('\n');
  }

  if (engine === 'oracle' || engine === 'dm8') {
    return [
      'SELECT COLUMN_ID, COLUMN_NAME, DATA_TYPE, NULLABLE, DATA_DEFAULT',
      'FROM USER_TAB_COLUMNS',
      `WHERE TABLE_NAME = '${escapedTable.toUpperCase()}'`,
      'ORDER BY COLUMN_ID;',
    ].join('\n');
  }

  if (engine === 'mongodb') {
    return JSON.stringify({ collection: table, filter: {}, limit: 5 }, null, 2);
  }

  if (engine === 'elasticsearch') {
    return JSON.stringify(
      { index: table, query: { match_all: {} }, size: 5, from: 0 },
      null,
      2,
    );
  }

  if (engine === 'redis' || engine === 'valkey') {
    return table.endsWith('*') ? `SCAN 0 MATCH ${table} COUNT 20` : `TYPE ${table}`;
  }

  return [
    'SELECT ordinal_position, column_name, data_type, is_nullable, column_default',
    'FROM information_schema.columns',
    `WHERE table_name = '${escapedTable}'`,
    'ORDER BY ordinal_position;',
  ].join('\n');
}

export function buildCountTableQuery(
  engine: DbEngineId,
  schema: string,
  table: string,
): string {
  if (engine === 'mongodb') {
    return JSON.stringify({ collection: table, filter: {}, limit: 100 }, null, 2);
  }
  if (engine === 'elasticsearch') {
    return JSON.stringify(
      { index: table, query: { match_all: {} }, size: 0, from: 0 },
      null,
      2,
    );
  }
  if (engine === 'redis' || engine === 'valkey') {
    return 'DBSIZE';
  }
  const qTable = formatQualifiedTable(engine, schema, table);
  return `SELECT COUNT(*) AS total_rows\nFROM ${qTable};`;
}

export type SqlRefineAction = 'expand-columns' | 'add-where' | 'add-order-by' | 'set-limit-200';

export interface SqlRefineContext {
  engine: DbEngineId;
  schema?: string;
  table?: string;
  columns?: Array<{ name: string; isPrimaryKey?: boolean }>;
}

function insertClauseBefore(
  sql: string,
  clause: string,
  anchorRegex: RegExp,
): string {
  const m = anchorRegex.exec(sql);
  if (m && m.index !== undefined) {
    const before = sql.slice(0, m.index).trimEnd();
    const after = sql.slice(m.index);
    return `${before}${clause}\n${after}`;
  }
  return `${sql.trimEnd()}${clause}`;
}

export function refineSqlDraft(
  sql: string,
  action: SqlRefineAction,
  ctx: SqlRefineContext,
): string {
  const { engine, columns = [] } = ctx;
  const isDocOrKv =
    engine === 'mongodb' ||
    engine === 'elasticsearch' ||
    engine === 'redis' ||
    engine === 'valkey';

  if (isDocOrKv) {
    if (action === 'set-limit-200' && (engine === 'mongodb' || engine === 'elasticsearch')) {
      try {
        const parsed = JSON.parse(sql) as Record<string, unknown>;
        if (engine === 'mongodb') parsed.limit = 200;
        else parsed.size = 200;
        return JSON.stringify(parsed, null, 2);
      } catch {
        return sql;
      }
    }
    return sql;
  }

  const quote = getEngineQuote(engine);
  const trimmed = sql.trim();
  const hasSemi = trimmed.endsWith(';');
  const body = hasSemi ? trimmed.slice(0, -1).trimEnd() : trimmed;
  const suffix = hasSemi ? ';' : '';

  if (action === 'expand-columns') {
    if (columns.length === 0 || !/\bSELECT\s+\*/i.test(body)) {
      return sql;
    }
    const colList = columns.map((c) => `  ${quoteIdent(c.name, quote)}`).join(',\n');
    return `${body.replace(/\bSELECT\s+\*/i, `SELECT\n${colList}`)}${suffix}`;
  }

  if (action === 'add-where') {
    const pickCol = columns.find((c) => !c.isPrimaryKey)?.name ?? columns[0]?.name ?? 'id';
    const quotedCol = quoteIdent(pickCol, quote);
    if (/\bWHERE\b/i.test(body)) {
      const next = insertClauseBefore(
        body,
        `\n  AND ${quotedCol} = ''`,
        /\b(?:GROUP\s+BY|ORDER\s+BY|LIMIT|OFFSET)\b/i,
      );
      return `${next}${suffix}`;
    }
    const next = insertClauseBefore(
      body,
      `\nWHERE ${quotedCol} = ''`,
      /\b(?:GROUP\s+BY|ORDER\s+BY|LIMIT|OFFSET)\b/i,
    );
    return `${next}${suffix}`;
  }

  if (action === 'add-order-by') {
    if (/\bORDER\s+BY\b/i.test(body)) {
      if (/\bORDER\s+BY\b[^\n;]*\bDESC\b/i.test(body)) {
        return `${body.replace(/(\bORDER\s+BY\b[^\n;]*?)\bDESC\b/i, '$1ASC')}${suffix}`;
      }
      if (/\bORDER\s+BY\b[^\n;]*\bASC\b/i.test(body)) {
        return `${body.replace(/(\bORDER\s+BY\b[^\n;]*?)\bASC\b/i, '$1DESC')}${suffix}`;
      }
      return `${body.replace(/(\bORDER\s+BY\b[^\n;]*)/i, '$1 DESC')}${suffix}`;
    }
    const pickCol = columns.find((c) => c.isPrimaryKey)?.name ?? columns[0]?.name ?? 'id';
    const quotedCol = quoteIdent(pickCol, quote);
    const next = insertClauseBefore(
      body,
      `\nORDER BY ${quotedCol} DESC`,
      /\b(?:LIMIT|OFFSET)\b/i,
    );
    return `${next}${suffix}`;
  }

  // set-limit-200
  if (engine === 'mssql') {
    if (/\bTOP\s+\d+/i.test(body)) {
      return `${body.replace(/\bTOP\s+\d+/i, 'TOP 200')}${suffix}`;
    }
    if (/\bFETCH\s+NEXT\s+\d+\s+ROWS\b/i.test(body)) {
      return `${body.replace(/\bFETCH\s+NEXT\s+\d+\s+ROWS\b/i, 'FETCH NEXT 200 ROWS')}${suffix}`;
    }
    return `${body.replace(/\bSELECT\s+/i, 'SELECT TOP 200 ')}${suffix}`;
  }

  if (/\bLIMIT\s+\d+/i.test(body)) {
    return `${body.replace(/\bLIMIT\s+\d+/i, 'LIMIT 200')}${suffix}`;
  }
  return `${body}\nLIMIT 200;`;
}
