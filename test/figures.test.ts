// The charts of the README and the benchmarks page match the saved results.
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { writeFigures } from "../scripts/make-figures.ts";

const root = resolve(import.meta.dir, "..");

test("every committed chart matches a fresh one and is shown on a page", () => {
  const pages = ["README.md", "docs/benchmarks.md"].map((file) =>
    readFileSync(join(root, file), "utf8"),
  );
  const folder = mkdtempSync(join(tmpdir(), "figures-"));
  try {
    for (const file of writeFigures(folder)) {
      const fresh = readFileSync(join(folder, file), "utf8");
      expect(readFileSync(join(root, "docs", "assets", file), "utf8")).toBe(fresh);
      expect(pages.some((page) => page.includes(`assets/${file}?v=`))).toBe(true);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
