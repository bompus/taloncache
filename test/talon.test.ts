import { heapStats } from "bun:jsc";
import { describe, expect, test } from "bun:test";
import { TalonCache } from "../src/talon.ts";

interface Item {
  key: string;
  value: unknown;
  weight: number;
  visited: boolean;
  grace: number;
}

const weightOf = (items: Item[]): number => items.reduce((sum, item) => sum + item.weight, 0);
const without = (items: Item[], gone: Item): Item[] => items.filter((item) => item !== gone);

/**
 * Reference model, written from the description of the algorithm: plain arrays, oldest first, that
 * are searched and copied for every change. The hand is the item it points at, or null for the tail.
 */
class ArrayModel {
  first: Item[] = [];
  main: Item[] = [];
  ghosts: Item[] = [];
  hand: Item | null = null;
  mean = 0;
  /** Keys in the order in which the cache iterates. */
  known: string[] = [];
  /** How often each rule applied, so that the tests can prove that they reached it. */
  counts = { fromFirst: 0, fromMain: 0, promoted: 0, ghostHits: 0, graces: 0, trimmed: 0 };

  readonly maxEntries: number;
  readonly maxSize: number | undefined;

  readonly maxGrace: number;

  constructor(maxEntries: number, maxSize?: number, favor?: "hits" | "bytes") {
    this.maxGrace = favor === "bytes" ? 0 : 3;
    this.maxEntries = maxEntries;
    this.maxSize = maxSize;
  }

  residents(): Item[] {
    return [...this.first, ...this.main];
  }

  find(key: string): Item | undefined {
    return this.residents().find((item) => item.key === key);
  }

  has(key: string): boolean {
    return this.residents().some((item) => item.key === key);
  }

  total(): number {
    return this.maxSize === undefined ? 0 : weightOf(this.residents());
  }

  get(key: string): unknown {
    const item = this.find(key);
    if (item) {
      item.visited = true;
    }
    return item?.value;
  }

  afterInMain(item: Item): Item | null {
    return this.main[this.main.indexOf(item) + 1] ?? null;
  }

  removeResident(item: Item): void {
    if (this.hand === item) {
      this.hand = this.afterInMain(item);
    }
    this.first = without(this.first, item);
    this.main = without(this.main, item);
  }

  addGhost(item: Item): void {
    this.ghosts.push(item);
    while (
      this.ghosts.length > this.maxEntries ||
      weightOf(this.ghosts) > (this.maxSize ?? this.maxEntries)
    ) {
      this.ghosts.shift();
      this.counts.trimmed++;
    }
  }

  evictFromFirst(): void {
    while (this.first.length > 0) {
      const tail = this.first.shift()!;
      if (!tail.visited) {
        this.counts.fromFirst++;
        this.addGhost(tail);
        return;
      }
      this.counts.promoted++;
      this.main.push({ ...tail, visited: false, grace: 0 });
    }
    this.evictFromMain();
  }

  evictFromMain(): void {
    let item = this.hand ?? this.main[0]!;
    for (;;) {
      if (item.visited) {
        item.visited = false;
        item.grace = 0;
      } else if (item.grace < this.maxGrace && item.weight * [1, 2, 4][item.grace]! < this.mean) {
        item.grace++;
        this.counts.graces++;
      } else {
        break;
      }
      item = this.afterInMain(item) ?? this.main[0]!;
    }
    this.hand = item;
    this.removeResident(item);
    this.mean += (item.weight - this.mean) / 64;
    this.counts.fromMain++;
    this.addGhost(item);
  }

  makeRoom(weight: number): void {
    const limit = this.maxSize ?? this.maxEntries;
    for (;;) {
      const tooHeavy = weightOf(this.residents()) + weight > limit;
      const tooMany = this.residents().length >= this.maxEntries;
      if (!tooHeavy && !tooMany) {
        return;
      }
      // The queue may hold a tenth of the limit that was reached, and of the size if both were.
      const firstIsFull = tooHeavy
        ? weightOf(this.first) + weight > Math.floor(limit / 10)
        : this.first.length + 1 > Math.floor(this.maxEntries / 10);
      if (this.first.length > 0 && (firstIsFull || this.main.length === 0)) {
        this.evictFromFirst();
      } else {
        this.evictFromMain();
      }
    }
  }

