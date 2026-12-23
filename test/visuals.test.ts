// SVG accessibility, WCAG AA contrast, and reproducible banner generator tests.
import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_CONFIG, generateBanners, resolveTheme } from "../scripts/make-banners.mjs";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const assetsDir = join(rootDir, "docs", "assets");
const BANNER_FILES = ["banner-dark.svg", "banner-light.svg", "social-preview.svg"];
const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function relativeLuminance(hex: string): number {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  expect(m).not.toBeNull();
  const [r, g, b] = [m![1]!, m![2]!, m![3]!].map((part) => {
    const s = Number.parseInt(part, 16) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test('every generated banner SVG has role="img", unique title/desc ids, no <tspan>, and no NaN', () => {
  const seenIds = new Set<string>();
  for (const file of BANNER_FILES) {
    const svg = readFileSync(join(assetsDir, file), "utf8");
    expect(svg, `${file}: missing role="img"`).toMatch(/\brole="img"/);
    expect(svg, `${file}: avoid <tspan> overlap`).not.toContain("<tspan");
    expect(svg, `${file}: contains NaN`).not.toMatch(/\bNaN\b/);
    const labelledBy = /\baria-labelledby="([^"]+)"/.exec(svg);
    expect(labelledBy?.[1], `${file}: missing aria-labelledby`).toBeTruthy();
    const [titleId, descId] = labelledBy![1]!.trim().split(/\s+/);
    expect(titleId && descId, `${file}: aria-labelledby must name title and desc ids`).toBeTruthy();
    expect(seenIds.has(titleId!), `duplicate SVG title id: ${titleId}`).toBe(false);
    expect(seenIds.has(descId!), `duplicate SVG desc id: ${descId}`).toBe(false);
    seenIds.add(titleId!);
    seenIds.add(descId!);
    expect(svg).toMatch(new RegExp(`<title id="${titleId}">[^<]+</title>`));
    expect(svg).toMatch(new RegExp(`<desc id="${descId}">[^<]+</desc>`));
  }
});

test("dark and light banner theme pairs meet WCAG AA contrast (>= 4.5:1)", () => {
  for (const mode of ["dark", "light"] as const) {
    const t = resolveTheme(mode, DEFAULT_CONFIG.accent);
    const pairs: Array<[string, string, string]> = [
      ["brandStart on bgStart", t.brandStart, t.bgStart],
      ["brandMid on bgMid", t.brandMid, t.bgMid],
      ["brandEnd on bgEnd", t.brandEnd, t.bgEnd],
      ["tagline on bgStart", t.tagline, t.bgStart],
      ["pillText on pillBg", t.pillText, t.pillBg],
      ["facts on bgEnd", t.facts, t.bgEnd],
      ["repoUrl on bgEnd", t.repoUrl, t.bgEnd],
    ];
    for (const [label, fg, bg] of pairs) {
      const ratio = contrastRatio(fg, bg);
      expect(ratio, `${mode} ${label} (${fg} on ${bg})`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("committed SVG banners match scripts/make-banners.mjs output and README references them", () => {
  const dir = mkdtempSync(join(tmpdir(), "banners-"));
  temps.push(dir);
  const generated = generateBanners({ outDir: dir, renderPng: false });
  expect(generated).toEqual(BANNER_FILES);

  const expectedViewBoxes: Record<string, string> = {
    "banner-dark.svg": "0 0 1280 320",
    "banner-light.svg": "0 0 1280 320",
    "social-preview.svg": "0 0 1280 640",
  };
  for (const file of generated) {
    const committed = readFileSync(join(assetsDir, file), "utf8");
    expect(committed, `docs/assets/${file} differs from scripts/make-banners.mjs output`).toBe(
      readFileSync(join(dir, file), "utf8"),
    );
    expect(committed, `docs/assets/${file} viewBox`).toContain(
      `viewBox="${expectedViewBoxes[file]}"`,
    );
  }

  const pngPath = join(assetsDir, "social-preview.png");
  if (existsSync(pngPath)) {
    const png = readFileSync(pngPath);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(png.toString("ascii", 12, 16)).toBe("IHDR");
    expect(png.readUInt32BE(16)).toBe(1280);
    expect(png.readUInt32BE(20)).toBe(640);
  }

  const repoName = DEFAULT_CONFIG.repoUrl?.split("/").at(-1) ?? DEFAULT_CONFIG.name;
  const escapedRepo = repoName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const readme = readFileSync(join(rootDir, "README.md"), "utf8");
  expect(readme).toMatch(
    new RegExp(
      `srcset="(?:https://raw\\.githubusercontent\\.com/bompus/${escapedRepo}/HEAD/)?docs/assets/banner-dark\\.svg\\?v=\\d+"`,
    ),
  );
  expect(readme).toMatch(/src="docs\/assets\/banner-light\.svg\?v=\d+"/);
});
