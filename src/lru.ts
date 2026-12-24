/** An entry limit, a size limit or both. */
export type LruCacheOptions =
  | { maxEntries: number; maxSize?: number | undefined }
  | { maxEntries?: number | undefined; maxSize: number };

/** Slot number that never holds an entry. It joins the two ends of the queue into a ring. */
const END = 0;
const INITIAL_SLOTS = 8;

/**
 * A cache that evicts the least recently used entry (LRU).
 *
 * Entries wait in a queue in the order they were last used. Reading or storing an entry makes it the
 * newest, and the oldest is evicted to make room.
 *
 * Each entry has a numbered slot, and the arrays below hold its fields at that index. The queue
 * links are slot numbers too: `newer[END]` is the oldest entry and `older[END]` the newest.
 */
export class LruCache<K, V> {
  /** Most entries the cache may hold. Infinity when only `maxSize` is set. */
  readonly #maxEntries: number;
  /** Most total size of all entries, in any unit, or undefined when only the entries are limited. */
  readonly #maxSize: number | undefined;

  readonly #slots = new Map<K, number>();
  #keys: (K | undefined)[] = [undefined];
  #values: (V | undefined)[] = [undefined];
  #newer = new Uint32Array(INITIAL_SLOTS);
  #older = new Uint32Array(INITIAL_SLOTS);
  /** Entry sizes. Stays empty without `maxSize`. */
  #sizes: Float64Array;

  /** First unused slot below `keys.length`; the rest follow through `newer`. END means none. */
  #vacant = END;
  #totalSize = 0;

  constructor(options: LruCacheOptions) {
    const { maxEntries, maxSize } = options;
    if (maxEntries === undefined && maxSize === undefined) {
      throw new TypeError("set maxEntries, maxSize or both");
    }
    if (maxEntries !== undefined) {
      requirePositiveInteger("maxEntries", maxEntries);
    }
    if (maxSize !== undefined) {
      requirePositiveInteger("maxSize", maxSize);
    }
    this.#maxEntries = maxEntries ?? Infinity;
    this.#maxSize = maxSize;
    this.#sizes = new Float64Array(maxSize === undefined ? 0 : INITIAL_SLOTS);
  }

  /** Number of entries. */
  get size(): number {
    return this.#slots.size;
  }

  /** Sum of the entry sizes, or 0 when `maxSize` is not configured. */
  get totalSize(): number {
    return this.#totalSize;
  }

  /** Returns the value and makes the entry the newest. A stored `undefined` looks like a miss; see `has`. */
  get(key: K): V | undefined {
    const slot = this.#slots.get(key);
    if (slot === undefined) {
      return undefined;
    }
    this.#moveToNewest(slot);
    return this.#values[slot];
  }

  /** Returns the value without counting as a use. */
  peek(key: K): V | undefined {
    const slot = this.#slots.get(key);
    return slot === undefined ? undefined : this.#values[slot];
  }

  /** Tells whether the key is stored, without counting as a use. */
  has(key: K): boolean {
    return this.#slots.has(key);
  }

  /**
   * Stores a value, evicting others if needed. `size` is required with `maxSize` and ignored without it.
   *
   * The entry becomes the newest, also when the key was already stored.
   *
   * Returns false if the entry is larger than `maxSize`. It is then not stored, and an older value
   * under the same key is removed.
   */
  set(key: K, value: V, size?: number): boolean {
    const maxSize = this.#maxSize;
    const current = this.#slots.get(key);

    if (maxSize === undefined) {
      if (current !== undefined) {
        this.#values[current] = value;
        this.#moveToNewest(current);
        return true;
      }
      if (this.#slots.size >= this.#maxEntries) {
        this.#replace(key, value);
      } else {
        this.#add(key, value);
      }
      return true;
    }

    requirePositiveInteger("size", size);
    if (current !== undefined) {
      this.#remove(key, current);
    }
    if (size > maxSize) {
      return false;
    }
    while (this.#slots.size >= this.#maxEntries || this.#totalSize > maxSize - size) {
      this.#evict();
    }
    const slot = this.#add(key, value);
    this.#sizes[slot] = size;
    this.#totalSize += size;
    return true;
  }

  /** Removes an entry. Returns whether the key was stored. */
  delete(key: K): boolean {
    const slot = this.#slots.get(key);
    if (slot === undefined) {
      return false;
    }
    this.#remove(key, slot);
    return true;
  }

