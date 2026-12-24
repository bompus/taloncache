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

// The rings that hold the queues. The two rings of MAIN hold the entries that the hand still has to
// visit and the entries it has passed, and swap roles when the hand comes to the end.
const FIRST = 0;
const MAIN_A = 1;
const MAIN_B = 2;
const GHOST = 3;

// The state of a slot in one byte: the number of its ring, and above it the extra passes it has used.
const RING_BITS = 3;
const GRACE_SHIFT = 2;

/** Slot number that is never used: a hole in a ring, or the end of the list of vacant slots. */
const NONE = 0;
const INITIAL_SLOTS = 8;

/** FIRST gives up entries once it would hold more than the limit that was reached, divided by this. */
const FIRST_DIVISOR = 10;
/** `#maxGrace` when hits are favored. */
const MAX_GRACE = 3;
/** Weight of the latest eviction in the running mean of evicted sizes. */
const MEAN_STEP = 1 / 64;

/**
 * Slots in the order they joined, in an array whose end continues at its start. A slot that leaves
 * from the middle leaves a hole.
 */
class Ring {
  /** The length is a power of two, so that `& (length - 1)` wraps an index. */
  slots = new Uint32Array(INITIAL_SLOTS);
  /** Index of the oldest slot or of a hole before it. */
  start = 0;
  /** Places in use from `start` on, holes included. */
  used = 0;
  /** Number and total weight of the slots, without the holes. */
  count = 0;
  weight = 0;
  readonly id: number;

  constructor(id: number) {
    this.id = id;
  }
}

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
 * the `slots` map. The queues are rings of slot numbers: docs/design.md says why.
 */
export class TalonCache<K, V> {
  /** Most entries the cache may hold. Infinity when only `maxSize` is set. */
  readonly #maxEntries: number;
  /** Most total size of all entries, in any unit, or undefined when only the entries are limited. */
  readonly #maxSize: number | undefined;
  /** `maxSize`, or `maxEntries` without it. Entries then weigh 1 each. */
  readonly #limit: number;
  /** What FIRST may weigh when `#limit` is reached, and how many entries it may hold when `#maxEntries` is. */
  readonly #firstLimit: number;
  readonly #firstEntries: number;
  /** How many times the hand may pass over a small unmarked entry in MAIN. */
  readonly #maxGrace: number;

  /** Slots of entries and ghosts, by key. */
  readonly #slots = new Map<K, number>();
  #keys: (K | undefined)[] = [undefined];
  /** Values. Always undefined for a ghost, which lets `get` and `peek` treat all slots alike. */
  #values: (V | undefined)[] = [undefined];
  #marked = new Uint8Array(INITIAL_SLOTS);
  /** Ring and extra passes used of each slot. */
  #state = new Uint8Array(INITIAL_SLOTS);
  /** Index of each slot in its ring, or the next vacant slot. */
  #at = new Uint32Array(INITIAL_SLOTS);
  /** Entry sizes, kept for ghosts too. Stays empty without `maxSize`. */
  #sizes: Float64Array;

