import { describe, expect, test } from "bun:test";
import { LruCache } from "../src/lru.ts";

/** Reference model: one plain array, least recently used entry first. Slow and obvious on purpose. */
class ArrayModel {
  queue: { key: string; value: unknown; size: number }[] = [];

  readonly maxEntries: number;
  readonly maxSize: number | undefined;

  constructor(maxEntries: number, maxSize?: number) {
    this.maxEntries = maxEntries;
    this.maxSize = maxSize;
  }

  find(key: string) {
    return this.queue.find((entry) => entry.key === key);
  }

  has(key: string): boolean {
    return this.queue.some((entry) => entry.key === key);
  }

  total(): number {
    return this.queue.reduce((sum, entry) => sum + entry.size, 0);
  }

  delete(key: string): boolean {
    const before = this.queue.length;
    this.queue = this.queue.filter((entry) => entry.key !== key);
    return this.queue.length < before;
  }

  get(key: string): unknown {
    const entry = this.find(key);
    if (entry) {
      this.delete(key);
      this.queue.push(entry);
    }
    return entry?.value;
  }

  set(key: string, value: unknown, size = 0): boolean {
    this.delete(key);
    if (size > (this.maxSize ?? Infinity)) {
      return false;
    }
    this.queue.push({ key, value, size });
    while (this.queue.length > this.maxEntries || this.total() > (this.maxSize ?? Infinity)) {
      this.queue.shift();
    }
    return true;
  }

  contents(): [string, unknown][] {
    return this.queue.map((entry) => [entry.key, entry.value]);
  }
}

