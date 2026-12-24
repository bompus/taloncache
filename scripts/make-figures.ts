// Draws the charts of the README and docs/benchmarks.md from the results in bench/.
//   bun scripts/make-figures.ts
// Each chart is a grid: a row for each cache or log, and a column of bars with its own scale for each measure.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import hits from "../bench/hits.json";
import memory from "../bench/memory.json";
import speed from "../bench/speed.json";
import { estimateTextWidth } from "./make-banners.mjs";
import { CHART_THEMES } from "./make-chart.mjs";
import { meanRate } from "./make-speed.ts";

const OURS = new Set(["TalonCache", "SieveCache", "LruCache"]);
const LOGS: Record<string, string> = {
  twitter26: "Twitter 26",
  twitter52: "Twitter 52",
  metakv1: "Meta KV 1",
  metakv2: "Meta KV 2",
  metacdn1: "Meta CDN 1",
  metacdn2: "Meta CDN 2",
  wikimedia: "Wikimedia media",
  wikitext: "Wikimedia text",
};

interface Column {
  title: string;
  unit: string;
  better: "higher" | "lower";
  /** One value for each row, or undefined if the cache cannot do it. */
  values: (number | undefined)[];
  format: (value: number) => string;
  /** Shown instead of a bar when there is no value. */
  missing?: string;
  /** Columns with the same name have the same scale. */
  scale?: string;
}

interface Figure {
  id: string;
  title: string;
  subtitle: string;
  rows: string[];
  /** Drawn side by side, `perBand` at a time, and then in a new band below. */
  columns: Column[];
  perBand: number;
  /** A heading for each band. A band with a heading leaves out the rows that have no value in it. */
  bands?: string[];
  width: number;
}

const RUNTIMES = { node: "Node.js", bun: "Bun" };

