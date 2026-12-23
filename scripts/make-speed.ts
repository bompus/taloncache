// Writes the speed chart and the speed tables in docs/benchmarks.md from bench/speed.json.
//   bun scripts/make-speed.ts
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import speed from "../bench/speed.json";
import { writeChart } from "./make-chart.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const START = "<!-- speed tables: written by scripts/make-speed.ts -->";
const END = "<!-- end of speed tables -->";
const OURS = new Set(["TalonCache", "SieveCache", "LruCache"]);
const CONTROL = "SieveCache A/A";
const LOGS: Record<string, string> = {
  twitter52: "Twitter 52",
  metakv: "Meta KV 1",
  metacdn: "Meta CDN 1",
  wiki: "Wikimedia media",
  zipf: "Zipf",
};
const RUNTIMES = { node: `Node.js ${speed.versions.node}`, bun: `Bun ${speed.versions.bun}` };

type Row = (typeof speed.rows)[number];

const rowsOf = (runtime: string, mode: string, cache: string): Row[] =>
  speed.rows.filter((row) => row.rt === runtime && row.mode === mode && row.arm === cache);

/** Million requests per second, from nanoseconds per request. */
const rate = (nanoseconds: number): number => 1000 / nanoseconds;

/** The geometric mean over all logs and cache sizes, so that no log counts more than another. */
export function meanRate(runtime: string, mode: string, cache: string): number {
  const rows = rowsOf(runtime, mode, cache);
  return rate(Math.exp(rows.reduce((sum, row) => sum + Math.log(row.med), 0) / rows.length));
}

/** Our caches first, then all from fastest to slowest. */
function cachesOf(runtime: string, mode: string): string[] {
  const names = [...new Set(speed.rows.filter((row) => row.mode === mode).map((row) => row.arm))];
  return names
    .filter((name) => name !== CONTROL)
    .toSorted(
      (a, b) =>
        Number(OURS.has(b)) - Number(OURS.has(a)) ||
        meanRate(runtime, mode, b) - meanRate(runtime, mode, a),
    );
}

/** A difference counts if it is larger than the noise of two identical caches and no run overlaps. */
export function compare(row: Row, other: Row): "faster" | "slower" | "unclear" {
  const change = (row.med - other.med) / other.med;
  const overlaps = row.lo <= other.hi && row.hi >= other.lo;
  if (Math.abs(change) <= row.crit || overlaps) {
    return "unclear";
  }
  return change < 0 ? "faster" : "slower";
}

function summary(runtime: string, mode: string): string[] {
  return cachesOf(runtime, mode).map((cache) => {
    const label = OURS.has(cache) ? `**\`${cache}\`**` : cache;
    const counts = { faster: 0, unclear: 0, slower: 0 };
    for (const row of rowsOf(runtime, mode, cache)) {
      const other = rowsOf(runtime, mode, "lru-cache").find(
        (candidate) => candidate.t === row.t && candidate.pct === row.pct,
      );
      counts[compare(row, other!)]++;
    }
    const verdict =
      cache === "lru-cache" ? "" : `${counts.faster} / ${counts.unclear} / ${counts.slower}`;
    return `| ${label} | ${meanRate(runtime, mode, cache).toFixed(1)} | ${verdict} |`;
  });
}

function details(runtime: string, mode: string): string[] {
  const caches = cachesOf(runtime, mode);
  const cells = rowsOf(runtime, mode, "lru-cache");
  return [
    `| Log, cache size | ${caches.join(" | ")} |`,
    `| --- | ${caches.map(() => "---:").join(" | ")} |`,
    ...cells.map(({ t, pct }) => {
      const values = caches.map((cache) => {
        const row = rowsOf(runtime, mode, cache).find((r) => r.t === t && r.pct === pct)!;
        return `${rate(row.med).toFixed(1)} [${rate(row.hi).toFixed(1)}–${rate(row.lo).toFixed(1)}]`;
      });
      return `| ${LOGS[t]}, ${pct}% | ${values.join(" | ")} |`;
    }),
  ];
}

export function speedTables(): string {
  const parts: string[] = [];
  const full: string[] = [];
  for (const [runtime, name] of Object.entries(RUNTIMES)) {
    for (const [mode, limit] of [
      ["entry", "entry limit"],
      ["byte", "size limit"],
    ] as const) {
      const cases = rowsOf(runtime, mode, "lru-cache").length;
      parts.push(
        `**${name}, ${limit}**`,
        "",
        `| Cache | Million requests per second ↑ | Against lru-cache, ${cases} cases: faster / unclear / slower |`,
        "| --- | ---: | ---: |",
        ...summary(runtime, mode),
        "",
      );
      full.push(`**${name}, ${limit}**`, "", ...details(runtime, mode), "");
    }
  }
  return [
    ...parts,
    "<details>",
    "<summary>Every case: million requests per second, median [slowest–fastest run]</summary>",
    "",
    ...full,
    "</details>",
  ].join("\n");
}

export function writeSpeedChart(path: string): void {
  writeChart(path, {
    id: "speed",
    title: "Requests per second in Node.js, with an entry limit",
    subtitle: `Mean of ${rowsOf("node", "entry", "lru-cache").length} cases: 5 request logs, 2 cache sizes. ${speed.date}`,
    unit: "Million requests per second, one at a time",
    better: "higher",
    rows: cachesOf("node", "entry").map((cache) => {
      const value = meanRate("node", "entry", cache);
      return { label: cache, value, text: value.toFixed(1), ours: OURS.has(cache) };
    }),
  });
}

if (import.meta.main) {
  const file = join(root, "docs", "benchmarks.md");
  const text = readFileSync(file, "utf8");
  const [before, rest] = text.split(START);
  const after = rest?.split(END)[1];
  if (before === undefined || after === undefined) {
    throw new Error(`docs/benchmarks.md needs the lines "${START}" and "${END}"`);
  }
  writeFileSync(file, `${before}${START}\n\n${speedTables()}\n\n${END}${after}`);
  writeSpeedChart(join(root, "docs", "assets", "speed"));
}
