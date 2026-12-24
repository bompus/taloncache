/** An entry limit, a size limit or both. */
export type SieveCacheOptions =
  | { maxEntries: number; maxSize?: number | undefined }
  | { maxEntries?: number | undefined; maxSize: number };

/** Slot number that never holds an entry. It joins the two ends of the queue into a ring. */
const END = 0;
const INITIAL_SLOTS = 8;

/**
 * A cache with SIEVE eviction (Zhang et al., NSDI 2024).
 *
 * Entries wait in a queue in the order they were added. Reading an entry only marks it. To make
 * room, a hand walks from the oldest entry to the newest, clears the marks it meets and evicts the
 * first entry without one.
 *
 * Each entry has a numbered slot, and the arrays below hold its fields at that index. The queue
 * links are slot numbers too: `newer[END]` is the oldest entry and `older[END]` the newest. The
 * `slots` map has the same order as the queue, because both only ever add at the newest end.
 */
export class SieveCache<K, V> {
  /** Most entries the cache may hold. Infinity when only `maxSize` is set. */
  readonly #maxEntries: number;
  /** Most total size of all entries, in any unit, or undefined when only the entries are limited. */
  readonly #maxSize: number | undefined;

  readonly #slots = new Map<K, number>();
  #keys: (K | undefined)[] = [undefined];
  #values: (V | undefined)[] = [undefined];
  #marked = new Uint8Array(INITIAL_SLOTS);
  #newer = new Uint32Array(INITIAL_SLOTS);
  #older = new Uint32Array(INITIAL_SLOTS);
  /** Entry sizes. Stays empty without `maxSize`. */
  #sizes: Float64Array;

  /** Slot the next eviction looks at first. END means the oldest entry. */
  #hand = END;
  /** First unused slot below `keys.length`; the rest follow through `newer`. END means none. */
  #vacant = END;
  #totalSize = 0;

  constructor(options: SieveCacheOptions) {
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

  /** Returns the value and marks the entry as used. A stored `undefined` looks like a miss; see `has`. */
  get(key: K): V | undefined {
    const slot = this.#slots.get(key);
    if (slot === undefined) {
      return undefined;
    }
    this.#marked[slot] = 1;
    return this.#values[slot];
  }

  /** Returns the value without marking the entry as used. */
  peek(key: K): V | undefined {
    const slot = this.#slots.get(key);
    return slot === undefined ? undefined : this.#values[slot];
  }

  /** Tells whether the key is stored, without marking the entry as used. */
  has(key: K): boolean {
    return this.#slots.has(key);
  }

  /**
   * Stores a value, evicting others if needed. `size` is required with `maxSize` and ignored without it.
   *
   * A key that is already stored keeps its place in the queue and its mark, unless its size changes.
   * Then the old entry is removed and the new one joins the queue as the newest.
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
      if (this.#sizes[current] === size) {
        this.#values[current] = value;
        return true;
      }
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
    this.#hand = END;
    this.#vacant = END;
    this.#totalSize = 0;
    this.#marked = new Uint8Array(INITIAL_SLOTS);
    this.#newer = new Uint32Array(INITIAL_SLOTS);
    this.#older = new Uint32Array(INITIAL_SLOTS);
    this.#sizes = new Float64Array(this.#maxSize === undefined ? 0 : INITIAL_SLOTS);
  }

  /**
   * Yields `[key, value]` from the oldest entry to the newest, without marking them as used. The cache
   * may change meanwhile, as a `Map` may: an entry whose size changes is the newest and comes again.
   */
  entries(): Generator<[K, V], void, undefined> {
    return this[Symbol.iterator]();
  }

  /** Same as `entries`. */
  *[Symbol.iterator](): Generator<[K, V], void, undefined> {
    for (const [key, slot] of this.#slots) {
      yield [key, this.#values[slot] as V];
    }
  }

  /** Evicts one entry. The cache must not be empty. */
  #evict(): void {
    const slot = this.#findVictim();
    this.#hand = slot; // #remove moves the hand on from here.
    this.#remove(this.#keys[slot] as K, slot);
  }

  /** Evicts one entry and gives its slot to a new key, which skips the list of vacant slots. */
  #replace(key: K, value: V): void {
    const slot = this.#findVictim();
    const newer = this.#newer;
    const older = this.#older;
    const slots = this.#slots;
    const keys = this.#keys;
    // Adding first is faster in Node, and a throw from a full Map then leaves the queue intact.
    slots.set(key, slot);
    slots.delete(keys[slot] as K);
    keys[slot] = key;
    this.#values[slot] = value;
    const next = newer[slot]!;
    this.#hand = next;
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

  /** Walks from the hand to the first unmarked entry, clearing the marks it meets. */
  #findVictim(): number {
    const marked = this.#marked;
    const newer = this.#newer;
    let slot = this.#hand || newer[END]!;
    while (marked[slot] === 1) {
      marked[slot] = 0;
      slot = newer[slot]! || newer[END]!;
    }
    return slot;
  }

  #remove(key: K, slot: number): void {
    const next = this.#newer[slot]!;
    const previous = this.#older[slot]!;
    this.#newer[previous] = next;
    this.#older[next] = previous;
    if (this.#hand === slot) {
      this.#hand = next;
    }

    this.#slots.delete(key);
    this.#keys[slot] = undefined;
    this.#values[slot] = undefined;
    if (this.#maxSize !== undefined) {
      this.#totalSize -= this.#sizes[slot]!;
    }

    this.#newer[slot] = this.#vacant;
    this.#vacant = slot;
  }

  /** Adds a key that is not stored as the newest entry, unmarked, and returns its slot. */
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
    this.#marked[slot] = 0;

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
    const marked = new Uint8Array(length);
    const newer = new Uint32Array(length);
    const older = new Uint32Array(length);
    marked.set(this.#marked);
    newer.set(this.#newer);
    older.set(this.#older);
    if (this.#maxSize !== undefined) {
      const sizes = new Float64Array(length);
      sizes.set(this.#sizes);
      this.#sizes = sizes;
    }
    this.#marked = marked;
    this.#newer = newer;
    this.#older = older;
  }
}

function requirePositiveInteger(name: string, value: unknown): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    throw new RangeError(`${name} must be a positive safe integer, got ${String(value)}`);
  }
}