const mean = (values: number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** Mean hits in 1,000 requests, over all logs and cache sizes or those of one log. */
function hitsPerThousand(mode: string, cache: string, log?: string): number | undefined {
  const rows = hits.rows.filter(
    (row) => row.mode === mode && row.cache === cache && (log === undefined || row.log === log),
  );
  return rows.length === 0 ? undefined : mean(rows.map((row) => row.hits)) / 1000;
}

/** How many more hits a cache has than an LRU cache of the same size. */
function extraHits(mode: string, cache: string, log?: string): number | undefined {
  const own = hitsPerThousand(mode, cache, log);
  return own === undefined ? undefined : own - hitsPerThousand(mode, "LruCache", log)!;
}

const speedOf = (runtime: string, mode: string, cache: string): number | undefined =>
  speed.rows.some((row) => row.mode === mode && row.arm === cache)
    ? meanRate(runtime, mode, cache)
    : undefined;

const memoryOf = (runtime: string, cache: string) =>
  memory.rows.find((row) => row.rt === runtime && row.cache === cache)!;

const signed = (value: number): string => {
  const rounded = Math.round(value);
  return rounded > 0 ? `+${rounded}` : rounded < 0 ? `−${-rounded}` : "0";
};

/** Our caches first, then the packages, each group from the highest value to the lowest. */
function ranked(names: string[], value: (name: string) => number): string[] {
  const group = (name: string): number => (OURS.has(name) ? 0 : 1);
  return names.toSorted(
    (a, b) => group(a) - group(b) || value(b) - value(a) || a.localeCompare(b, "en"),
  );
}

const ENTRY_CACHES = memory.rows.filter((row) => row.rt === "node").map((row) => row.cache);

export function figures(): Figure[] {
  const byHits = ranked(ENTRY_CACHES, (cache) => Math.round(extraHits("entry", cache)!));
  const bySpeed = [
    ...ranked(ENTRY_CACHES, (cache) => speedOf("node", "entry", cache)!),
    "caffeine-js",
  ];
  const byMemory = ranked(ENTRY_CACHES, (cache) => -memoryOf("node", cache).perEntry);
  const speedColumn = (runtime: "node" | "bun", mode: "entry" | "byte"): Column => ({
    title: `${RUNTIMES[runtime]}, ${mode === "entry" ? "entry" : "size"} limit`,
    unit: "million requests/s",
    better: "higher",
    values: bySpeed.map((cache) => speedOf(runtime, mode, cache)),
    format: (value) => value.toFixed(1),
    missing: mode === "entry" ? "not measured" : "no size limit",
    scale: "speed",
  });
  const overviewHits = (mode: "entry" | "byte"): Column => ({
    title: "Extra hits",
    unit: "per 1,000 requests",
    better: "higher",
    values: byHits.map((cache) => extraHits(mode, cache)),
    format: signed,
    missing: "no size limit",
    scale: "hits",
  });
  const overviewSpeed = (runtime: "node" | "bun", mode: "entry" | "byte"): Column => ({
    title: `Speed, ${RUNTIMES[runtime]}`,
    unit: "million requests/s",
    better: "higher",
    values: byHits.map((cache) => speedOf(runtime, mode, cache)),
    format: (value) => value.toFixed(1),
    missing: "no size limit",
    scale: "speed",
  });
  const overviewMemory = (runtime: "node" | "bun"): Column => ({
    title: `Memory, ${RUNTIMES[runtime]}`,
    unit: "bytes per entry",
    better: "lower",
    values: byHits.map((cache) => memoryOf(runtime, cache).perEntry),
    format: (value) => value.toFixed(0),
    scale: "memory",
  });
  const logColumn = (cache: string, mode: "entry" | "byte"): Column => ({
    title: `${cache}, ${mode === "entry" ? "entry" : "size"}`,
    unit: "extra hits",
    better: "higher",
    values: Object.keys(LOGS).map((log) => extraHits(mode, cache, log)),
    format: signed,
    scale: "hits",
  });
  const memoryColumn = (runtime: "node" | "bun"): Column => ({
    title: RUNTIMES[runtime],
    unit: "bytes per entry",
    better: "lower",
    values: byMemory.map((cache) => memoryOf(runtime, cache).perEntry),
    format: (value) => value.toFixed(0),
    scale: "memory",
  });
  return [
    {
      id: "overview",
      title: "More hits, more speed or less memory",
      subtitle: `Extra hits are compared with an LRU cache of the same size. ${speed.date}`,
      rows: byHits,
      perBand: 3,
      bands: [
        "With a limit on the number of entries",
        "With a limit on the total size (three of the packages have no such limit)",
        "Memory the cache needs for itself, with a limit on the number of entries",
      ],
      width: 660,
      columns: [
        overviewHits("entry"),
        overviewSpeed("node", "entry"),
        overviewSpeed("bun", "entry"),
        overviewHits("byte"),
        overviewSpeed("node", "byte"),
        overviewSpeed("bun", "byte"),
        overviewMemory("node"),
        overviewMemory("bun"),
      ],
    },
    {
      id: "hits",
      title: "Extra hits on each log",
      subtitle:
        "In 1,000 requests, compared with an LRU cache of the same size. Mean of 3 cache sizes",
      rows: Object.values(LOGS),
      perBand: 4,
      width: 760,
      columns: [
        logColumn("TalonCache", "entry"),
        logColumn("SieveCache", "entry"),
        logColumn("TalonCache", "byte"),
        logColumn("SieveCache", "byte"),
      ],
    },
    {
      id: "speed",
      title: "Requests per second",
      subtitle: `One at a time. Mean of 10 cases with an entry limit, 4 with a size limit. ${speed.date}`,
      rows: bySpeed,
      perBand: 4,
      width: 760,
      columns: [
        speedColumn("node", "entry"),
        speedColumn("bun", "entry"),
        speedColumn("node", "byte"),
        speedColumn("bun", "byte"),
      ],
    },
    {
      id: "memory",
      title: "Memory the cache needs for itself",
      subtitle: `Without keys and values. Full with 100,000 entries, or nearly empty with a limit of 1,000,000. ${memory.date}`,
      rows: byMemory,
      perBand: 3,
      width: 760,
      columns: [
        memoryColumn("node"),
        memoryColumn("bun"),
        {
          title: "Nearly empty, Node.js",
          unit: "MB",
          better: "lower",
          values: byMemory.map((cache) => memoryOf("node", cache).reserved / 1e6),
          format: (value) => (value < 0.1 ? "under 0.1" : value.toFixed(0)),
        },
      ],
    },
  ];
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const LABELS = 160;
const GAP = 14;
const TOP = 72;
const HEAD = 44;
const ROW = 27;
const BAR = 17;
const BAND_TITLE = 36;

const escape = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function renderFigure(mode: "light" | "dark", figure: Figure): string {
  const { id, title, subtitle, rows, columns, perBand, width: total } = figure;
  const theme = CHART_THEMES[mode];
  let bottom = TOP;
  const bands = Array.from({ length: Math.ceil(columns.length / perBand) }, (_, band) => {
    const heading = figure.bands?.[band];
    const own = columns.slice(band * perBand, (band + 1) * perBand);
    const shown = rows
      .map((_name, row) => row)
      .filter(
        (row) => heading === undefined || own.some((column) => column.values[row] !== undefined),
      );
    const top = bottom + (heading === undefined ? 0 : BAND_TITLE);
    bottom = top + HEAD + shown.length * ROW + 14;
    return { heading, shown, top };
  });
  const height = bottom + 26;
  const columnWidth = (total - LABELS - 12) / perBand;
  const wide = (text: string, size: number, bold: boolean): number =>
    Math.ceil(estimateTextWidth(text, size, bold ? 700 : 400));
  /** Text wider than its place would run into the next column, so it is refused. */
  const text = (
    x: number,
    y: number,
    size: number,
    fill: string,
    content: string,
    room: number,
    { bold = false, end = false } = {},
  ): string => {
    if (wide(content, size, bold) > room) {
      throw new RangeError(
        `figure ${id}: "${content}" needs ${wide(content, size, bold)} px and has ${room.toFixed(0)} px`,
      );
    }
    const extra = `${end ? ' text-anchor="end"' : ""}${bold ? ' font-weight="700"' : ""}`;
    return `<text x="${x.toFixed(1)}" y="${y}" font-size="${size}" fill="${fill}"${extra}>${escape(content)}</text>`;
  };

  const parts = [
    text(20, 30, 16, theme.text, title, total - 40, { bold: true }),
    text(20, 50, 12, theme.muted, subtitle, total - 40),
  ];
  // A column of logs has no cache of ours to pick out: there, every bar is one of ours.
  const isOurs = (row: string): boolean => OURS.has(row) || Object.values(LOGS).includes(row);
  for (const { heading, shown, top } of bands) {
    if (heading !== undefined) {
      parts.push(
        text(20, top - 16, 13, theme.text, heading, total - 40, { bold: true }),
        `<line x1="20" y1="${top - 8}" x2="${total - 20}" y2="${top - 8}" stroke="${theme.grid}"/>`,
      );
    }
    shown.forEach((rowIndex, index) => {
      const row = rows[rowIndex]!;
      const bold = OURS.has(row);
      const y = top + HEAD + index * ROW + 13;
      const fill = bold ? theme.text : theme.muted;
      parts.push(text(LABELS - 10, y, 12, fill, row, LABELS - 14, { bold, end: true }));
    });
  }

  columns.forEach((column, index) => {
    const left = LABELS + (index % perBand) * columnWidth;
    const { shown, top } = bands[Math.floor(index / perBand)]!;
    const first = top + HEAD;
    const room = columnWidth - GAP;
    // Columns with a common scale also leave the same room for numbers, or their bars would not compare.
    const group = columns.filter(
      (other) => other === column || (column.scale && other.scale === column.scale),
    );
    const known = group.flatMap((other) => other.values.filter((value) => value !== undefined));
    const labels = Math.max(
      ...group.flatMap((other) =>
        other.values.map((value, row) =>
          value === undefined ? 0 : wide(other.format(value), 12, OURS.has(rows[row]!)),
        ),
      ),
    );
    const low = Math.min(0, ...known);
    const high = Math.max(0, ...known);
    const scale = (room - labels - 5) / (high - low || 1);
    const zero = left - low * scale;
    const arrow = column.better === "higher" ? "↑" : "↓";
    parts.push(
      text(left, top + 12, 12, theme.text, column.title, room, { bold: true }),
      text(left, top + 28, 11, theme.muted, `${column.unit} ${arrow}`, room),
      `<line x1="${zero.toFixed(1)}" y1="${first - 5}" x2="${zero.toFixed(1)}" y2="${first + shown.length * ROW - 5}" stroke="${theme.grid}"/>`,
    );
    shown.forEach((row, index) => {
      const value = column.values[row];
      const y = first + index * ROW;
      if (value === undefined) {
        parts.push(text(zero + 5, y + 13, 11, theme.muted, column.missing ?? "", room));
        return;
      }
      const width = Math.max(1, Math.abs(value) * scale);
      const start = value < 0 ? zero - width : zero;
      const fill = isOurs(rows[row]!) ? theme.ours : theme.other;
      parts.push(
        `<rect x="${start.toFixed(1)}" y="${y}" width="${width.toFixed(1)}" height="${BAR}" rx="2" fill="${fill}"/>`,
        text(
          Math.max(zero, start + width) + 5,
          y + 13,
          12,
          theme.text,
          column.format(value),
          room,
          {
            bold: OURS.has(rows[row]!),
          },
        ),
      );
    });
  });

  const legend = height - 16;
  let next = LABELS;
  const note = (content: string, square?: string): void => {
    if (square !== undefined) {
      parts.push(
        `<rect x="${next}" y="${legend - 9}" width="10" height="10" rx="2" fill="${square}"/>`,
      );
      next += 15;
    }
    parts.push(text(next, legend, 11, theme.muted, content, total - next));
    next += wide(content, 11, false) + 14;
  };
  if (rows.some((row) => !isOurs(row))) {
    note("TalonCache package", theme.ours);
    note("other npm packages", theme.other);
  }
  if (columns.some((column) => column.better === "higher")) {
    note("↑ higher is better");
  }
  if (columns.some((column) => column.better === "lower")) {
    note("↓ lower is better");
  }

  const name = `${id}-${mode}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="${height}" viewBox="0 0 ${total} ${height}" role="img" aria-labelledby="${name}-title ${name}-desc" font-family="${FONT}">
<title id="${name}-title">${escape(title)}</title><desc id="${name}-desc">${escape(describe(figure))}</desc>
<rect width="${total}" height="${height}" rx="8" fill="${theme.bg}"/>
${parts.join("\n")}
</svg>
`;
}

/** The whole chart as a sentence for each column, for people who cannot see it. */
export function describe({ rows, columns, bands, perBand }: Figure): string {
  return columns
    .map((column, index) => {
      const heading = index % perBand === 0 ? bands?.[index / perBand] : undefined;
      const values = column.values.map(
        (value, row) =>
          `${rows[row]} ${value === undefined ? column.missing : column.format(value)}`,
      );
      return `${heading === undefined ? "" : `${heading}. `}${column.title}, ${column.unit}, ${column.better} is better: ${values.join(", ")}.`;
    })
    .join(" ");
}

export function writeFigures(folder: string): string[] {
  const files: string[] = [];
  for (const figure of figures()) {
    for (const mode of ["light", "dark"] as const) {
      const file = `${figure.id}-${mode}.svg`;
      writeFileSync(join(folder, file), renderFigure(mode, figure));
      files.push(file);
    }
  }
  return files;
}

if (import.meta.main) {
  writeFigures(join(fileURLToPath(new URL("..", import.meta.url)), "docs", "assets"));
  for (const figure of figures()) {
    console.log(`${figure.id}: ${describe(figure)}`);
  }
}
