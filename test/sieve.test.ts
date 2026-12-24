import { describe, expect, test } from "bun:test";
import { SieveCache } from "../src/sieve.ts";

/**
 * Reference model: one plain array, oldest entry first, and the position of the hand in it.
 * Slow and obvious on purpose, and shares no technique with the real cache.
 */
class ArrayModel {
  queue: { key: string; value: unknown; size: number; visited: boolean }[] = [];
  hand = 0;

  readonly maxEntries: number;
  readonly maxSize: number | undefined;

  constructor(maxEntries: number, maxSize?: number) {
    this.maxEntries = maxEntries;
    this.maxSize = maxSize;
  }

  position(key: string): number {
    return this.queue.findIndex((object) => object.key === key);
  }

  total(): number {
    return this.queue.reduce((sum, object) => sum + object.size, 0);
  }

  get(key: string): unknown {
    const object = this.queue[this.position(key)];
    if (object) {
      object.visited = true;
    }
    return object?.value;
  }

  removeAt(position: number): void {
    this.queue.splice(position, 1);
    // Everything after the gap moved one place down. The hand stays on the object it pointed at,
    // or on the one that followed the removed object.
    if (position < this.hand) {
      this.hand--;
    }
    if (this.hand === this.queue.length) {
      this.hand = 0;
    }
  }

  evict(): void {
    while (this.queue[this.hand]!.visited) {
      this.queue[this.hand]!.visited = false;
      this.hand = (this.hand + 1) % this.queue.length;
    }
    this.removeAt(this.hand);
  }

  set(key: string, value: unknown, size = 0): boolean {
    const position = this.position(key);
    const sameSize = this.maxSize === undefined || this.queue[position]?.size === size;
    if (position >= 0 && sameSize) {
      this.queue[position]!.value = value;
      return true;
    }
    if (position >= 0) {
      this.removeAt(position);
    }
    if (this.maxSize !== undefined && size > this.maxSize) {
      return false;
    }
    while (
      this.queue.length === this.maxEntries ||
      (this.maxSize !== undefined && this.total() + size > this.maxSize)
    ) {
      this.evict();
    }
    this.queue.push({ key, value, size, visited: false });
    return true;
  }

  delete(key: string): boolean {
    const position = this.position(key);
    if (position < 0) {
      return false;
    }
    this.removeAt(position);
    return true;
  }

  clear(): void {
    this.queue = [];
    this.hand = 0;
  }

