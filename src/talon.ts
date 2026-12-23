/** An entry limit, a size limit or both. */
export type TalonCacheOptions = (
  | { maxEntries: number; maxSize?: number | undefined }
  | { maxEntries?: number | undefined; maxSize: number }
) & {
  /**
   * What to get the most of with `maxSize`. "hits", the default, prefers to keep small entries, so more
   * requests are hits. "bytes" treats all sizes alike, so more bytes come from the cache, for example to
   * save bandwidth.
   */
  favor?: "hits" | "bytes" | undefined;
};

// The three queues. Each number is also a slot that never holds an entry: it joins the two ends of
// its queue into a ring, so `newer[MAIN]` is the oldest entry of MAIN and `older[MAIN]` the newest.
const FIRST = 0;
const MAIN = 1;
const GHOST = 2;
const QUEUES = 3;

/** End of the list of vacant slots. Slot 0 belongs to FIRST, so it is never vacant. */
const NONE = 0;
const INITIAL_SLOTS = 8;

/** FIRST gives up entries once it would hold more than the limit divided by this. */
const FIRST_DIVISOR = 10;
/** `#maxGrace` when hits are favored. */
const MAX_GRACE = 3;
/** Weight of the latest eviction in the running mean of evicted sizes. */
const MEAN_STEP = 1 / 64;

/**
 * A cache that tries new entries in a short queue before they join a SIEVE queue.
 *
 * - FIRST takes new keys. Its oldest entry moves to MAIN if it was read, and is evicted otherwise.
 * - MAIN is a SIEVE queue: a hand walks from the oldest entry to the newest, clears the marks it
 *   meets and evicts the first entry without one. Entries smaller than the usual evicted entry get
 *   up to three extra passes, fewer the closer they are to that size, unless bytes are favored.
 * - GHOST remembers the keys of evicted entries, without values. A key that is set again while it is
 *   remembered goes straight to MAIN.
 *
 * Each entry and each ghost has a numbered slot, and the arrays below hold its fields at that index.
 * A key keeps its slot while it moves between queues, so only a key that is new or forgotten changes
 * the `slots` map.
 */
export class TalonCache<K, V> {
  /** Most entries the cache may hold. Infinity when only `maxSize` is set. */
  readonly #maxEntries: number;
  /** Most total size of all entries, in any unit, or undefined when only the entries are limited. */
  readonly #maxSize: number | undefined;
  /** `maxSize`, or `maxEntries` without it. Entries then weigh 1 each. */
  readonly #limit: number;
  readonly #firstLimit: number;
  /** How many times the hand may pass over a small unmarked entry in MAIN. */
  readonly #maxGrace: number;

  /** Slots of entries and ghosts, by key. */
  readonly #slots = new Map<K, number>();
  #keys: (K | undefined)[] = new Array(QUEUES).fill(undefined);
  /** Values. Always undefined for a ghost, which lets `get` and `peek` treat all slots alike. */
  #values: (V | undefined)[] = new Array(QUEUES).fill(undefined);
  #marked = new Uint8Array(INITIAL_SLOTS);
  #grace = new Uint8Array(INITIAL_SLOTS);
  #queue = new Uint8Array(INITIAL_SLOTS);
  #newer = emptyRings();
  #older = emptyRings();
  /** Entry sizes, kept for ghosts too. Stays empty without `maxSize`. */
  #sizes: Float64Array;

  /** Number and total weight of the entries in each queue. */
  readonly #counts = new Float64Array(QUEUES);
  readonly #weights = new Float64Array(QUEUES);

  /** Slot in MAIN that the next eviction looks at first. MAIN itself means the oldest entry. */
  #hand = MAIN;
  /** First vacant slot below `keys.length`; the rest follow through `newer`. */
  #vacant = NONE;
  /** Running mean of the sizes evicted from MAIN. Unused without `maxSize`. */
  #meanEvicted = 0;

  constructor(options: TalonCacheOptions) {
    const { maxEntries, maxSize, favor = "hits" } = options;
    if (maxEntries === undefined && maxSize === undefined) {
      throw new TypeError("set maxEntries, maxSize or both");
    }
    if (maxEntries !== undefined) {
      requirePositiveInteger("maxEntries", maxEntries);
    }
    if (maxSize !== undefined) {
      requirePositiveInteger("maxSize", maxSize);
    }
    if (!["hits", "bytes"].includes(favor)) {
      throw new RangeError(`favor must be "hits" or "bytes", got ${String(favor)}`);
    }
    this.#maxEntries = maxEntries ?? Infinity;
    this.#maxSize = maxSize;
    this.#limit = maxSize ?? this.#maxEntries;
    this.#firstLimit = Math.floor(this.#limit / FIRST_DIVISOR);
    this.#maxGrace = favor === "hits" ? MAX_GRACE : 0;
    this.#sizes = new Float64Array(maxSize === undefined ? 0 : INITIAL_SLOTS);
  }

  /** Number of entries. */
  get size(): number {
    return this.#counts[FIRST]! + this.#counts[MAIN]!;
  }

