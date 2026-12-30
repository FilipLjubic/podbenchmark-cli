import { visibleWidth } from "../style";

export interface Column {
  header: string;
  align?: "left" | "right";
  /** Longest this column may grow; longer text is cut with an ellipsis. */
  maxWidth?: number;
}

export interface TableRow {
  cells: readonly string[];
  /** Wraps the finished line, for highlighting. */
  paint?: (line: string) => string;
  /** Draw a rule below this row. */
  ruleAfter?: boolean;
}

const GAP = "  ";

export function truncate(text: string, width: number) {
  if (width <= 0) return "";
  if (text.length <= width) return text;
  let hasSurrogate = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdfff) {
      hasSurrogate = true;
      break;
    }
  }
  if (!hasSurrogate) {
    return `${text.slice(0, Math.max(0, width - 1))}…`;
  }
  const chars = [...text];
  return chars.length <= width
    ? text
    : `${chars.slice(0, Math.max(0, width - 1)).join("")}…`;
}

const padWithWidth = (
  text: string,
  textWidth: number,
  width: number,
  align: "left" | "right"
) => {
  const gap = width - textWidth;
  if (gap <= 0) return text;
  const fill = " ".repeat(gap);
  return align === "right" ? fill + text : text + fill;
};

/** Plain fixed-width table. `headerPaint` styles the header line. */
export function renderTable(
  columns: readonly Column[],
  rows: readonly TableRow[],
  headerPaint: (line: string) => string = line => line
) {
  const colCount = columns.length;
  const widths = new Array<number>(colCount);
  const lastCol = colCount - 1;
  for (let index = 0; index < colCount; index++) {
    const column = columns[index];
    if (column === undefined) continue;
    let natural = visibleWidth(column.header);
    for (const row of rows) {
      const cell = row.cells[index];
      if (cell) {
        const w = visibleWidth(cell);
        if (w > natural) natural = w;
      }
    }
    widths[index] =
      column.maxWidth !== undefined && column.maxWidth < natural
        ? column.maxWidth
        : natural;
  }
  const format = (cells: readonly string[]) => {
    let line = "";
    for (let index = 0; index < colCount; index++) {
      const column = columns[index];
      if (column === undefined) continue;
      const colWidth = widths[index] ?? 0;
      const raw = cells[index] ?? "";
      const rawWidth = visibleWidth(raw);
      let fitted = raw;
      let fittedWidth = rawWidth;
      if (rawWidth > colWidth) {
        fitted = truncate(raw, colWidth);
        fittedWidth = visibleWidth(fitted);
      }
      const align = column.align ?? "left";
      const cell = padWithWidth(fitted, fittedWidth, colWidth, align);
      const part =
        index === lastCol && align === "left" ? cell.trimEnd() : cell;
      line = index === 0 ? part : `${line}${GAP}${part}`;
    }
    return line.trimEnd();
  };
  const header = format(columns.map(column => column.header));
  const total = visibleWidth(header);
  const lines = [headerPaint(header)];
  for (const row of rows) {
    const line = format(row.cells);
    lines.push(row.paint ? row.paint(line) : line);
    if (row.ruleAfter) lines.push("─".repeat(total));
  }
  return lines.join("\n");
}

/** Word-wraps `items` joined by `separator` into lines of at most `width`. */
export function wrapList(
  items: readonly string[],
  width: number,
  separator = ", ",
  indent = ""
) {
  const lines: string[] = [];
  let current = "";
  for (const item of items) {
    const next = current === "" ? item : `${current}${separator}${item}`;
    if (current !== "" && visibleWidth(indent + next) > width) {
      lines.push(indent + current + separator.trimEnd());
      current = item;
    } else {
      current = next;
    }
  }
  if (current !== "") lines.push(indent + current);
  return lines.join("\n");
}
