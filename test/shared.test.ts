// What every cache in the package promises, so that switching the import never changes the API.
import { describe, expect, test } from "bun:test";
import { LruCache, SieveCache, TalonCache } from "../src/index.ts";

describe.each([
  ["LruCache", LruCache],
  ["SieveCache", SieveCache],
  ["TalonCache", TalonCache],
] as const)("%s", (_name, Cache) => {
  test("with only maxSize, the number of entries is limited by their sizes alone", () => {
    const cache = new Cache<number, string>({ maxSize: 1000 });
    for (let key = 0; key < 5000; key++) {
      expect(cache.set(key, `v${key}`, 1 + (key % 7))).toBe(true);
      expect(cache.totalSize).toBeLessThanOrEqual(1000);
    }
    expect(cache.size).toBeGreaterThan(1000 / 7 - 1);
    expect(cache.peek(4999)).toBe("v4999");

    cache.clear();
    for (let key = 0; key < 1000; key++) {
      cache.set(key, "", 1);
    }
    expect(cache.size).toBe(1000);
    cache.set(1000, "", 1);
    expect(cache.size).toBe(1000);
  });

  test("with only maxSize, every set needs a size", () => {
    const cache = new Cache<string, number>({ maxSize: 10 });
    expect(() => cache.set("a", 1)).toThrow("size must be a positive safe integer, got undefined");
    expect(cache.size).toBe(0);
  });

  test("setting an entry again with the same size keeps the chance that reading gave it", () => {
    const cache = new Cache<string, number>({ maxSize: 100 });
    cache.set("read", 1, 10);
    cache.get("read");
    expect(cache.set("read", 2, 10)).toBe(true);
    for (let i = 0; i < 9; i++) {
      cache.set(`new${i}`, i, 10);
    }
    expect(cache.totalSize).toBe(100);
    if (Cache === LruCache) {
      cache.get("read");
    }
    cache.set("one more", 0, 10);
    expect(cache.peek("read")).toBe(2);
  });

  test("options without a limit are refused", () => {
    const create = (options: object) => () => new Cache(options as { maxEntries: number });
    expect(create({})).toThrow(new TypeError("set maxEntries, maxSize or both"));
    expect(create({ maxEntries: undefined })).toThrow(TypeError);
    expect(create({ max: 5 })).toThrow(TypeError);
  });

  test("entries() yields the same pairs as iterating the cache, and marks nothing", () => {
    const cache = new Cache<string, number>({ maxEntries: 3 });
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);
    expect([...cache.entries()]).toEqual([
      ["a", 1],
      ["b", 2],
      ["c", 3],
    ]);
    expect([...cache]).toEqual([...cache.entries()]);
    cache.set("d", 4);
    expect(cache.has("a")).toBe(false);
  });

  test("the key -0 comes back as 0, as from a Map", () => {
    const cache = new Cache<number, string>({ maxEntries: 2 });
    cache.set(-0, "zero");
    expect([...cache]).toStrictEqual([[0, "zero"]]);
  });

  test("a new key that takes the slot of an evicted one keeps nothing of it", () => {
    const cache = new Cache<number, number>({ maxEntries: 1 });
    for (let key = 0; key < 50; key++) {
      cache.set(key, key * 2);
      cache.get(key);
      expect([...cache]).toEqual([[key, key * 2]]);
      expect(cache.get(key - 1)).toBeUndefined();
    }
  });
});