  /** Sum of the entry sizes, or 0 when `maxSize` is not configured. */
  get totalSize(): number {
    return this.#maxSize === undefined ? 0 : this.#weights[FIRST]! + this.#weights[MAIN]!;
  }

  /** Returns the value and marks the entry as used. A stored `undefined` looks like a miss; see `has`. */
  get(key: K): V | undefined {
    const slot = this.#slots.get(key);
    if (slot === undefined) {
      return undefined;
    }
    this.#marked[slot] = 1; // Harmless on a ghost: joining a queue clears the mark.
    return this.#values[slot];
  }

  /** Returns the value without marking the entry as used. */
  peek(key: K): V | undefined {
    const slot = this.#slots.get(key);
    return slot === undefined ? undefined : this.#values[slot];
  }

  /** Tells whether the key is stored, without marking the entry as used. */
  has(key: K): boolean {
    const slot = this.#slots.get(key);
    return slot !== undefined && this.#queue[slot] !== GHOST;
  }

  /**
   * Stores a value, evicting others if needed. `size` is required with `maxSize` and ignored without it.
   *
   * Without `maxSize`, a key that is already stored keeps its place in its queue and its mark. With
   * it, the old entry is removed and the new one starts again in FIRST.
   *
   * Returns false if the entry is larger than `maxSize`. It is then not stored, and an older value
   * under the same key is removed.
   */
  set(key: K, value: V, size?: number): boolean {
    let slot = this.#slots.get(key);
    const stored = slot !== undefined && this.#queue[slot] !== GHOST;
    let weight = 1;

    if (this.#maxSize === undefined) {
      if (stored) {
        this.#values[slot!] = value;
        return true;
      }
    } else {
      requirePositiveInteger("size", size);
      if (size > this.#maxSize) {
        if (stored) {
          this.#forget(key, slot!);
        }
        return false;
      }
      weight = size;
    }

    let queue = FIRST;
    if (slot === undefined) {
      this.#makeRoom(weight);
      slot = this.#claimSlot(key);
    } else {
      // The slot leaves its queue first, so making room can neither evict nor forget this key.
      if (!stored) {
        queue = MAIN;
      }
      this.#leave(slot);
      this.#makeRoom(weight);
    }
    this.#values[slot] = value;
    if (this.#maxSize !== undefined) {
      this.#sizes[slot] = weight;
    }
    this.#join(queue, slot);
    return true;
  }

  /** Removes an entry. Returns whether the key was stored. Also forgets that the key was ever evicted. */
  delete(key: K): boolean {
    const slot = this.#slots.get(key);
    if (slot === undefined) {
      return false;
    }
    const stored = this.#queue[slot] !== GHOST;
    this.#forget(key, slot);
    return stored;
  }

  /** Removes every entry, forgets all evicted keys and frees the memory they used. */
  clear(): void {
    this.#slots.clear();
    this.#keys = new Array(QUEUES).fill(undefined);
    this.#values = new Array(QUEUES).fill(undefined);
    this.#marked = new Uint8Array(INITIAL_SLOTS);
    this.#grace = new Uint8Array(INITIAL_SLOTS);
    this.#queue = new Uint8Array(INITIAL_SLOTS);
    this.#newer = emptyRings();
    this.#older = emptyRings();
    this.#sizes = new Float64Array(this.#maxSize === undefined ? 0 : INITIAL_SLOTS);
    this.#counts.fill(0);
    this.#weights.fill(0);
    this.#hand = MAIN;
    this.#vacant = NONE;
    this.#meanEvicted = 0;
  }

  /**
   * Yields `[key, value]` in the order the cache first met the keys, without marking them as used.
   * A key that is replaced, or set again while its eviction is remembered, keeps its position.
   */
  entries(): Generator<[K, V], void, undefined> {
    return this[Symbol.iterator]();
  }

  /** Same as `entries`. */
  *[Symbol.iterator](): Generator<[K, V], void, undefined> {
    for (const [key, slot] of this.#slots) {
      if (this.#queue[slot] !== GHOST) {
        yield [key, this.#values[slot] as V];
      }
    }
  }

  #weightOf(slot: number): number {
    return this.#maxSize === undefined ? 1 : this.#sizes[slot]!;
  }

  // Limits are compared by subtracting from them, because a sum could pass the safe integers.