  set(key: string, value: unknown, size?: number): boolean {
    const resident = this.find(key);
    if (resident && (this.maxSize === undefined || resident.weight === size)) {
      resident.value = value;
      return true;
    }
    if (resident) {
      this.removeResident(resident);
    }
    const weight = size ?? 1;
    if (this.maxSize !== undefined && weight > this.maxSize) {
      return this.changed(false);
    }

    const ghost = this.ghosts.find((item) => item.key === key);
    if (ghost) {
      this.ghosts = without(this.ghosts, ghost);
    }
    this.makeRoom(weight);
    const item = { key, value, weight, visited: false, grace: 0 };
    if (ghost) {
      this.counts.ghostHits++;
      this.main.push(item);
    } else {
      this.first.push(item);
    }
    return this.changed(true);
  }

  delete(key: string): boolean {
    const resident = this.find(key);
    if (resident) {
      this.removeResident(resident);
    }
    this.ghosts = this.ghosts.filter((item) => item.key !== key);
    return this.changed(resident !== undefined);
  }

  clear(): void {
    this.first = [];
    this.main = [];
    this.ghosts = [];
    this.hand = null;
    this.mean = 0;
    this.known = [];
  }

  /** Brings `known` up to date. One call adds one key at most, so the order is never in doubt. */
  changed(result: boolean): boolean {
    const present = [...this.first, ...this.main, ...this.ghosts].map((item) => item.key);
    this.known = this.known.filter((key) => present.includes(key));
    this.known.push(...present.filter((key) => !this.known.includes(key)));
    return result;
  }

