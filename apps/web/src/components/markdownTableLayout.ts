import { Children, isValidElement, type ReactNode } from 'react';

export interface TableCellMetric {
  text: string;
  chipCount: number;
}

export interface TableGridData {
  headers: TableCellMetric[];
  rows: TableCellMetric[][];
}

export interface MarkdownTableColumnLayout {
  columnCount: number;
  widthsPx: number[];
  widthsPct: number[];
  minTableWidthPx: number;
  needsHorizontalScroll: boolean;
}

const TEXT_UNIT_WIDTH_PX = 7.8;
const CELL_HORIZONTAL_PADDING_PX = 28;
const CHIP_BONUS_PX = 14;
const MAX_CHIP_BONUS_COUNT = 3;
const WIDE_GLYPH_UNITS = 1.85;
const WHITESPACE_UNITS = 0.5;
const BASE_GLYPH_UNITS = 1.0;

const SHORT_COL_CEIL_PX = 96;
const SHORT_COL_FLOOR_PX = 56;
const MEDIUM_COL_THRESHOLD_PX = 220;

const WIDE_GLYPH_RE = /[\u1100-\u11ff\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/u;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function sum(values: readonly number[]): number {
  return values.reduce((acc, v) => acc + v, 0);
}

function getElementTag(node: ReactNode): string | null {
  if (!isValidElement(node)) return null;
  if (typeof node.type === 'string') return node.type.toLowerCase();
  const fn = node.type as { displayName?: string; name?: string };
  const name = fn?.displayName ?? fn?.name ?? '';
  return name ? name.toLowerCase() : null;
}

function isChipLikeElement(node: ReactNode): boolean {
  if (!isValidElement(node)) return false;
  const tag = getElementTag(node);
  return (
    tag === 'code' ||
    tag === 'a' ||
    tag === 'button' ||
    tag === 'localfilelinkchip' ||
    tag === 'chatprlinkchip'
  );
}

function collectCellMetric(node: ReactNode, out: TableCellMetric): void {
  if (node == null || typeof node === 'boolean') return;
  if (typeof node === 'string' || typeof node === 'number') {
    out.text += String(node);
    return;
  }
  if (Array.isArray(node)) {
    for (const child of node) {
      collectCellMetric(child, out);
    }
    return;
  }
  if (isValidElement(node)) {
    const tag = getElementTag(node);
    if (tag === 'br') {
      out.text += '\n';
      return;
    }
    if (isChipLikeElement(node)) {
      out.chipCount += 1;
    }
    const props = node.props as { children?: ReactNode };
    collectCellMetric(props?.children, out);
  }
}

function extractRowsFromSection(section: ReactNode): Array<{ isHeaderRow: boolean; cells: TableCellMetric[] }> {
  const rows: Array<{ isHeaderRow: boolean; cells: TableCellMetric[] }> = [];
  for (const child of Children.toArray(section)) {
    if (!isValidElement(child)) continue;
    const tag = getElementTag(child);
    const props = child.props as { children?: ReactNode };
    if (tag === 'tr') {
      const cells: TableCellMetric[] = [];
      let hasTh = false;
      let hasTd = false;
      for (const cell of Children.toArray(props?.children)) {
        if (!isValidElement(cell)) continue;
        const cellTag = getElementTag(cell);
        if (cellTag === 'th' || cellTag === 'td') {
          if (cellTag === 'th') hasTh = true;
          if (cellTag === 'td') hasTd = true;
          const metric: TableCellMetric = { text: '', chipCount: 0 };
          collectCellMetric((cell.props as { children?: ReactNode })?.children, metric);
          cells.push(metric);
        }
      }
      if (cells.length > 0) {
        rows.push({ isHeaderRow: hasTh && !hasTd, cells });
      }
    } else if (tag === 'thead' || tag === 'tbody' || tag === 'tfoot') {
      const nested = extractRowsFromSection(props?.children);
      for (const r of nested) {
        rows.push(tag === 'thead' ? { ...r, isHeaderRow: true } : r);
      }
    }
  }
  return rows;
}

export function extractTableGridFromChildren(children: ReactNode): TableGridData {
  const rawRows = extractRowsFromSection(children);
  let headers: TableCellMetric[] = [];
  const rows: TableCellMetric[][] = [];

  for (const row of rawRows) {
    if (row.isHeaderRow && headers.length === 0) {
      headers = row.cells;
    } else {
      rows.push(row.cells);
    }
  }

  const columnCount = Math.max(
    headers.length,
    ...rows.map((r) => r.length),
    0,
  );
  if (columnCount === 0) {
    return { headers: [], rows: [] };
  }

  const padRow = (cells: TableCellMetric[]): TableCellMetric[] =>
    Array.from({ length: columnCount }, (_, i) => cells[i] ?? { text: '', chipCount: 0 });

  return {
    headers: headers.length > 0 ? padRow(headers) : [],
    rows: rows.map(padRow),
  };
}

export function estimateCellTextWidthPx(text: string, chipCount = 0): number {
  const lines = text.split(/\r?\n/);
  let maxUnits = 0;
  for (const line of lines) {
    let lineUnits = 0;
    for (const char of Array.from(line)) {
      if (/\s/.test(char)) {
        lineUnits += WHITESPACE_UNITS;
      } else if (WIDE_GLYPH_RE.test(char)) {
        lineUnits += WIDE_GLYPH_UNITS;
      } else {
        lineUnits += BASE_GLYPH_UNITS;
      }
    }
    if (lineUnits > maxUnits) maxUnits = lineUnits;
  }
  const chipBonus = Math.min(Math.max(0, chipCount), MAX_CHIP_BONUS_COUNT) * CHIP_BONUS_PX;
  return maxUnits * TEXT_UNIT_WIDTH_PX + CELL_HORIZONTAL_PADDING_PX + chipBonus;
}

export function computeMarkdownTableColumnLayout(
  grid: TableGridData,
  availableWidth = 720,
): MarkdownTableColumnLayout {
  const columnCount = Math.max(
    grid.headers.length,
    ...grid.rows.map((r) => r.length),
    0,
  );
  if (columnCount === 0) {
    return {
      columnCount: 0,
      widthsPx: [],
      widthsPct: [],
      minTableWidthPx: 0,
      needsHorizontalScroll: false,
    };
  }

  const safeAvailable =
    Number.isFinite(availableWidth) && availableWidth > 120 ? Math.floor(availableWidth) : 720;

  if (columnCount === 1) {
    return {
      columnCount: 1,
      widthsPx: [safeAvailable],
      widthsPct: [100],
      minTableWidthPx: 0,
      needsHorizontalScroll: false,
    };
  }

  const naturalWidths: number[] = [];
  const minWidths: number[] = [];
  const preferredWidths: number[] = [];

  for (let i = 0; i < columnCount; i++) {
    const headerCell = grid.headers[i];
    const headerW = headerCell ? estimateCellTextWidthPx(headerCell.text, headerCell.chipCount) : 0;
    const bodyWs = grid.rows.map((r) => {
      const cell = r[i];
      return cell ? estimateCellTextWidthPx(cell.text, cell.chipCount) : 0;
    });
    const maxBodyW = bodyWs.length > 0 ? Math.max(...bodyWs) : 0;
    const naturalW = Math.max(headerW, maxBodyW, SHORT_COL_FLOOR_PX);
    naturalWidths.push(naturalW);

    let minW: number;
    if (naturalW <= SHORT_COL_CEIL_PX) {
      minW = clamp(Math.ceil(naturalW), SHORT_COL_FLOOR_PX, SHORT_COL_CEIL_PX);
    } else if (naturalW <= MEDIUM_COL_THRESHOLD_PX) {
      const cap = columnCount <= 3 ? 208 : 164;
      const floor = columnCount <= 3 ? 108 : 96;
      minW = clamp(Math.ceil(Math.min(naturalW, cap)), floor, cap);
    } else {
      minW = columnCount <= 3 ? 220 : 172;
    }
    minWidths.push(minW);

    const preferredW =
      naturalW <= MEDIUM_COL_THRESHOLD_PX
        ? Math.max(minW, Math.ceil(naturalW))
        : Math.max(minW, Math.round(MEDIUM_COL_THRESHOLD_PX + Math.sqrt(naturalW - MEDIUM_COL_THRESHOLD_PX) * 18));
    preferredWidths.push(preferredW);
  }

  const totalMin = sum(minWidths);
  const totalPreferred = sum(preferredWidths);

  let finalWidths: number[];
  let needsHorizontalScroll = false;

  if (totalMin >= safeAvailable) {
    finalWidths = [...minWidths];
    needsHorizontalScroll = true;
  } else if (totalPreferred <= safeAvailable) {
    const remaining = safeAvailable - totalPreferred;
    const demands = naturalWidths.map((nat, i) => Math.max(0, nat - preferredWidths[i]));
    const totalDemand = sum(demands);
    const weights = totalDemand > 0 ? demands : preferredWidths;
    const totalWeight = sum(weights);

    finalWidths = preferredWidths.map((pref, i) => {
      const extra = totalWeight > 0 ? Math.floor((remaining * weights[i]) / totalWeight) : 0;
      return pref + extra;
    });
    const drift = safeAvailable - sum(finalWidths);
    if (drift > 0) {
      let maxIdx = 0;
      for (let i = 1; i < weights.length; i++) {
        if (weights[i] > weights[maxIdx]) maxIdx = i;
      }
      finalWidths[maxIdx] += drift;
    }
  } else {
    const excess = totalPreferred - safeAvailable;
    const slacks = preferredWidths.map((pref, i) => Math.max(0, pref - minWidths[i]));
    const totalSlack = sum(slacks);

    finalWidths = preferredWidths.map((pref, i) => {
      const shrink = totalSlack > 0 ? Math.round((excess * slacks[i]) / totalSlack) : 0;
      return Math.max(minWidths[i], pref - shrink);
    });
    const drift = sum(finalWidths) - safeAvailable;
    if (drift !== 0) {
      let targetIdx = 0;
      let bestSlack = -1;
      for (let i = 0; i < columnCount; i++) {
        const availSlack = finalWidths[i] - minWidths[i];
        if (drift > 0 ? availSlack > bestSlack : slacks[i] > bestSlack) {
          bestSlack = drift > 0 ? availSlack : slacks[i];
          targetIdx = i;
        }
      }
      finalWidths[targetIdx] = Math.max(minWidths[targetIdx], finalWidths[targetIdx] - drift);
    }
  }

  const totalFinal = Math.max(1, sum(finalWidths));
  const widthsPct: number[] = [];
  let accPct = 0;
  for (let i = 0; i < columnCount; i++) {
    if (i === columnCount - 1) {
      widthsPct.push(Math.max(0, Number((100 - accPct).toFixed(3))));
    } else {
      const pct = Number(((finalWidths[i] / totalFinal) * 100).toFixed(3));
      widthsPct.push(pct);
      accPct += pct;
    }
  }

  return {
    columnCount,
    widthsPx: finalWidths,
    widthsPct,
    minTableWidthPx: totalMin,
    needsHorizontalScroll,
  };
}
