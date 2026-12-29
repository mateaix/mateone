export type SqlTokenType =
  | 'keyword'
  | 'function'
  | 'string'
  | 'number'
  | 'comment'
  | 'identifier'
  | 'param'
  | 'operator'
  | 'plain';

export interface SqlToken {
  type: SqlTokenType;
  value: string;
}

export const SQL_KEYWORDS = new Set([
  'SELECT', 'DISTINCT', 'FROM', 'WHERE', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'OUTER',
  'CROSS', 'NATURAL', 'ON', 'USING', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'TRUE', 'FALSE',
  'LIKE', 'ILIKE', 'SIMILAR', 'BETWEEN', 'EXISTS', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'AS',
  'GROUP', 'BY', 'ORDER', 'ASC', 'DESC', 'NULLS', 'FIRST', 'LAST', 'HAVING', 'LIMIT', 'OFFSET',
  'FETCH', 'NEXT', 'ROWS', 'ONLY', 'UNION', 'INTERSECT', 'EXCEPT', 'ALL', 'WITH', 'RECURSIVE',
  'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'RETURNING', 'CONFLICT', 'DO', 'NOTHING',
  'EXPLAIN', 'ANALYZE', 'VERBOSE', 'FORMAT', 'CREATE', 'TABLE', 'INDEX', 'VIEW', 'DROP', 'ALTER',
  'ADD', 'COLUMN', 'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES', 'DEFAULT', 'CONSTRAINT', 'UNIQUE',
  'CHECK', 'CAST', 'OVER', 'PARTITION', 'WINDOW', 'FILTER', 'SHOW', 'DESCRIBE', 'PRAGMA', 'BEGIN',
  'COMMIT', 'ROLLBACK', 'TRUNCATE', 'RETURNING', 'BIGINT', 'INT', 'INTEGER', 'TEXT', 'VARCHAR',
  'BOOLEAN', 'NUMERIC', 'DECIMAL', 'TIMESTAMP', 'TIMESTAMPTZ', 'DATE', 'JSON', 'JSONB', 'UUID',
]);

export const SQL_FUNCTIONS = new Set([
  'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'COALESCE', 'NULLIF', 'GREATEST', 'LEAST', 'LOWER', 'UPPER',
  'LENGTH', 'CHAR_LENGTH', 'SUBSTRING', 'TRIM', 'BTRIM', 'LTRIM', 'RTRIM', 'REPLACE', 'CONCAT',
  'CONCAT_WS', 'NOW', 'CURRENT_TIMESTAMP', 'CURRENT_DATE', 'DATE_TRUNC', 'DATE_PART', 'EXTRACT',
  'TO_CHAR', 'TO_TIMESTAMP', 'TO_NUMBER', 'ROUND', 'FLOOR', 'CEIL', 'ABS', 'MOD', 'ROW_NUMBER',
  'RANK', 'DENSE_RANK', 'LAG', 'LEAD', 'FIRST_VALUE', 'LAST_VALUE', 'STRING_AGG', 'ARRAY_AGG',
  'JSON_AGG', 'JSONB_AGG', 'JSONB_EXTRACT_PATH_TEXT', 'JSON_OBJECT', 'IFNULL', 'NVL', 'IIF',
  'GROUP_CONCAT', 'STRFTIME', 'GENERATE_SERIES', 'UNNEST', 'MD5', 'SHA256',
]);

export interface SqlSnippet {
  id: string;
  label: string;
  sql: string;
}