/** Seeded generator (a 32-bit linear congruential one), so a failure can be replayed. */
function randomFrom(seed: number): (below: number) => number {
  let state = seed >>> 0;
  return (below) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

/** Runs random calls on the cache and the model. Returns how many entries were evicted. */
function compareWithModel(seed: number, maxEntries: number, maxSize?: number): number {
  const random = randomFrom(seed);
  const cache = new LruCache<string, unknown>({ maxEntries, maxSize });
  const model = new ArrayModel(maxEntries, maxSize);
  const keyCount = 2 + random(maxEntries * 3 + 2);
  let evictions = 0;

  for (let step = 0; step < 1500; step++) {
    const key = `k${random(keyCount)}`;
    const action = random(200);
    let actual: unknown;
    let expected: unknown;

    if (action < 80) {
      const value = random(10) === 0 ? undefined : step;
      const size =
        maxSize === undefined
          ? undefined
          : 1 + random(random(8) === 0 ? maxSize + 2 : Math.ceil(maxSize / 3));
      const others = model.queue.length - (model.has(key) ? 1 : 0);
      actual = cache.set(key, value, size);
      expected = model.set(key, value, size);
      evictions += expected ? others + 1 - model.queue.length : 0;
    } else if (action < 150) {
      actual = cache.get(key);
      expected = model.get(key);
    } else if (action < 175) {
      actual = cache.delete(key);
      expected = model.delete(key);
    } else if (action < 199) {
      actual = [cache.peek(key), cache.has(key)];
      expected = [model.find(key)?.value, model.has(key)];
    } else {
      cache.clear();
      model.queue = [];
    }

    // Ordered contents after every step also show which entries were evicted, and when.
    const found = [actual, [...cache], cache.size, cache.totalSize];
    const wanted = [expected, model.contents(), model.queue.length, model.total()];
    if (!Bun.deepEquals(found, wanted, true)) {
      const where = `seed ${seed}, maxEntries ${maxEntries}, maxSize ${maxSize}, step ${step}`;
      expect({ where, found }).toStrictEqual({ where, found: wanted });
    }
  }
  return evictions;
}

const keysOf = (cache: LruCache<string, unknown>): string[] => [...cache].map(([key]) => key);

function filled(...keys: string[]): LruCache<string, unknown> {
  const cache = new LruCache<string, unknown>({ maxEntries: keys.length });
  keys.forEach((key) => cache.set(key, key));
  return cache;
}

describe("matches the reference model", () => {
  const capacities = [1, 2, 3, 4, 7, 8, 9, 20, 40];

  test("limited by entries", () => {
    let evictions = 0;
    for (const maxEntries of capacities) {
      for (let seed = 1; seed <= 40; seed++) {
        evictions += compareWithModel(seed, maxEntries);
      }
    }
    expect(evictions).toBeGreaterThan(10_000);
  });

  test("limited by size and entries", () => {
    let evictions = 0;
    for (const maxEntries of capacities) {
      for (const maxSize of [1, 5, 30, 200]) {
        for (let seed = 1; seed <= 12; seed++) {
          evictions += compareWithModel(seed, maxEntries, maxSize);
        }
      }
    }
    expect(evictions).toBeGreaterThan(10_000);
  });
});

describe("order", () => {
  test("get and set make an entry the newest; peek, has and iterating do not", () => {
    const cache = filled("a", "b", "c", "d");
    cache.get("a");
    cache.set("b", 0);
    cache.peek("c");
    cache.has("c");
    expect(keysOf(cache)).toEqual(["c", "d", "a", "b"]);
    cache.set("e", 0);
    expect(keysOf(cache)).toEqual(["d", "a", "b", "e"]);
  });

  test("reading or replacing every entry while iterating visits each once", () => {
    const cache = filled("a", "b", "c");
    const seen: string[] = [];
    for (const [key] of cache) {
      seen.push(key);
      cache.get(key);
      cache.set(key, 0);
    }
    expect(seen).toEqual(["a", "b", "c"]);
  });

  test("iterating skips removed keys, even when their slot is taken, and shows current values", () => {
    const cache = filled("a", "b", "c", "d");
    const seen: unknown[] = [];
    for (const entry of cache) {
      seen.push(entry);
      if (entry[0] === "a") {
        cache.delete("b");
        cache.set("new", 0);
        cache.set("c", "changed");
      }
      if (entry[0] === "c") {
        cache.clear();
      }
    }
    expect(seen).toEqual([
      ["a", "a"],
      ["c", "changed"],
    ]);
  });
});

describe("arguments and keys", () => {
  const invalid: unknown[] = [0, -1, 1.5, NaN, Infinity, 2 ** 53, "5", null, 5n];

  test("invalid limits and sizes throw a RangeError and change nothing", () => {
    const cache = new LruCache<string, number>({ maxEntries: 2, maxSize: 10 });
    cache.set("a", 1, 1);
    for (const value of invalid as number[]) {
      const message = `must be a positive safe integer, got ${value}`;
      expect(() => new LruCache({ maxEntries: value })).toThrow(`maxEntries ${message}`);
      expect(() => new LruCache({ maxSize: value })).toThrow(`maxSize ${message}`);
      expect(() => cache.set("a", 2, value)).toThrow(new RangeError(`size ${message}`));
    }
    expect([...cache]).toEqual([["a", 1]]);
    expect(cache.totalSize).toBe(1);
  });

  test("handles sizes up to the largest safe integer", () => {
    const max = Number.MAX_SAFE_INTEGER;
    const cache = new LruCache<string, unknown>({ maxEntries: max, maxSize: max });
    cache.set("a", 0, max - 1);
    cache.set("b", 0, 1);
    expect(cache.totalSize).toBe(max);
    cache.set("c", 0, max);
    expect(keysOf(cache)).toEqual(["c"]);
    expect(cache.totalSize).toBe(max);
  });

  test("evicts any kind of key and compares keys as a Map does", () => {
    const cache = new LruCache<unknown, number>({ maxEntries: 2 });
    const keys = [undefined, NaN, -0, {}, "a", "b"];
    for (let round = 0; round < 3; round++) {
      keys.forEach((key, index) => {
        cache.set(key, index);
        expect(cache.get(key)).toBe(index);
        expect(cache.size).toBeLessThanOrEqual(2);
      });
      expect(keys.slice(0, 4).some((key) => cache.has(key))).toBe(false);
    }
    cache.set(-0, 1);
    expect([cache.has(0), cache.has({})]).toEqual([true, false]);
  });
});

/** Stores 1000 key and value objects, lets `remove` drop them, and returns how many stay alive. */
async function survivors(
  remove: (cache: LruCache<object, object>, keys: object[]) => void,
): Promise<number> {
  const cache = new LruCache<object, object>({ maxEntries: 1000 });
  const references: WeakRef<object>[] = [];
  (() => {
    const keys: object[] = [];
    for (let index = 0; index < 1000; index++) {
      const key = { index };
      const value = { payload: [index] };
      cache.set(key, value);
      keys.push(key);
      references.push(new WeakRef(key), new WeakRef(value));
    }
    remove(cache, keys);
  })();
  for (let round = 0; round < 5; round++) {
    await Bun.sleep(1); // WeakRef targets stay alive until the current job ends.
    Bun.gc(true);
  }
  const alive = references.filter((reference) => reference.deref() !== undefined).length;
  expect(cache.size).toBeLessThanOrEqual(1000); // Keeps the cache itself alive until here.
  return alive;
}

test("removed keys and values can be collected", async () => {
  // Control: nothing removed, so everything stays.
  expect(await survivors(() => {})).toBe(2000);
  // The collector scans the stack conservatively, so allow for a few stragglers.
  const deleted = await survivors((cache, keys) => keys.forEach((key) => cache.delete(key)));
  expect(deleted).toBeLessThan(20);
  expect(await survivors((cache) => cache.clear())).toBeLessThan(20);
  const evicted = await survivors((cache) => {
    for (let index = 0; index < 1000; index++) {
      cache.set({}, {});
    }
  });
  expect(evicted).toBeLessThan(20);
});
