// The published speed figures are the measured ones: the chart and the tables match bench/speed.json.
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compare, speedTables, writeSpeedChart } from "../scripts/make-speed.ts";

const docs = resolve(import.meta.dir, "..", "docs");

test("the committed chart matches a fresh one", () => {
  const folder = mkdtempSync(join(tmpdir(), "speed-"));
  try {
    writeSpeedChart(join(folder, "speed"));
    for (const file of ["speed-light.svg", "speed-dark.svg"]) {
      const committed = readFileSync(join(docs, "assets", file), "utf8");
      expect(committed).toBe(readFileSync(join(folder, file), "utf8"));
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("the committed tables match the results", () => {
  // The formatter pads the columns.
  const plain = (text: string): string => text.replace(/\s+/g, "").replace(/-{3,}/g, "---");
  const page = readFileSync(join(docs, "benchmarks.md"), "utf8");
  expect(plain(page)).toContain(plain(speedTables()));
});

test("a difference counts only outside the noise and without overlapping runs", () => {
  const row = { rt: "bun", t: "zipf", mode: "entry", pct: 1, arm: "a", n: 3, crit: 0.03 };
  const other = { ...row, med: 100, lo: 98, hi: 101 };
  expect(compare({ ...row, med: 90, lo: 89, hi: 97 }, other)).toBe("faster");
  expect(compare({ ...row, med: 90, lo: 89, hi: 98 }, other)).toBe("unclear");
  expect(compare({ ...row, med: 97.5, lo: 97.2, hi: 97.8 }, other)).toBe("unclear");
  expect(compare({ ...row, med: 120, lo: 110, hi: 130 }, other)).toBe("slower");
});