  // Each ring also has a field of its own: looking them up in the array every time is slower.
  #rings = makeRings();
  #first = this.#rings[FIRST]!;
  /** The entries of MAIN the hand still has to visit. The next is the oldest, and new ones join it. */
  #ahead = this.#rings[MAIN_A]!;
  #passed = this.#rings[MAIN_B]!;
  #ghosts = this.#rings[GHOST]!;
  /** First vacant slot below `keys.length`; the rest follow through `at`. */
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
    this.#firstEntries = Math.floor(this.#maxEntries / FIRST_DIVISOR);
    this.#maxGrace = favor === "hits" ? MAX_GRACE : 0;
    this.#sizes = new Float64Array(maxSize === undefined ? 0 : INITIAL_SLOTS);
  }

  /** Number of entries. */
  get size(): number {
    return this.#first.count + this.#ahead.count + this.#passed.count;
  }

  /** Sum of the entry sizes, or 0 when `maxSize` is not configured. */
  get totalSize(): number {
    return this.#maxSize === undefined ? 0 : this.#entryWeight();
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
    return slot !== undefined && (this.#state[slot]! & RING_BITS) !== GHOST;
  }

  /**
   * Stores a value, evicting others if needed. `size` is required with `maxSize` and ignored without it.
   *
   * A key that is already stored keeps its place in its queue and its mark, unless its size changes.
   * Then the old entry is removed and the new one starts again in FIRST.
   *
   * Returns false if the entry is larger than `maxSize`. It is then not stored, and an older value
   * under the same key is removed.
   */
  set(key: K, value: V, size?: number): boolean {
    let slot = this.#slots.get(key);
    const stored = slot !== undefined && (this.#state[slot]! & RING_BITS) !== GHOST;
    let weight = 1;

    if (this.#maxSize !== undefined) {
      requirePositiveInteger("size", size);
      if (size > this.#maxSize) {
        if (stored) {
          this.#forget(key, slot!);
        }
        return false;
      }
      weight = size;
    }
    if (stored && this.#weightOf(slot!) === weight) {
      this.#values[slot!] = value;
      return true;
    }

    const wasGhost = slot !== undefined && !stored;
    if (slot === undefined) {
      this.#makeRoom(weight);
      slot = this.#claimSlot(key);
    } else {
      // The slot leaves its queue first, so making room can neither evict nor forget this key.
      this.#leave(slot);
      this.#makeRoom(weight);
    }
    this.#values[slot] = value;
    if (this.#maxSize !== undefined) {
      this.#sizes[slot] = weight;
    }
    if (wasGhost) {
      this.#joinMain(slot);
    } else {
      this.#join(this.#first, slot);
    }
    return true;
  }

  /** Removes an entry. Returns whether the key was stored. Also forgets that the key was ever evicted. */
  delete(key: K): boolean {
    const slot = this.#slots.get(key);
    if (slot === undefined) {
      return false;
    }
    const stored = (this.#state[slot]! & RING_BITS) !== GHOST;
    this.#forget(key, slot);
    return stored;
  }

  /** Removes every entry, forgets all evicted keys and frees the memory they used. */
  clear(): void {
    this.#slots.clear();
    this.#keys = [undefined];
    this.#values = [undefined];
    this.#marked = new Uint8Array(INITIAL_SLOTS);
    this.#state = new Uint8Array(INITIAL_SLOTS);
    this.#at = new Uint32Array(INITIAL_SLOTS);
    this.#rings = makeRings();
    this.#first = this.#rings[FIRST]!;
    this.#ahead = this.#rings[MAIN_A]!;
    this.#passed = this.#rings[MAIN_B]!;
    this.#ghosts = this.#rings[GHOST]!;
    this.#sizes = new Float64Array(this.#maxSize === undefined ? 0 : INITIAL_SLOTS);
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
      if ((this.#state[slot]! & RING_BITS) !== GHOST) {
        yield [key, this.#values[slot] as V];
      }
    }
  }

  #weightOf(slot: number): number {
    return this.#maxSize === undefined ? 1 : this.#sizes[slot]!;
  }

  #entryWeight(): number {
    return this.#first.weight + this.#ahead.weight + this.#passed.weight;
  }

  // Limits are compared by subtracting from them, because a sum could pass the safe integers.

  #makeRoom(weight: number): void {
    const first = this.#first;
    for (;;) {
      const tooHeavy = this.#entryWeight() > this.#limit - weight;
      if (!tooHeavy && this.size < this.#maxEntries) {
        return;
      }
      // By weight alone, many small entries could stay in FIRST and leave no room for MAIN.
      const firstIsFull = tooHeavy
        ? first.weight > this.#firstLimit - weight
        : first.count >= this.#firstEntries;
      if (first.count > 0 && (firstIsFull || first.count === this.size)) {
        this.#evictFromFirst();
      } else {
        this.#evictFromMain();
      }
    }
  }

  /** Moves marked entries to MAIN until it finds one to evict. Falls back to MAIN if there is none. */
  #evictFromFirst(): void {
    const first = this.#first;
    while (first.count > 0) {
      const slot = this.#takeOldest(first);
      if (this.#marked[slot] === 0) {
        this.#turnIntoGhost(slot);
        return;
      }
      this.#joinMain(slot);
    }
    this.#evictFromMain();
  }

  /** Evicts one entry from MAIN, which must not be empty. */
  #evictFromMain(): void {
    for (;;) {
      this.#wrapHand();
      const slot = this.#takeOldest(this.#ahead);
      let grace = 0;
      if (this.#marked[slot] === 0) {
        grace = this.#nextGrace(slot);
        if (grace === 0) {
          if (this.#maxSize !== undefined) {
            this.#meanEvicted += (this.#sizes[slot]! - this.#meanEvicted) * MEAN_STEP;
          }
          this.#turnIntoGhost(slot);
          return;
        }
      }
      this.#join(this.#passed, slot);
      this.#state[slot]! |= grace << GRACE_SHIFT;
    }
  }

  /** Extra passes an unmarked entry in MAIN has used after one more, or 0 if it has none left. */
  #nextGrace(slot: number): number {
    // Entries that all weigh 1 are never lighter than the mean.
    if (this.#maxSize === undefined) {
      return 0;
    }
    const used = this.#state[slot]! >> GRACE_SHIFT;
    return used < this.#maxGrace && this.#sizes[slot]! * 2 ** used < this.#meanEvicted
      ? used + 1
      : 0;
  }

  /** Lets the hand go on at the oldest entry of MAIN once it has passed the newest. */
  #wrapHand(): void {
    if (this.#ahead.count === 0) {
      const empty = this.#ahead;
      this.#ahead = this.#passed;
      this.#passed = empty;
    }
  }

  /** Drops the value of an entry that has left its ring and moves its key to GHOST, forgetting the oldest ghosts to fit it. */
  #turnIntoGhost(slot: number): void {
    this.#values[slot] = undefined;
    const ghosts = this.#ghosts;
    const room = this.#limit - this.#weightOf(slot);
    while (ghosts.count >= this.#maxEntries || ghosts.weight > room) {
      const oldest = this.#takeOldest(ghosts);
      this.#release(this.#keys[oldest] as K, oldest);
    }
    this.#join(ghosts, slot);
  }

  /** Takes the oldest slot out of a ring, which must not be empty. The slot keeps its key. */
  #takeOldest(ring: Ring): number {
    const slots = ring.slots;
    const mask = slots.length - 1;
    let start = ring.start;
    let used = ring.used - 1;
    let slot = slots[start]!;
    while (slot === NONE) {
      start = (start + 1) & mask;
      used -= 1;
      slot = slots[start]!;
    }
    ring.start = (start + 1) & mask;
    ring.used = used;
    ring.count -= 1;
    ring.weight -= this.#weightOf(slot);
    return slot;
  }

  /** Takes a slot out of its ring, wherever it is. The slot keeps its key. */
  #leave(slot: number): void {
    const ring = this.#rings[this.#state[slot]! & RING_BITS]!;
    ring.slots[this.#at[slot]!] = NONE;
    ring.count -= 1;
    ring.weight -= this.#weightOf(slot);
  }

  #joinMain(slot: number): void {
    this.#wrapHand(); // Otherwise a hand that has passed the newest entry would visit this one next.
    this.#join(this.#ahead, slot);
  }

  /** Adds a slot to a ring as its newest, unmarked and with no grace used. */
  #join(ring: Ring, slot: number): void {
    if (ring.used === ring.slots.length) {
      this.#makeSpace(ring);
    }
    const index = (ring.start + ring.used) & (ring.slots.length - 1);
    ring.slots[index] = slot;
    ring.used += 1;
    ring.count += 1;
    ring.weight += this.#weightOf(slot);
    this.#at[slot] = index;
    this.#state[slot] = ring.id;
    this.#marked[slot] = 0;
  }

  /** Closes the holes of a full ring, and doubles its length if slots fill more than half of it. */
  #makeSpace(ring: Ring): void {
    const old = ring.slots;
    const slots = new Uint32Array(ring.count > old.length / 2 ? old.length * 2 : old.length);
    let used = 0;
    for (let i = 0; i < old.length; i++) {
      const slot = old[(ring.start + i) & (old.length - 1)]!;
      if (slot !== NONE) {
        this.#at[slot] = used;
        slots[used++] = slot;
      }
    }
    ring.slots = slots;
    ring.start = 0;
    ring.used = used;
  }

  /** Removes an entry or a ghost completely and makes its slot vacant. */
  #forget(key: K, slot: number): void {
    this.#leave(slot);
    this.#values[slot] = undefined;
    this.#release(key, slot);
  }

  /** Makes a slot vacant that is in no ring and holds no value. */
  #release(key: K, slot: number): void {
    this.#slots.delete(key);
    this.#keys[slot] = undefined;
    this.#at[slot] = this.#vacant;
    this.#vacant = slot;
  }

  /** Gives a new key a slot that is in no ring yet. */
  #claimSlot(key: K): number {
    const vacant = this.#vacant;
    const slot = vacant === NONE ? this.#keys.length : vacant;
    if (slot >= this.#at.length) {
      this.#grow();
    }
    // The steps that can run out of room come first, so a throw leaves the rings intact.
    this.#slots.set(key, slot);
    if (vacant !== NONE) {
      this.#vacant = this.#at[slot]!;
    }
    this.#keys[slot] = key;
    if (vacant === NONE && slot === this.#maxEntries * 2) {
      this.#trim();
    }
    return slot;
  }

  /** Gives back the spare room of the arrays, once every slot they can need exists. */
  #trim(): void {
    this.#values[this.#keys.length - 1] = undefined;
    this.#keys = this.#keys.slice();
    this.#values = this.#values.slice();
  }

  #grow(): void {
    // At most `maxEntries` entries and as many ghosts, and the slot that is never used.
    const length = Math.min(this.#at.length * 2, this.#maxEntries * 2 + 1);
    const marked = new Uint8Array(length);
    const state = new Uint8Array(length);
    const at = new Uint32Array(length);
    marked.set(this.#marked);
    state.set(this.#state);
    at.set(this.#at);
    if (this.#maxSize !== undefined) {
      const sizes = new Float64Array(length);
      sizes.set(this.#sizes);
      this.#sizes = sizes;
    }
    this.#state = state;
    this.#marked = marked;
    this.#at = at;
  }
}

/** One ring for each number, at that index. */
const makeRings = (): Ring[] => [FIRST, MAIN_A, MAIN_B, GHOST].map((id) => new Ring(id));

function requirePositiveInteger(name: string, value: unknown): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    throw new RangeError(`${name} must be a positive safe integer, got ${String(value)}`);
  }
}
