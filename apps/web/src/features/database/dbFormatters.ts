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