  /** Removes every entry and frees the memory they used. */
  clear(): void {
    this.#slots.clear();
    this.#keys = [undefined];
    this.#values = [undefined];
    this.#vacant = END;
    this.#totalSize = 0;
    this.#newer = new Uint32Array(INITIAL_SLOTS);
    this.#older = new Uint32Array(INITIAL_SLOTS);
    this.#sizes = new Float64Array(this.#maxSize === undefined ? 0 : INITIAL_SLOTS);
  }

  /**
   * Yields `[key, value]` from the least to the most recently used entry, without counting as a use.
   * The cache may change meanwhile: the keys and their order are those at the first step, keys removed
   * since then are left out, and values are current.
   */
  entries(): Generator<[K, V], void, undefined> {
    return this[Symbol.iterator]();
  }

  /** Same as `entries`. */
  *[Symbol.iterator](): Generator<[K, V], void, undefined> {
    // A copy, because following the links would lose its way when the caller reads an entry.
    const keys: K[] = [];
    for (let slot = this.#newer[END]!; slot !== END; slot = this.#newer[slot]!) {
      const key = this.#keys[slot] as K;
      keys.push(key === 0 ? (0 as K) : key); // A Map stores -0 as 0, and so do the other caches.
    }
    for (const key of keys) {
      const slot = this.#slots.get(key);
      if (slot !== undefined) {
        yield [key, this.#values[slot] as V];
      }
    }
  }

  /** Evicts one entry. The cache must not be empty. */
  #evict(): void {
    const slot = this.#newer[END]!;
    this.#remove(this.#keys[slot] as K, slot);
  }

  /** Evicts one entry and gives its slot to a new key, which skips the list of vacant slots. */
  #replace(key: K, value: V): void {
    const slot = this.#newer[END]!;
    const slots = this.#slots;
    const keys = this.#keys;
    // Adding first is faster in Node, and a throw from a full Map then leaves the queue intact.
    slots.set(key, slot);
    slots.delete(keys[slot] as K);
    keys[slot] = key;
    this.#values[slot] = value;
    this.#moveToNewest(slot);
  }

  #moveToNewest(slot: number): void {
    const newer = this.#newer;
    const older = this.#older;
    const next = newer[slot]!;
    if (next === END) {
      return; // The slot already is the newest.
    }
    const previous = older[slot]!;
    newer[previous] = next;
    older[next] = previous;
    const newest = older[END]!;
    older[slot] = newest;
    newer[slot] = END;
    newer[newest] = slot;
    older[END] = slot;
  }

  #remove(key: K, slot: number): void {
    const next = this.#newer[slot]!;
    const previous = this.#older[slot]!;
    this.#newer[previous] = next;
    this.#older[next] = previous;

    this.#slots.delete(key);
    this.#keys[slot] = undefined;
    this.#values[slot] = undefined;
    if (this.#maxSize !== undefined) {
      this.#totalSize -= this.#sizes[slot]!;
    }

    this.#newer[slot] = this.#vacant;
    this.#vacant = slot;
  }

  /** Adds a key that is not stored as the newest entry and returns its slot. */
  #add(key: K, value: V): number {
    const reused = this.#vacant;
    const slot = reused || this.#keys.length;
    if (slot >= this.#newer.length) {
      this.#grow();
    }
    // The steps that can run out of room come first, so a throw leaves the queue intact.
    this.#slots.set(key, slot);

    if (reused !== END) {
      this.#vacant = this.#newer[slot]!;
    }
    this.#keys[slot] = key;
    this.#values[slot] = value;
    if (reused === END && slot === this.#maxEntries) {
      this.#trim();
    }

    const newest = this.#older[END]!;
    this.#older[slot] = newest;
    this.#newer[slot] = END;
    this.#newer[newest] = slot;
    this.#older[END] = slot;
    return slot;
  }

  /** Gives back the spare room of the arrays, once every slot they can need exists. */
  #trim(): void {
    this.#keys = this.#keys.slice();
    this.#values = this.#values.slice();
  }

  #grow(): void {
    const length = Math.min(this.#newer.length * 2, this.#maxEntries + 1);
    const newer = new Uint32Array(length);
    const older = new Uint32Array(length);
    newer.set(this.#newer);
    older.set(this.#older);
    if (this.#maxSize !== undefined) {
      const sizes = new Float64Array(length);
      sizes.set(this.#sizes);
      this.#sizes = sizes;
    }
    this.#newer = newer;
    this.#older = older;
  }
}

function requirePositiveInteger(name: string, value: unknown): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    throw new RangeError(`${name} must be a positive safe integer, got ${String(value)}`);
  }
}