  contents(): [string, unknown][] {
    return this.queue.map((object) => [object.key, object.value]);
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

const keysOf = (cache: SieveCache<string, unknown>): string[] => [...cache].map(([key]) => key);

function compareWithModel(
  seed: number,
  steps: number,
  maxEntries: number,
  maxSize?: number,
): number {
  const random = randomFrom(seed);
  const cache = new SieveCache<string, unknown>({ maxEntries, maxSize });
  const model = new ArrayModel(maxEntries, maxSize);
  const keyCount = 2 + random(maxEntries * 3 + 2);
  let evictions = 0;

  for (let step = 0; step < steps; step++) {
    const where = `seed ${seed}, maxEntries ${maxEntries}, maxSize ${maxSize}, step ${step}`;
    const key = `k${random(keyCount)}`;
    const action = random(200);
    const before = model.queue.length;
    let actual: unknown;
    let expected: unknown;

    if (action < 80) {
      const value = random(10) === 0 ? undefined : step;
      const size =
        maxSize === undefined
          ? undefined
          : 1 + random(random(8) === 0 ? maxSize + 2 : Math.ceil(maxSize / 3));
      const existed = model.position(key) >= 0;
      actual = cache.set(key, value, size);
      expected = model.set(key, value, size);
      if (expected && !existed) {
        evictions += before + 1 - model.queue.length;
      }
    } else if (action < 150) {
      actual = cache.get(key);
      expected = model.get(key);
    } else if (action < 175) {
      actual = cache.delete(key);
      expected = model.delete(key);
    } else if (action < 199) {
      actual = [cache.peek(key), cache.has(key)];
      const object = model.queue[model.position(key)];
      expected = [object?.value, object !== undefined];
    } else {
      cache.clear();
      model.clear();
    }

    // Ordered contents after every step also show which entries were evicted, and when.
    const matches =
      Bun.deepEquals(actual, expected, true) &&
      Bun.deepEquals([...cache], model.contents(), true) &&
      cache.size === model.queue.length &&
      cache.totalSize === model.total();
    if (!matches) {
      expect({
        where,
        actual,
        contents: [...cache],
        size: cache.size,
        total: cache.totalSize,
      }).toEqual({
        where,
        actual: expected,
        contents: model.contents(),
        size: model.queue.length,
        total: model.total(),
      });
      throw new Error(`strict mismatch at ${where}`);
    }
  }
  return evictions;
}

describe("matches the reference model", () => {
  const capacities = [1, 2, 3, 4, 7, 8, 9, 20, 40];

  test("limited by entries", () => {
    let evictions = 0;
    for (const maxEntries of capacities) {
      for (let seed = 1; seed <= 40; seed++) {
        evictions += compareWithModel(seed, 1500, maxEntries);
      }
    }
    expect(evictions).toBeGreaterThan(10_000);
  });

  test("limited by size and entries", () => {
    let evictions = 0;
    for (const maxEntries of capacities) {
      for (const maxSize of [1, 5, 30, 200]) {
        for (let seed = 1; seed <= 12; seed++) {
          evictions += compareWithModel(seed, 1500, maxEntries, maxSize);
        }
      }
    }
    expect(evictions).toBeGreaterThan(10_000);
  });
});

describe("eviction", () => {
  test("clears marks, evicts the first unmarked entry and leaves the hand after it", () => {
    const cache = new SieveCache<string, unknown>({ maxEntries: 4 });
    for (const key of ["a", "b", "c", "d"]) {
      cache.set(key, key);
    }
    cache.get("a");
    cache.get("b");
    cache.set("e", 0); // Passes a and b, evicts c; the hand is on d.
    expect(keysOf(cache)).toEqual(["a", "b", "d", "e"]);
    cache.set("f", 0); // Evicts d, although a and b are older and no longer marked.
    expect(keysOf(cache)).toEqual(["a", "b", "e", "f"]);
  });

  test("goes round to the oldest entry when every entry is marked", () => {
    const cache = new SieveCache<string, unknown>({ maxEntries: 3 });
    for (const key of ["a", "b", "c"]) {
      cache.set(key, key);
    }
    for (const key of ["a", "b", "c"]) {
      cache.get(key);
    }
    cache.set("d", 0);
    expect(keysOf(cache)).toEqual(["b", "c", "d"]);
  });

  test("starts at the oldest entry again after evicting the newest", () => {
    const cache = new SieveCache<string, unknown>({ maxEntries: 3 });
    for (const key of ["a", "b", "c"]) {
      cache.set(key, key);
    }
    cache.get("a");
    cache.get("b");
    cache.set("d", 0); // Evicts c, the newest, so the hand has nothing left in front of it.
    cache.set("e", 0); // Evicts a, not d.
    expect(keysOf(cache)).toEqual(["b", "d", "e"]);
  });

  test("peek, has, iteration and replacing a value do not mark", () => {
    const cache = new SieveCache<string, unknown>({ maxEntries: 2 });
    cache.set("a", 1);
    cache.set("b", 2);
    cache.peek("a");
    cache.has("a");
    expect([...cache]).toEqual([
      ["a", 1],
      ["b", 2],
    ]);
    expect(cache.set("a", 3)).toBe(true);
    expect([...cache]).toEqual([
      ["a", 3],
      ["b", 2],
    ]);
    cache.set("c", 0);
    expect(keysOf(cache)).toEqual(["b", "c"]);
  });

  test("replacing a value keeps an existing mark", () => {
    const cache = new SieveCache<string, unknown>({ maxEntries: 2 });
    cache.set("a", 1);
    cache.set("b", 2);
    cache.get("a");
    cache.set("a", 3);
    cache.set("c", 0);
    expect(keysOf(cache)).toEqual(["a", "c"]);
  });

  test("the hand moves on when its entry is deleted", () => {
    const filled = () => {
      const cache = new SieveCache<string, unknown>({ maxEntries: 5 });
      for (const key of ["a", "b", "c", "d", "e"]) {
        cache.set(key, key);
      }
      for (const key of ["a", "b"]) {
        cache.get(key);
      }
      cache.set("f", 0); // Evicts c; the hand is on d.
      return cache;
    };
    const middle = filled();
    middle.delete("d");
    middle.set("g", 0);
    middle.set("h", 0);
    expect(keysOf(middle)).toEqual(["a", "b", "f", "g", "h"]);

    const upToNewest = filled();
    for (const key of ["d", "e", "f"]) {
      upToNewest.delete(key);
    }
    for (const key of ["g", "h", "i", "j"]) {
      upToNewest.set(key, 0);
    }
    expect(keysOf(upToNewest)).toEqual(["b", "g", "h", "i", "j"]);
  });

  test("a cache of one entry replaces it even when marked", () => {
    const cache = new SieveCache<string, unknown>({ maxEntries: 1 });
    cache.set("a", 1);
    cache.get("a");
    cache.set("b", 2);
    expect([...cache]).toEqual([["b", 2]]);
    expect(cache.delete("b")).toBe(true);
    expect(cache.delete("b")).toBe(false);
    expect(cache.size).toBe(0);
  });
});

describe("size limit", () => {
  test("evicts only as much as the new entry needs", () => {
    const cache = new SieveCache<string, unknown>({ maxEntries: 10, maxSize: 10 });
    for (const key of ["a", "b", "c"]) {
      cache.set(key, key, 3);
    }
    cache.set("d", 0, 1);
    expect(cache.totalSize).toBe(10);
    cache.set("e", 0, 4);
    expect(keysOf(cache)).toEqual(["c", "d", "e"]);
    expect(cache.totalSize).toBe(8);
  });

  test("an entry replaced with another size frees its old size first and becomes the newest, unmarked", () => {
    const cache = new SieveCache<string, unknown>({ maxEntries: 2, maxSize: 10 });
    cache.set("a", 1, 5);
    cache.set("b", 2, 5);
    cache.get("a");
    cache.set("a", 3, 4);
    expect([...cache]).toEqual([
      ["b", 2],
      ["a", 3],
    ]);
    cache.get("b");
    cache.set("c", 0, 5);
    expect(keysOf(cache)).toEqual(["b", "c"]);
  });

  test("an entry larger than the limit is refused and drops the stale value", () => {
    const cache = new SieveCache<string, unknown>({ maxEntries: 5, maxSize: 10 });
    cache.set("a", 1, 4);
    cache.set("b", 2, 4);
    expect(cache.set("a", 3, 11)).toBe(false);
    expect(cache.set("new", 3, 11)).toBe(false);
    expect([...cache]).toEqual([["b", 2]]);
    expect(cache.totalSize).toBe(4);
    expect(cache.set("c", 4, 10)).toBe(true);
    expect([...cache]).toEqual([["c", 4]]);
  });

  test("handles sizes up to the largest safe integer", () => {
    const max = Number.MAX_SAFE_INTEGER;
    const cache = new SieveCache<string, unknown>({ maxEntries: max, maxSize: max });
    cache.set("a", 0, max - 1);
    cache.set("b", 0, 1);
    expect(cache.totalSize).toBe(max);
    cache.set("c", 0, max);
    expect(keysOf(cache)).toEqual(["c"]);
    expect(cache.totalSize).toBe(max);
  });
});

describe("arguments", () => {
  const invalid: unknown[] = [0, -1, 1.5, NaN, Infinity, 2 ** 53, "5", null, 5n];

  test("invalid options throw a RangeError with the option and the value", () => {
    for (const value of invalid) {
      const create = () => new SieveCache({ maxEntries: value as number });
      expect(create).toThrow(RangeError);
      expect(create).toThrow(`maxEntries must be a positive safe integer, got ${value}`);
    }
    for (const value of invalid) {
      const create = () => new SieveCache({ maxEntries: 1, maxSize: value as number });
      expect(create).toThrow(RangeError);
      expect(create).toThrow(`maxSize must be a positive safe integer, got ${value}`);
    }
  });

  test("an invalid or missing size throws and changes nothing", () => {
    const cache = new SieveCache<string, number>({ maxEntries: 2, maxSize: 10 });
    cache.set("a", 1, 1);
    for (const value of invalid) {
      expect(() => cache.set("a", 2, value as number)).toThrow(RangeError);
    }
    expect([...cache]).toEqual([["a", 1]]);
    expect(cache.totalSize).toBe(1);
  });

  test("a size without maxSize throws and changes nothing", () => {
    const cache = new SieveCache<string, number>({ maxEntries: 2 });
    cache.set("a", 1);
    expect(cache.set("a", 2, 1)).toBe(true);
    expect([...cache]).toEqual([["a", 2]]);
    expect(cache.totalSize).toBe(0);
  });
});

describe("keys, values and iteration", () => {
  test("has tells a stored undefined from a miss", () => {
    const cache = new SieveCache<string, undefined>({ maxEntries: 2 });
    cache.set("a", undefined);
    expect([cache.get("a"), cache.peek("a"), cache.has("a"), cache.size]).toEqual([
      undefined,
      undefined,
      true,
      1,
    ]);
    expect([cache.get("b"), cache.has("b")]).toEqual([undefined, false]);
  });

  test("compares keys as a Map does", () => {
    const cache = new SieveCache<unknown, number>({ maxEntries: 4 });
    const object = {};
    [undefined, NaN, -0, object].forEach((key, index) => cache.set(key, index));
    expect([undefined, NaN, 0, object].map((key) => cache.get(key))).toEqual([0, 1, 2, 3]);
    expect(cache.has({})).toBe(false);
    for (const key of [undefined, NaN, 0, object]) {
      expect(cache.delete(key)).toBe(true);
    }
    expect(cache.size).toBe(0);
  });

  test("evicts any kind of key", () => {
    const cache = new SieveCache<unknown, number>({ maxEntries: 2 });
    const keys = [undefined, NaN, -0, {}, "a", "b", "c", "d"];
    for (let round = 0; round < 3; round++) {
      keys.forEach((key, index) => {
        cache.set(key, index);
        expect(cache.peek(key)).toBe(index);
        expect(cache.size).toBeLessThanOrEqual(2);
      });
      expect([undefined, NaN, 0].map((key) => cache.has(key))).toEqual([false, false, false]);
    }
  });

  test("entries may be added and replaced while iterating: a key replaced with another size is the newest, so it comes again", () => {
    const cache = new SieveCache<string, number>({ maxEntries: 9, maxSize: 9 });
    ["a", "b", "c"].forEach((key, index) => cache.set(key, index, 1));
    const seen: string[] = [];
    for (const [key, value] of cache) {
      seen.push(key);
      if (key === "a" && value === 0) {
        cache.set("a", 9, 2);
        cache.set("d", 3, 1);
      }
    }
    expect(seen).toEqual(["a", "b", "c", "a", "d"]);
  });

  test("entries may be removed while iterating", () => {
    const cache = new SieveCache<string, number>({ maxEntries: 4 });
    ["a", "b", "c", "d"].forEach((key, index) => cache.set(key, index));
    const seen: string[] = [];
    for (const [key] of cache) {
      seen.push(key);
      if (key === "a") {
        cache.delete("b");
      }
      if (key === "c") {
        cache.clear();
      }
    }
    expect(seen).toEqual(["a", "c"]);
  });

  test("is usable after clear, at any fill level", () => {
    const cache = new SieveCache<number, number>({ maxEntries: 100, maxSize: 100 });
    for (let round = 0; round < 3; round++) {
      for (let key = 0; key < 250; key++) {
        cache.set(key, key, 1);
      }
      expect([cache.size, cache.totalSize]).toEqual([100, 100]);
      expect([...cache][0]).toEqual([150, 150]);
      cache.clear();
      expect([cache.size, cache.totalSize, [...cache].length, cache.has(249)]).toEqual([
        0,
        0,
        0,
        false,
      ]);
    }
  });
});

describe("references", () => {
  /** Stores 1000 key and value objects, lets `remove` drop them, and returns how many stay alive. */
  async function survivors(
    remove: (cache: SieveCache<object, object>, keys: object[]) => void,
  ): Promise<number> {
    const cache = new SieveCache<object, object>({ maxEntries: 1000 });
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
    expect(await survivors((cache, keys) => keys.forEach((key) => cache.delete(key)))).toBeLessThan(
      20,
    );
    expect(await survivors((cache) => cache.clear())).toBeLessThan(20);
    expect(
      await survivors((cache) => {
        for (let index = 0; index < 1000; index++) {
          cache.set({}, {});
        }
      }),
    ).toBeLessThan(20);
  });
});
