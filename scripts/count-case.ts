// Repeats one case many times, for scripts/count.ts, which counts the instructions of this process. Runs in Bun and in
// Node, with the dist/ of any version: `<dist> <cache> <case> <turns>`. With 0 turns, it only prepares the case.
import path from "node:path";
import type { SieveCache } from "../src/index.ts";

/** What the cases use, which is the same in every cache. */
type Cache = Pick<SieveCache<string, number>, "get" | "set" | "delete" | "entries" | "size">;
type Make = (limits: { maxEntries?: number; maxSize?: number }) => Cache;

const ENTRIES = 5000;
/** Ten times as many keys as entries. */
const keys = Array.from({ length: ENTRIES * 10 }, (_, index) => `product:${index}`);
const sizeOf = (index: number): number => 1 + ((index * 7919) % 199);

/** Which key each request asks for: a few very often and most of them rarely. The same in every run. */
const requests = ((): Uint32Array => {
  let state = 1337;
  return Uint32Array.from({ length: 200_000 }, () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor(keys.length * (state / 2 ** 32) ** 4);
  });
})();

/** Asks for the next 10,000 keys, and sets each one that is missing. */
function load(cache: Cache, isSized: boolean): () => number {
  let next = 0;
  return () => {
    let hits = 0;
    for (let end = next + 10_000; next < end; next++) {
      const index = requests[next]!;
      const key = keys[index]!;
      if (cache.get(key) === undefined) {
        cache.set(key, index, isSized ? sizeOf(index) : undefined);
      } else {
        hits += 1;
      }
    }
    next %= requests.length;
    return hits;
  };
}

function filled(cache: Cache, isSized = false): Cache {
  for (let index = 0; index < ENTRIES; index++) {
    cache.set(keys[index]!, index, isSized ? sizeOf(index) : undefined);
  }
  return cache;
}

/** Each case prepares its caches and returns one turn. */
const CASES: Readonly<Record<string, (make: Make) => () => number>> = {
  "read stored": (make) => {
    const cache = filled(make({ maxEntries: ENTRIES }));
    return () => {
      let sum = 0;
      for (let index = 0; index < ENTRIES; index++) {
        sum += cache.get(keys[index]!)!;
      }
      return sum;
    };
  },
  "entry limit": (make) => load(make({ maxEntries: ENTRIES }), false),
  "size limit": (make) => load(make({ maxSize: ENTRIES * 100 }), true),
  "both limits": (make) => load(make({ maxEntries: ENTRIES, maxSize: ENTRIES * 100 }), true),
  "only new keys": (make) => {
    const cache = make({ maxEntries: ENTRIES });
    return () => {
      let stored = 0;
      for (let index = 0; index < keys.length; index++) {
        stored += Number(cache.set(keys[index]!, index));
      }
      return stored;
    };
  },
  fill: (make) => () => filled(make({ maxEntries: ENTRIES })).size,
  "new values": (make) => {
    const cache = filled(make({ maxEntries: ENTRIES }));
    let turn = 0;
    return () => {
      turn += 1;
      let stored = 0;
      for (let index = 0; index < ENTRIES; index++) {
        stored += Number(cache.set(keys[index]!, index + turn));
      }
      return stored;
    };
  },
  "new sizes": (make) => {
    const cache = filled(make({ maxSize: ENTRIES * 200 }), true);
    let turn = 0;
    return () => {
      turn += 1;
      let stored = 0;
      for (let index = 0; index < ENTRIES; index++) {
        stored += Number(cache.set(keys[index]!, index, sizeOf(index + turn)));
      }
      return stored;
    };
  },
  "delete and set": (make) => {
    const cache = filled(make({ maxEntries: ENTRIES }));
    return () => {
      let deleted = 0;
      for (let index = 0; index < ENTRIES; index += 3) {
        deleted += Number(cache.delete(keys[index]!));
        cache.set(keys[index]!, index);
      }
      return deleted;
    };
  },
  "go through all": (make) => {
    const cache = filled(make({ maxEntries: ENTRIES }));
    return () => {
      let sum = 0;
      for (const [, value] of cache.entries()) {
        sum += value;
      }
      return sum;
    };
  },
};

const [dist = "", cacheName = "", name = "", turns = "0"] = process.argv.slice(2);
const Chosen: (new (limits: Parameters<Make>[0]) => Cache) | undefined = (
  await import(path.join(dist, "index.js"))
)[cacheName];
const turn = Chosen && CASES[name]?.((limits) => new Chosen(limits));
if (turn === undefined) {
  throw new Error(`There is no case "${cacheName}, ${name}".`);
}
let used = 0;
for (let count = 0; count < Number(turns); count++) {
  used += turn();
  // Now and then, so that the runtime can compile the code in between.
  if (count % Math.ceil(Number(turns) / 100) === 0) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
}
if (used === 0 && Number(turns) > 0) {
  throw new Error("The case did nothing.");
}
