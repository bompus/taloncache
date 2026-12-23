// Draws a benchmark bar chart as SVG in the look every bompus project shares: this project in teal and first, the
// others in grey from best to worst, on a light and a dark background. It needs only make-banners.mjs beside it.
//
// Import it from the script that reads your saved benchmark results:
//   import { writeChart } from "./make-chart.mjs";
//   writeChart("docs/speed", { id: "speed", title: "...", subtitle: "...", unit: "...", better: "higher", rows });
// It writes docs/speed-light.svg and docs/speed-dark.svg. Test that the committed files match a fresh run.
import { writeFileSync } from "node:fs";
import { estimateTextWidth } from "./make-banners.mjs";

export const CHART_THEMES = {
  dark: {
    bg: "#0d1117",
    text: "#e6edf3",
    muted: "#9198a1",
    grid: "#30363d",
    ours: "#2dd4bf",
    other: "#6e7681",
  },
  light: {
    bg: "#ffffff",
    text: "#1f2328",
    muted: "#59636e",
    grid: "#d1d9e0",
    ours: "#0f766e",
    other: "#6e7681",
  },
};

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const WIDTH = 760;
const LABELS = 190;
const BARS = 450;
const TOP = 78;
const ROW = 28;

/** @param {unknown} value */
const escape = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/**
 * @typedef {{ label: string, value: number, text: string, ours?: boolean }} ChartRow
 *   `text` is the value as the reader sees it, such as "954,000".
 * @typedef {{ id: string, title: string, subtitle: string, unit: string, better: "higher" | "lower", rows: ChartRow[] }} Chart
 */

/**
 * This project first, then best to worst.
 * @param {ChartRow[]} rows
 * @param {"higher" | "lower"} better
 */
export function sortRows(rows, better) {
  const sign = better === "higher" ? -1 : 1;
  return [...rows].sort(
    (a, b) => Number(Boolean(b.ours)) - Number(Boolean(a.ours)) || sign * (a.value - b.value),
  );
}

/**
 * @param {"dark" | "light"} mode
 * @param {Chart} chart
 */
export function renderChart(mode, { id, title, subtitle, unit, better, rows }) {
  if (rows.length === 0 || rows.some((row) => !Number.isFinite(row.value) || row.value < 0)) {
    throw new Error(`chart ${id}: every row needs a value of zero or more`);
  }
  const theme = CHART_THEMES[mode];
  const sorted = sortRows(rows, better);
  const max = Math.max(...sorted.map((row) => row.value)) || 1;
  const height = TOP + sorted.length * ROW + 34;
  /**
   * Text wider than its place would be cut off without a word, so it is refused.
   * @param {number} x @param {number} y @param {number} size @param {string} fill @param {string} content
   * @param {{ bold?: boolean, end?: boolean }} [style] `end` puts the end of the text at x
   */
  const text = (x, y, size, fill, content, { bold = false, end = false } = {}) => {
    const width = Math.ceil(estimateTextWidth(content, size, bold ? 700 : 400));
    const room = (end ? x : WIDTH - x) - 6;
    if (width > room) {
      throw new RangeError(`chart ${id}: "${content}" needs ${width} px and has ${room} px`);
    }
    const extra = `${end ? ' text-anchor="end"' : ""}${bold ? ' font-weight="700"' : ""}`;
    return `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}"${extra}>${escape(content)}</text>`;
  };
  const bars = sorted.map((row, i) => {
    const y = TOP + i * ROW;
    const width = Math.max(1, Math.round((BARS * row.value) / max));
    const bold = Boolean(row.ours);
    return [
      text(LABELS - 10, y + 14, 12, bold ? theme.text : theme.muted, row.label, {
        bold,
        end: true,
      }),
      `<rect x="${LABELS}" y="${y}" width="${width}" height="19" rx="3" fill="${row.ours ? theme.ours : theme.other}"/>`,
      text(LABELS + width + 6, y + 14, 12, theme.text, row.text, { bold }),
    ].join("");
  });
  const name = `${id}-${mode}`;
  const description = sorted.map((row) => `${row.label} ${row.text}`).join(", ");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="${name}-title ${name}-desc" font-family="${FONT}">
<title id="${name}-title">${escape(title)}</title><desc id="${name}-desc">${escape(`${unit}: ${description}`)}</desc>
<rect width="${WIDTH}" height="${height}" rx="8" fill="${theme.bg}"/>
${text(20, 30, 16, theme.text, title, { bold: true })}
${text(20, 50, 12, theme.muted, subtitle)}
<line x1="${LABELS}" y1="${TOP - 6}" x2="${LABELS}" y2="${TOP + sorted.length * ROW - 4}" stroke="${theme.grid}"/>
${bars.join("\n")}
${text(LABELS, height - 14, 11, theme.muted, `${unit}, ${better} is better`)}
</svg>
`;
}

/**
 * Write `<path>-light.svg` and `<path>-dark.svg`.
 * @param {string} path
 * @param {Chart} chart
 */
export function writeChart(path, chart) {
  for (const mode of /** @type {const} */ (["light", "dark"])) {
    writeFileSync(`${path}-${mode}.svg`, renderChart(mode, chart));
  }
}