export const SQL_SNIPPETS: SqlSnippet[] = [
  {
    id: 'select-top',
    label: 'SELECT 前 50 行',
    sql: 'SELECT *\nFROM table_name\nLIMIT 50;',
  },
  {
    id: 'left-join',
    label: 'LEFT JOIN 关联查询',
    sql: 'SELECT a.id,\n  a.name,\n  b.created_at\nFROM table_a a\nLEFT JOIN table_b b ON a.id = b.a_id\nORDER BY a.id DESC\nLIMIT 50;',
  },
  {
    id: 'group-stats',
    label: 'GROUP BY 分组统计',
    sql: 'SELECT status,\n  COUNT(*) AS total\nFROM table_name\nGROUP BY status\nORDER BY total DESC\nLIMIT 50;',
  },
  {
    id: 'cte-with',
    label: 'CTE (WITH) 子查询',
    sql: 'WITH recent AS (\n  SELECT *\n  FROM table_name\n  ORDER BY created_at DESC\n  LIMIT 100\n)\nSELECT *\nFROM recent\nLIMIT 50;',
  },
  {
    id: 'window-fn',
    label: '窗口函数 ROW_NUMBER',
    sql: 'SELECT id,\n  category,\n  ROW_NUMBER() OVER (PARTITION BY category ORDER BY created_at DESC) AS rn\nFROM table_name\nLIMIT 50;',
  },
];

const MULTI_CHAR_OPS = ['->>', '::', '!=', '<>', '<=', '>=', '||', '->', '#>', '#>>'];

