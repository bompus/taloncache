// The figures of metrics.json, which compares a version with the one before it: `bun bench/metric.ts <copy of a
// version> size`, or `<copy> speed|memory bun|node`. The version is built before. Prints one JSON object.
import { existsSync, readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";

const [version = "", what = "", runtime = ""] = process.argv.slice(2);
const dist = path.resolve(version, "dist");
const CACHES = { TalonCache: "talon", SieveCache: "sieve", LruCache: "lru" };
/** Each process compiles the same code a little differently, so each figure is the middle of this many. */
const PROCESSES = { speed: 5, memory: 3 };
// On a processor with fast and slow cores, the place of a process would decide its time.
const FAST = "/sys/devices/cpu_core/cpus";
const pin = existsSync(FAST) ? ["taskset", "-c", readFileSync(FAST, "utf8").trim()] : [];
type Row = Readonly<Record<string, number>>;

function inChild(cache: string): Row {
  const program = runtime === "node" ? ["node", "--expose-gc"] : [process.execPath];
  const file = path.join(import.meta.dir, "metric-case.ts");
  const child = Bun.spawnSync([...pin, ...program, file, dist, cache, what], { stderr: "pipe" });
  if (!child.success) {
    throw new Error(`${cache}: ${child.stderr.toString()}`);
  }
  return JSON.parse(child.stdout.toString()) as Row;
}

function inProcesses(times: number): Row {
  const values: Record<string, number[]> = {};
  for (let turn = 0; turn < times; turn++) {
    for (const cache of Object.keys(CACHES)) {
      for (const [name, value] of Object.entries(inChild(cache))) {
        (values[name] ??= []).push(value);
      }
    }
  }
  return Object.fromEntries(
    Object.entries(values).map(([name, all]) => [
      name,
      all.toSorted((one, other) => one - other)[all.length >> 1]!,
    ]),
  );
}

/** In bytes, of what an application loads and of what npm installs. */
async function size(): Promise<Row> {
  const result: Record<string, number> = {};
  for (const [name, file] of Object.entries({ "all caches": "index", ...CACHES })) {
    const built = await Bun.build({
      entrypoints: [path.join(dist, `${file}.js`)],
      minify: true,
      target: "browser",
    });
    const code = new Uint8Array((await built.outputs[0]?.arrayBuffer()) ?? new ArrayBuffer());
    if (code.length === 0) {
      throw new Error(`${file}.js was not built`);
    }
    result[`bundle, ${name}, minified`] = code.length;
    result[`bundle, ${name}, minified and gzip`] = Bun.gzipSync(code, { level: 9 }).length;
  }
  const files = (await readdir(dist)).filter((one) => /\.(?:js|d\.ts)$/.test(one));
  result["JavaScript and types in the package"] = files.reduce(
    (sum, one) => sum + Bun.file(path.join(dist, one)).size,
    0,
  );
  return result;
}

const isTimes = (name: string): name is keyof typeof PROCESSES => Object.hasOwn(PROCESSES, name);
if (
  !existsSync(path.join(dist, "index.js")) ||
  !(what === "size" || (isTimes(what) && ["bun", "node"].includes(runtime)))
) {
  console.error("usage: bun bench/metric.ts <built copy> size, or speed|memory bun|node");
  process.exit(2);
}
console.log(JSON.stringify(isTimes(what) ? inProcesses(PROCESSES[what]) : await size()));
