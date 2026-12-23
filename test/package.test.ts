// The package as an application gets it: built, packed, installed by name and bundled.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { version } from "../package.json";

const root = resolve(import.meta.dir, "..");
let folder: string;

function run(cwd: string, ...command: string[]): string {
  const result = Bun.spawnSync(command, { cwd, stderr: "pipe" });
  if (!result.success) {
    throw new Error(`${command.join(" ")}\n${result.stdout}\n${result.stderr}`);
  }
  return result.stdout.toString();
}

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "taloncache-"));
  // Packing must build: without that, a fresh clone would give a package without code.
  rmSync(join(root, "dist"), { recursive: true, force: true });
  run(root, process.execPath, "pm", "pack", "--destination", folder);
  const installed = join(folder, "node_modules", "taloncache");
  mkdirSync(installed, { recursive: true });
  run(folder, "tar", "-xzf", `taloncache-${version}.tgz`, "-C", installed, "--strip-components=1");
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

const program = `
import { LruCache, SieveCache, TalonCache } from "taloncache";
import { LruCache as Lru } from "taloncache/lru";
import { SieveCache as Sieve } from "taloncache/sieve";
import { TalonCache as Talon } from "taloncache/talon";
const kept = [LruCache, SieveCache, TalonCache].map((Cache) => {
  const cache = new Cache({ maxEntries: 10, maxSize: 100 });
  for (let key = 0; key < 100; key++) cache.set(key, key, 20);
  return [cache.size, cache.totalSize, cache.get(99)].join();
});
console.log(kept.join(" "), Lru === LruCache, Sieve === SieveCache, Talon === TalonCache);
`;

test.each([["bun"], ["node"]])("the built package runs in %s", (runtime) => {
  writeFileSync(join(folder, "app.mjs"), program);
  const command = runtime === "bun" ? process.execPath : runtime;
  expect(run(folder, command, "app.mjs")).toBe("5,100,99 5,100,99 5,100,99 true true true\n");
});

test("a bundle holds only the cache it imports", async () => {
  const bundle = async (name: string): Promise<string> => {
    const entry = join(folder, `${name}.mjs`);
    writeFileSync(entry, `import { ${name} } from "taloncache"; console.log(${name});`);
    const result = await Bun.build({ entrypoints: [entry] });
    return (await result.outputs[0]?.text()) ?? "";
  };
  const names = ["LruCache", "SieveCache", "TalonCache"];
  for (const name of names) {
    const code = await bundle(name);
    expect(names.filter((other) => code.includes(`class ${other}`))).toEqual([name]);
  }
});