export function tokenizeSql(sql: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  const len = sql.length;
  let i = 0;

  while (i < len) {
    const ch = sql[i];
    const next = i + 1 < len ? sql[i + 1] : '';

    // Single-line comment -- or #
    if (ch === '-' && next === '-') {
      const end = sql.indexOf('\n', i);
      const stop = end === -1 ? len : end;
      tokens.push({ type: 'comment', value: sql.slice(i, stop) });
      i = stop;
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      const stop = end === -1 ? len : end + 2;
      tokens.push({ type: 'comment', value: sql.slice(i, stop) });
      i = stop;
      continue;
    }

    // Dollar-quoted string $$...$$
    if (ch === '$' && next === '$') {
      const end = sql.indexOf('$$', i + 2);
      const stop = end === -1 ? len : end + 2;
      tokens.push({ type: 'string', value: sql.slice(i, stop) });
      i = stop;
      continue;
    }

    // Single-quoted string '...' with '' escape
    if (ch === "'") {
      let j = i + 1;
      while (j < len) {
        if (sql[j] === "'") {
          if (j + 1 < len && sql[j + 1] === "'") {
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        j += 1;
      }
      tokens.push({ type: 'string', value: sql.slice(i, j) });
      i = j;
      continue;
    }

    // Quoted identifier "..." or `...`
    if (ch === '"' || ch === '`') {
      const quote = ch;
      let j = i + 1;
      while (j < len) {
        if (sql[j] === quote) {
          if (j + 1 < len && sql[j + 1] === quote) {
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        j += 1;
      }
      tokens.push({ type: 'identifier', value: sql.slice(i, j) });
      i = j;
      continue;
    }

    // Bind parameter $1 or :name (but not :: cast)
    if (ch === '$' && /[0-9]/.test(next)) {
      let j = i + 1;
      while (j < len && /[0-9]/.test(sql[j])) j += 1;
      tokens.push({ type: 'param', value: sql.slice(i, j) });
      i = j;
      continue;
    }
    if (ch === ':' && next !== ':' && /[a-zA-Z_]/.test(next)) {
      let j = i + 1;
      while (j < len && /[a-zA-Z0-9_]/.test(sql[j])) j += 1;
      tokens.push({ type: 'param', value: sql.slice(i, j) });
      i = j;
      continue;
    }

    // Numbers (hex / float / int)
    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      if (ch === '0' && (sql[j] === 'x' || sql[j] === 'X')) {
        j += 1;
        while (j < len && /[0-9a-fA-F]/.test(sql[j])) j += 1;
      } else {
        while (j < len && /[0-9._]/.test(sql[j])) j += 1;
      }
      tokens.push({ type: 'number', value: sql.slice(i, j) });
      i = j;
      continue;
    }

    // Words (keywords / functions / identifiers)
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[a-zA-Z0-9_]/.test(sql[j])) j += 1;
      const word = sql.slice(i, j);
      const upper = word.toUpperCase();
      let k = j;
      while (k < len && (sql[k] === ' ' || sql[k] === '\t')) k += 1;
      const followedByParen = sql[k] === '(';
      if (SQL_FUNCTIONS.has(upper) && (followedByParen || !SQL_KEYWORDS.has(upper))) {
        tokens.push({ type: 'function', value: word });
      } else if (SQL_KEYWORDS.has(upper)) {
        tokens.push({ type: 'keyword', value: word });
      } else {
        tokens.push({ type: 'plain', value: word });
      }
      i = j;
      continue;
    }

    // Multi-char operators
    const matchedOp = MULTI_CHAR_OPS.find((op) => sql.startsWith(op, i));
    if (matchedOp) {
      tokens.push({ type: 'operator', value: matchedOp });
      i += matchedOp.length;
      continue;
    }

    // Single-char operators & punctuation
    if ('=<>+-*/%(),.;'.includes(ch)) {
      tokens.push({ type: 'operator', value: ch });
      i += 1;
      continue;
    }

    // Whitespace / other
    let j = i + 1;
    while (j < len && /\s/.test(sql[j]) && /\s/.test(ch)) j += 1;
    tokens.push({ type: 'plain', value: sql.slice(i, j) });
    i = j;
  }

  return tokens;
}

/**
 * Splits a SQL script on top-level semicolons (ignoring strings & comments)
 * and returns the statement under `cursorOffset`.
 */
export function extractStatementAtCursor(sql: string, cursorOffset: number): string {
  const len = sql.length;
  const segments: Array<{ start: number; end: number; text: string }> = [];
  let segStart = 0;
  let i = 0;

  while (i < len) {
    const ch = sql[i];
    const next = i + 1 < len ? sql[i + 1] : '';

    if (ch === '-' && next === '-') {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? len : end + 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      i = end === -1 ? len : end + 2;
      continue;
    }
    if (ch === '$' && next === '$') {
      const end = sql.indexOf('$$', i + 2);
      i = end === -1 ? len : end + 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < len) {
        if (sql[i] === quote) {
          if (i + 1 < len && sql[i + 1] === quote) {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === ';') {
      segments.push({ start: segStart, end: i, text: sql.slice(segStart, i).trim() });
      segStart = i + 1;
    }
    i += 1;
  }

  if (segStart <= len) {
    segments.push({ start: segStart, end: len, text: sql.slice(segStart).trim() });
  }

  const nonEmpty = segments.filter((s) => s.text.length > 0);
  if (nonEmpty.length === 0) return sql.trim();

  const clamped = Math.max(0, Math.min(cursorOffset, len));
  const hit = nonEmpty.find((s) => clamped >= s.start && clamped <= s.end);
  if (hit) return hit.text;
  return nonEmpty[nonEmpty.length - 1].text;
}

export interface SqlCompletionContext {
  prefix: string;
  startOffset: number;
  mode: 'table' | 'column' | 'general';
  qualifier?: string;
}

export function getSqlCompletionContext(sql: string, cursorOffset: number): SqlCompletionContext {
  const before = sql.slice(0, Math.max(0, Math.min(cursorOffset, sql.length)));
  const qualMatch = before.match(/([a-zA-Z_][a-zA-Z0-9_]*)\.([a-zA-Z0-9_]*)$/);
  if (qualMatch) {
    const prefix = qualMatch[2];
    return {
      prefix,
      startOffset: cursorOffset - prefix.length,
      mode: 'column',
      qualifier: qualMatch[1],
    };
  }

  const wordMatch = before.match(/([a-zA-Z_][a-zA-Z0-9_]*)$/);
  const prefix = wordMatch ? wordMatch[1] : '';
  const startOffset = cursorOffset - prefix.length;
  const ctxBefore = before.slice(0, startOffset).trimEnd();
  const lastTokenMatch = ctxBefore.match(/([a-zA-Z_]+)$/);
  const lastWord = lastTokenMatch ? lastTokenMatch[1].toUpperCase() : '';

  if (lastWord === 'FROM' || lastWord === 'JOIN' || lastWord === 'INTO' || lastWord === 'UPDATE') {
    return { prefix, startOffset, mode: 'table' };
  }
  if (lastWord === 'SELECT' || lastWord === 'WHERE' || lastWord === 'ON' || lastWord === 'SET' || lastWord === 'BY') {
    return { prefix, startOffset, mode: 'column' };
  }
  return { prefix, startOffset, mode: 'general' };
}
