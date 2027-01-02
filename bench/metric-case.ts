// One process of metric.ts, in Bun or in Node, with the dist/ of any version: `<dist> <cache> speed|memory`. Prints one
// JSON object.
import path from "node:path";
import { Bench } from "tinybench";
import { CASES, ENTRIES, type Cache, type Make } from "../scripts/count-cases.ts";

const [dist = "", cacheName = "", what = ""] = process.argv.slice(2);
const Chosen = (await import(path.join(dist, "index.js")))[cacheName] as new (
  limits: Parameters<Make>[0],
) => Cache;
const make: Make = (limits) => new Chosen(limits);
const runtime = "Bun" in globalThis ? "Bun" : "Node";
const label = (name: string): string => `${cacheName}, ${name}, ${runtime}`;

/** The cases that are timed, with the calls in one turn. */
const TIMED = {
  get: ["read stored", ENTRIES],
  "set a new value": ["new values", ENTRIES],
  "set a new key in a full cache": ["only new keys", ENTRIES * 10],
  "requests, entry limit": ["entry limit", 10_000],
  "requests, size limit": ["size limit", 10_000],
} as const;

/** Million calls per second. */
async function speed(): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const [name, [key, calls]] of Object.entries(TIMED)) {
    const turn = CASES[key]!(make);
    let used = 0;
    const bench = new Bench({ time: 120, warmupTime: 120 });
    const run = (): void => {
      used += turn();
    };
    bench.add(name, run, { async: false });
    await bench.run();
    const measured = bench.tasks[0]?.result;
    if (measured === undefined || !("latency" in measured) || used === 0) {
      throw new Error(`${name} has no result`);
    }
    result[label(name)] = calls / measured.latency.p50 / 1000;
  }
  return result;
}

/** Bytes that a cache takes for itself, as in docs/benchmarks.md: the keys and the values are not counted. */
async function memory(): Promise<Record<string, number>> {
  const jsc = runtime === "Bun" ? await import("bun:jsc") : undefined;
  const inUse = async (): Promise<number> => {
    // More than once: Node counts the memory of a discarded typed array as free only after the next collection.
    for (let turn = 0; turn < 3; turn++) {
      await new Promise((resolve) => {
        setTimeout(resolve, 1);
      });
      if (jsc === undefined) {
        (globalThis as unknown as { gc: () => void }).gc();
      } else {
        Bun.gc(true);
      }
    }
    if (jsc !== undefined) {
      return jsc.heapStats().heapSize;
    }
    const { heapUsed, external } = process.memoryUsage();
    return heapUsed + external;
  };
  const LIMIT = 100_000;
  const keys = Array.from({ length: LIMIT * 3 }, (_, index) => `product:${index}`);
  // Using a text as a key puts its pieces together, which would count for the first cache.
  const used = new Set(keys).size;
  const taken = async (maxEntries: number, count: number): Promise<number> => {
    const before = await inUse();
    const cache = make({ maxEntries });
    for (let index = 0; index < count; index++) {
      cache.set(keys[index]!, index);
    }
    const bytes = (await inUse()) - before;
    if (cache.size !== Math.min(maxEntries, count)) {
      throw new Error(`${cacheName} holds ${cache.size} entries`);
    }
    return bytes;
  };
  // The code of a cache and of this function takes memory too, when it runs for the first times.
  for (let turn = 0; turn < 40; turn++) {
    await taken(1_000_000, 100);
  }
  if (used !== keys.length) {
    throw new Error("the keys are not different");
  }
  return {
    [label("nearly empty, limit of 1,000,000")]: await taken(1_000_000, 100),
    [label("for each of 100,000 entries")]: (await taken(LIMIT, keys.length)) / LIMIT,
  };
}

const job = { speed, memory }[what];
if (job === undefined) {
  throw new Error(`There is no "${what}".`);
}
process.stdout.write(`${JSON.stringify(await job())}\n`);