  #makeRoom(weight: number): void {
    const counts = this.#counts;
    const weights = this.#weights;
    while (
      counts[FIRST]! + counts[MAIN]! >= this.#maxEntries ||
      weights[FIRST]! + weights[MAIN]! > this.#limit - weight
    ) {
      const firstIsFull = weights[FIRST]! > this.#firstLimit - weight;
      if (counts[FIRST]! > 0 && (firstIsFull || counts[MAIN] === 0)) {
        this.#evictFromFirst();
      } else {
        this.#evictFromMain();
      }
    }
  }

  /** Moves marked entries to MAIN until it finds one to evict. Falls back to MAIN if there is none. */
  #evictFromFirst(): void {
    for (let slot = this.#newer[FIRST]!; slot !== FIRST; slot = this.#newer[FIRST]!) {
      if (this.#marked[slot] === 0) {
        this.#turnIntoGhost(slot);
        return;
      }
      this.#leave(slot);
      this.#join(MAIN, slot);
    }
    this.#evictFromMain();
  }

  /** Evicts one entry from MAIN, which must not be empty. */
  #evictFromMain(): void {
    const marked = this.#marked;
    const newer = this.#newer;
    let slot = this.#hand;
    for (; ; slot = newer[slot]!) {
      if (slot === MAIN) {
        slot = newer[MAIN]!;
      }
      if (marked[slot] === 1) {
        marked[slot] = 0;
        this.#grace[slot] = 0;
      } else if (!this.#takeGrace(slot)) {
        break;
      }
    }
    if (this.#maxSize !== undefined) {
      this.#meanEvicted += (this.#sizes[slot]! - this.#meanEvicted) * MEAN_STEP;
    }
    this.#hand = slot; // Leaving the queue moves the hand on from here.
    this.#turnIntoGhost(slot);
  }

  /** Uses up one extra pass of an unmarked entry in MAIN. Returns false if it has none left. */
  #takeGrace(slot: number): boolean {
    // Entries that all weigh 1 are never lighter than the mean.
    if (this.#maxSize === undefined) {
      return false;
    }
    const used = this.#grace[slot]!;
    if (used >= this.#maxGrace || this.#sizes[slot]! * 2 ** used >= this.#meanEvicted) {
      return false;
    }
    this.#grace[slot] = used + 1;
    return true;
  }

  /** Drops the value of an entry and moves its key to GHOST, forgetting the oldest ghosts to fit it. */
  #turnIntoGhost(slot: number): void {
    this.#leave(slot);
    this.#values[slot] = undefined;
    const room = this.#limit - this.#weightOf(slot);
    while (this.#counts[GHOST]! >= this.#maxEntries || this.#weights[GHOST]! > room) {
      const oldest = this.#newer[GHOST]!;
      this.#forget(this.#keys[oldest] as K, oldest);
    }
    this.#join(GHOST, slot);
  }

  /** Takes a slot out of its queue. The slot keeps its key. */
  #leave(slot: number): void {
    const queue = this.#queue[slot]!;
    this.#counts[queue]! -= 1;
    this.#weights[queue]! -= this.#weightOf(slot);

    const next = this.#newer[slot]!;
    const previous = this.#older[slot]!;
    this.#newer[previous] = next;
    this.#older[next] = previous;
    if (this.#hand === slot) {
      this.#hand = next;
    }
  }

  /** Adds a slot to a queue as its newest, unmarked and with no grace used. */
  #join(queue: number, slot: number): void {
    this.#queue[slot] = queue;
    this.#counts[queue]! += 1;
    this.#weights[queue]! += this.#weightOf(slot);
    this.#marked[slot] = 0;
    this.#grace[slot] = 0;

    const newest = this.#older[queue]!;
    this.#older[slot] = newest;
    this.#newer[slot] = queue;
    this.#newer[newest] = slot;
    this.#older[queue] = slot;
  }

  /** Removes an entry or a ghost completely and makes its slot vacant. */
  #forget(key: K, slot: number): void {
    this.#leave(slot);
    this.#slots.delete(key);
    this.#keys[slot] = undefined;
    this.#values[slot] = undefined;
    this.#newer[slot] = this.#vacant;
    this.#vacant = slot;
  }

  /** Gives a new key a slot that is in no queue yet. */
  #claimSlot(key: K): number {
    const vacant = this.#vacant;
    const slot = vacant === NONE ? this.#keys.length : vacant;
    if (slot >= this.#newer.length) {
      this.#grow();
    }
    // The steps that can run out of room come first, so a throw leaves the queues intact.
    this.#slots.set(key, slot);
    if (vacant !== NONE) {
      this.#vacant = this.#newer[slot]!;
    }
    this.#keys[slot] = key;
    return slot;
  }

  #grow(): void {
    // At most `maxEntries` entries and as many ghosts.
    const length = Math.min(this.#newer.length * 2, this.#maxEntries * 2 + QUEUES);
    const marked = new Uint8Array(length);
    const grace = new Uint8Array(length);
    const queue = new Uint8Array(length);
    const newer = new Uint32Array(length);
    const older = new Uint32Array(length);
    marked.set(this.#marked);
    grace.set(this.#grace);
    queue.set(this.#queue);
    newer.set(this.#newer);
    older.set(this.#older);
    if (this.#maxSize !== undefined) {
      const sizes = new Float64Array(length);
      sizes.set(this.#sizes);
      this.#sizes = sizes;
    }
    this.#marked = marked;
    this.#grace = grace;
    this.#queue = queue;
    this.#newer = newer;
    this.#older = older;
  }
}

/** Links for three empty queues: each queue's own slot points to itself. */
function emptyRings(): Uint32Array<ArrayBuffer> {
  const links = new Uint32Array(INITIAL_SLOTS);
  links.set([FIRST, MAIN, GHOST]);
  return links;
}

function requirePositiveInteger(name: string, value: unknown): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    throw new RangeError(`${name} must be a positive safe integer, got ${String(value)}`);
  }
}