  contents(): [string, unknown][] {
    return this.known.flatMap((key): [string, unknown][] => {
      const item = this.find(key);
      return item ? [[key, item.value]] : [];
    });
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

const keysOf = (cache: TalonCache<string, unknown>): string[] => [...cache].map(([key]) => key);

function expectSame(
  where: string,
  cache: TalonCache<string, unknown>,
  model: ArrayModel,
  actual: unknown,
  expected: unknown,
): void {
  const matches =
    Bun.deepEquals(actual, expected, true) &&
    Bun.deepEquals([...cache], model.contents(), true) &&
    cache.size === model.residents().length &&
    cache.totalSize === model.total();
  if (matches) {
    return;
  }
  expect(
    { result: actual, contents: [...cache], size: cache.size, total: cache.totalSize },
    where,
  ).toEqual({
    result: expected,
    contents: model.contents(),
    size: model.residents().length,
    total: model.total(),
  });
  throw new Error(`strict mismatch at ${where}`);
}

function compareWithModel(
  seed: number,
  steps: number,
  maxEntries: number,
  maxSize?: number,
  favor?: "hits" | "bytes",
): ArrayModel {
  const random = randomFrom(seed);
  const cache = new TalonCache<string, unknown>({
    maxEntries,
    maxSize,
    favor,
  });
  const model = new ArrayModel(maxEntries, maxSize, favor);
  const keyCount = 2 + random(maxEntries * 4 + 2);
  const name = `seed ${seed}, maxEntries ${maxEntries}, maxSize ${maxSize}`;
  // A cache that is often cleared never reaches a high mean, so only some runs clear it.
  const clearing = seed % 3 === 0 ? 1 : 0;
  // Larger entries at first, so that some runs still grow after the hand has been at work in MAIN.
  const randomSize = (step: number): number | undefined => {
    if (maxSize === undefined) {
      return undefined;
    }
    const kind = random(40);
    if (kind === 0) {
      return 1 + random(maxSize + 2);
    } // Up to one more than fits.
    return (
      1 +
      random(kind < (step < steps / 2 ? 8 : 38) ? Math.ceil(maxSize / 40) : Math.ceil(maxSize / 4))
    );
  };

  for (let step = 0; step < steps; step++) {
    // Mostly low key numbers, so that some entries are read often.
    const key = `k${random(1 + random(keyCount))}`;
    const action = random(300);
    let actual: unknown;
    let expected: unknown;
    if (action < 150) {
      const value = random(10) === 0 ? undefined : step;
      const size = randomSize(step);
      actual = cache.set(key, value, size);
      expected = model.set(key, value, size);
    } else if (action < 260) {
      actual = cache.get(key);
      expected = model.get(key);
    } else if (action < 270) {
      actual = cache.delete(key);
      expected = model.delete(key);
    } else if (action < 300 - clearing) {
      actual = [cache.peek(key), cache.has(key)];
      expected = [model.find(key)?.value, model.has(key)];
    } else {
      cache.clear();
      model.clear();
    }
    expectSame(`${name}, step ${step}`, cache, model, actual, expected);
  }

  // Push everything out with new keys. The order in which entries leave shows which queue each was
  // in, its place there, its mark and its grace. Reading old keys back shows which are ghosts.
  for (let step = 0; step < maxEntries * 2; step++) {
    const key = step % 5 === 4 ? `k${random(keyCount)}` : `new${step}`;
    const size = maxSize === undefined ? undefined : Math.ceil(maxSize / 8);
    expectSame(
      `${name}, drain ${step}`,
      cache,
      model,
      cache.set(key, step, size),
      model.set(key, step, size),
    );
  }
  return model;
}

describe("matches the reference model", () => {
  const capacities = [1, 2, 3, 5, 9, 10, 11, 20, 45];

  function totals(models: ArrayModel[]): ArrayModel["counts"] {
    const sum = new ArrayModel(1).counts;
    for (const { counts } of models) {
      for (const name in sum) {
        sum[name as keyof typeof sum] += counts[name as keyof typeof sum];
      }
    }
    return sum;
  }

  test("limited by entries", () => {
    const models: ArrayModel[] = [];
    for (const maxEntries of capacities) {
      for (let seed = 1; seed <= 40; seed++) {
        models.push(compareWithModel(seed, 300 + seed * 20, maxEntries));
      }
    }
    const { graces, ...reached } = totals(models);
    for (const count of Object.values(reached)) {
      expect(count).toBeGreaterThan(1000);
    }
    expect(graces).toBe(0); // All weights are 1, so no entry is lighter than the mean.
  });

  test("limited by size and entries", () => {
    const models: ArrayModel[] = [];
    for (const maxEntries of capacities) {
      for (const maxSize of [1, 5, 40, 300, 5000]) {
        for (let seed = 1; seed <= 12; seed++) {
          models.push(compareWithModel(seed, 300 + seed * 70, maxEntries, maxSize));
        }
      }
    }
    for (let seed = 1; seed <= 30; seed++) {
      models.push(compareWithModel(seed, 1500, 150, 5000));
    }
    for (const count of Object.values(totals(models))) {
      expect(count).toBeGreaterThan(1000);
    }
  }, 30_000); // Takes over 5 seconds, the usual limit, on a busy computer.
});

test("favoring bytes matches the model without extra passes", () => {
  let evicted = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const { counts } = compareWithModel(seed, 1200, 150, 5000, "bytes");
    expect(counts.graces).toBe(0);
    evicted += counts.fromMain;
  }
  expect(evicted).toBeGreaterThan(1000);
});

describe("queues", () => {
  const filled = (maxEntries: number): TalonCache<string, unknown> => {
    const cache = new TalonCache<string, unknown>({ maxEntries });
    for (let index = 0; index < maxEntries; index++) {
      cache.set(`k${index}`, index);
    }
    return cache;
  };

  test("an entry that was read survives in MAIN while unread ones leave in order", () => {
    const cache = filled(4);
    cache.get("k0");
    cache.set("a", 0); // k0 moves to MAIN, k1 is evicted.
    cache.set("b", 0);
    cache.set("c", 0);
    cache.set("d", 0);
    expect(keysOf(cache)).toEqual(["k0", "b", "c", "d"]);
  });

  test("a key that returns while remembered joins MAIN", () => {
    const cache = filled(4);
    cache.set("a", 0); // Evicts k0.
    expect(cache.set("k0", "back")).toBe(true); // Evicts k1.
    for (const key of ["b", "c", "d", "e"]) {
      cache.set(key, 0); // Would evict k0 from FIRST; see the next test.
    }
    expect(cache.peek("k0")).toBe("back");
    expect(cache.size).toBe(4);
  });

  test("a forgotten key starts in FIRST again", () => {
    const cache = filled(4);
    cache.set("a", 0); // Evicts k0.
    expect(cache.delete("k0")).toBe(false); // Not stored, but this forgets the eviction.
    cache.set("k0", "back");
    for (const key of ["b", "c", "d", "e"]) {
      cache.set(key, 0);
    }
    expect(cache.has("k0")).toBe(false);
  });

  test("deleting an entry leaves no ghost", () => {
    const cache = filled(4);
    expect(cache.delete("k0")).toBe(true);
    cache.set("k0", "back");
    for (const key of ["a", "b", "c", "d"]) {
      cache.set(key, 0);
    }
    expect(cache.has("k0")).toBe(false);
  });

  test("reading a remembered key does not mark it for later", () => {
    const cache = filled(4);
    cache.set("a", 0); // Evicts k0.
    cache.get("k0");
    cache.set("k0", "back"); // Evicts k1. k0 is alone in MAIN, unmarked.
    for (const key of ["k2", "k3", "a"]) {
      cache.get(key);
    }
    cache.set("b", 0); // FIRST has only marked entries, which move to MAIN. The hand then evicts k0.
    expect(keysOf(cache)).toEqual(["k2", "k3", "a", "b"]);
  });

  test("ghosts stay out of sight", () => {
    const cache = new TalonCache<string, unknown>({ maxEntries: 5, maxSize: 10 });
    cache.set("a", 1, 6);
    cache.set("b", 2, 6); // Evicts a.
    expect([cache.get("a"), cache.peek("a"), cache.has("a"), cache.delete("a")]).toEqual([
      undefined,
      undefined,
      false,
      false,
    ]);
    expect([...cache]).toEqual([["b", 2]]);
    expect([cache.size, cache.totalSize]).toEqual([1, 6]);
  });

  test("a cache of one entry", () => {
    const cache = new TalonCache<string, unknown>({ maxEntries: 1 });
    cache.set("a", 1);
    cache.get("a");
    cache.set("b", 2);
    expect([...cache]).toEqual([["b", 2]]);
    cache.set("a", 3);
    expect([...cache]).toEqual([["a", 3]]);
    expect([cache.delete("a"), cache.delete("a"), cache.size]).toEqual([true, false, 0]);
  });
});

describe("size limit", () => {
  test("small entries that are set once do not push out larger ones when the entry limit is reached", () => {
    const cache = new TalonCache<string, number>({ maxEntries: 40, maxSize: 1_000_000 });
    let misses = 0;
    for (let i = 0; i < 4000; i++) {
      const page = `page${i % 10}`;
      if (cache.get(page) === undefined) {
        misses++;
        cache.set(page, i, 10_000);
      }
      cache.set(`once${i}`, i, 10);
    }
    expect(misses).toBe(10); // Only the first read of each page.
  });

  test("an entry replaced with another size frees its old size first", () => {
    const cache = new TalonCache<string, unknown>({ maxEntries: 3, maxSize: 10 });
    cache.set("a", 1, 5);
    cache.set("b", 2, 5);
    cache.set("a", 3, 4);
    expect([...cache]).toEqual([
      ["a", 3],
      ["b", 2],
    ]);
    expect(cache.totalSize).toBe(9);
    cache.set("c", 4, 5); // b is the oldest now.
    expect([...cache]).toEqual([
      ["a", 3],
      ["c", 4],
    ]);
  });

  test("an entry larger than the limit is refused and drops the stale value", () => {
    const cache = new TalonCache<string, unknown>({ maxEntries: 5, maxSize: 10 });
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
    const cache = new TalonCache<string, unknown>({ maxEntries: max, maxSize: max });
    cache.set("a", 0, max - 1);
    cache.set("b", 0, 1);
    expect(cache.totalSize).toBe(max);
    for (const key of ["c", "d", "c", "e"]) {
      cache.set(key, 0, max);
      expect([keysOf(cache), cache.totalSize]).toEqual([[key], max]);
    }
  });
});

describe("arguments", () => {
  const invalid: unknown[] = [0, -1, 1.5, NaN, Infinity, 2 ** 53, "5", null, 5n];

  test("an unknown favor throws", () => {
    const create = () => new TalonCache({ maxSize: 5, favor: "speed" as "hits" });
    expect(create).toThrow(new RangeError('favor must be "hits" or "bytes", got speed'));
  });

  test("invalid options throw a RangeError with the option and the value", () => {
    for (const value of invalid) {
      const create = () => new TalonCache({ maxEntries: value as number });
      expect(create).toThrow(RangeError);
      expect(create).toThrow(`maxEntries must be a positive safe integer, got ${value}`);
    }
    for (const value of invalid) {
      const create = () => new TalonCache({ maxEntries: 1, maxSize: value as number });
      expect(create).toThrow(RangeError);
      expect(create).toThrow(`maxSize must be a positive safe integer, got ${value}`);
    }
  });

  test("a bad, missing or unexpected size throws and changes nothing", () => {
    const sized = new TalonCache<string, number>({ maxEntries: 2, maxSize: 10 });
    sized.set("a", 1, 1);
    for (const value of invalid) {
      expect(() => sized.set("a", 2, value as number)).toThrow(RangeError);
    }
    expect([[...sized], sized.totalSize]).toEqual([[["a", 1]], 1]);

    const counted = new TalonCache<string, number>({ maxEntries: 2 });
    counted.set("a", 1);
    expect(counted.set("a", 2, 1)).toBe(true);
    expect([[...counted], counted.totalSize]).toEqual([[["a", 2]], 0]);
  });
});

describe("keys, values and iteration", () => {
  test("has tells a stored undefined from a miss", () => {
    const cache = new TalonCache<string, undefined>({ maxEntries: 2 });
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
    const cache = new TalonCache<unknown, number>({ maxEntries: 4 });
    const object = {};
    [undefined, NaN, -0, object].forEach((key, index) => cache.set(key, index));
    expect([undefined, NaN, 0, object].map((key) => cache.get(key))).toEqual([0, 1, 2, 3]);
    for (const key of [undefined, NaN, 0, object]) {
      expect(cache.delete(key)).toBe(true);
    }
    expect(cache.size).toBe(0);
  });

  test("evicts any kind of key", () => {
    const cache = new TalonCache<unknown, number>({ maxEntries: 2 });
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

  test("entries may be added and replaced while iterating: a replaced key keeps its position", () => {
    const cache = new TalonCache<string, number>({ maxEntries: 9, maxSize: 9 });
    ["a", "b", "c"].forEach((key, index) => cache.set(key, index, 1));
    const seen: string[] = [];
    for (const [key, value] of cache) {
      seen.push(key);
      if (key === "a" && value === 0) {
        cache.set("a", 9, 1);
        cache.set("d", 3, 1);
      }
    }
    expect(seen).toEqual(["a", "b", "c", "d"]);
  });

  test("entries may be removed while iterating", () => {
    const cache = new TalonCache<string, number>({ maxEntries: 4 });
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

  test("is usable after clear, which also forgets evicted keys", () => {
    const cache = new TalonCache<number, number>({ maxEntries: 100, maxSize: 100 });
    for (let round = 0; round < 3; round++) {
      for (let key = 0; key < 450; key++) {
        cache.set(key, key, 1);
      }
      // Every key is new again, so none joined MAIN and the oldest left first.
      expect([cache.size, cache.totalSize, [...cache][0]]).toEqual([100, 100, [350, 350]]);
      cache.clear();
      expect([cache.size, cache.totalSize, [...cache].length, cache.has(449)]).toEqual([
        0,
        0,
        0,
        false,
      ]);
    }
  });
});

describe("references", () => {
  /** Stores 1000 key and value objects, runs `act`, and counts the keys and values that stay alive. */
  async function survivors(
    act: (cache: TalonCache<object, object>, keys: object[]) => void,
  ): Promise<[number, number]> {
    const cache = new TalonCache<object, object>({ maxEntries: 1000 });
    const keyReferences: WeakRef<object>[] = [];
    const valueReferences: WeakRef<object>[] = [];
    (() => {
      const keys: object[] = [];
      for (let index = 0; index < 1000; index++) {
        const key = { index };
        const value = { payload: [index] };
        cache.set(key, value);
        keys.push(key);
        keyReferences.push(new WeakRef(key));
        valueReferences.push(new WeakRef(value));
      }
      act(cache, keys);
    })();
    for (let round = 0; round < 5; round++) {
      await Bun.sleep(1); // WeakRef targets stay alive until the current job ends.
      Bun.gc(true);
    }
    const alive = (references: WeakRef<object>[]) =>
      references.filter((reference) => reference.deref() !== undefined).length;
    const result: [number, number] = [alive(keyReferences), alive(valueReferences)];
    expect(cache.size).toBeLessThanOrEqual(1000); // Keeps the cache itself alive until here.
    return result;
  }
  const addNew = (count: number) => (cache: TalonCache<object, object>) => {
    for (let index = 0; index < count; index++) {
      cache.set({}, {});
    }
  };

  test("deleting entries from the middle of a queue does not use more and more memory", () => {
    const cache = new TalonCache<number, number>({ maxEntries: 10 });
    cache.set(-1, 0); // Stays the oldest, so every deleted entry is behind it.
    const used = (): number => {
      Bun.gc(true);
      return heapStats().extraMemorySize;
    };
    const before = used();
    for (let key = 0; key < 1_000_000; key++) {
      cache.set(key, key);
      cache.delete(key);
    }
    expect(used() - before).toBeLessThan(1_000_000);
    expect([...cache]).toEqual([[-1, 0]]);
  });

  test("removed values, and keys once forgotten, can be collected", async () => {
    expect(await survivors(() => {})).toEqual([1000, 1000]);
    // The collector scans the stack conservatively, so allow for a few stragglers.
    const [ghostKeys, ghostValues] = await survivors(addNew(1000));
    expect(ghostKeys).toBe(1000); // All are remembered as evicted.
    expect(ghostValues).toBeLessThan(20);
    for (const act of [
      addNew(2000),
      (cache: TalonCache<object, object>) => cache.clear(),
      (cache: TalonCache<object, object>, keys: object[]) =>
        keys.forEach((key) => cache.delete(key)),
    ]) {
      const [keys, values] = await survivors(act);
      expect(keys).toBeLessThan(20);
      expect(values).toBeLessThan(20);
    }
  });
});
