# Design notes

Why the code is built the way it is, for anyone who wants to change it.

## Why `TalonCache` keeps its queues in rings

`TalonCache` has three queues: new entries, the SIEVE queue, and the keys of removed entries. Each entry has a numbered
slot, and a queue is a **ring**: an array of slot numbers in order, whose end continues at its start. The SIEVE queue
is two rings, for the entries its pointer still has to visit and those it has passed. They swap when the pointer
reaches the end.

The first version used **linked lists** instead: two arrays that held, for each slot, the next newer and the next older
slot. Both versions make the same choices, so the hits are the same.

Rings were chosen on 2026-12-24 because they took less time in every group of tests:

| Time per request, linked lists = 100 ↓ | Rings, median [lowest–highest run] |
| -------------------------------------- | ---------------------------------: |
| Node.js 26.15.1, entry limit           |                   95.3 [95.1–95.5] |
| Node.js 26.15.1, size limit            |                   96.1 [95.5–96.3] |
| Bun 1.5.0, entry limit                 |                   95.7 [95.1–95.9] |
| Bun 1.5.0, size limit                  |                   90.5 [89.8–90.7] |

Each group is the geometric mean over parts of the Twitter 52, Meta CDN 1 and Wikimedia media logs, in three runs. A
second copy of the linked lists in the same runs came to between 99.0 and 100.8.

A likely reason is memory access. Taking an entry out of a linked list also changes its two neighbors, which can be
anywhere in memory. A ring is read and written in order. This was not measured separately.

Rings have costs too:

- The bundle with only `TalonCache` is 1.7 kB instead of 1.4 kB (minified, gzip).
- Removing an entry from the middle leaves a hole, so a full ring is copied without its holes. A test checks that
  deleting entries does not make a ring grow without end.
- Once entries are read, the SIEVE queue fills, and the rings need more memory than the lists: 11 bytes more per entry with a
  limit of 100,000, and 18 with 65,537, because the length of a ring doubles when it grows (Node.js and Bun, 2026-12-26).
  While no entry is read, both need the same.

### When to look at this again

The lead is small, and it comes from how today's runtimes and processors work. It can shrink or turn around with a new
version of V8 (Node.js) or JavaScriptCore (Bun). Compare again when a new major version of either comes out, or when
`TalonCache` gets slower against the other caches in the [benchmarks](benchmarks.md#speed).

The last version with linked lists is commit `2ac0b1f`:

```sh
git show 2ac0b1f:src/talon.ts > talon-lists.ts
```

It lacks two later changes, for caches with both limits and for keys that are set again with the same size. Tests that
only set a key after a miss, with one limit, do not need them.

Run both in one process, in turns, as in [how speed was measured](benchmarks.md#how-speed-was-measured), and add a
second copy of one of them to see the noise. Small differences in the code matter: rings that were looked up in an
array each time, instead of having a field each, were 2 to 3% slower than linked lists in Node.js. If linked lists win in both
runtimes, go back to them.

### What else was tried

- **An object for each entry, linked to the next and the previous one.** It took 9% less time than linked arrays with an
  entry limit in Node.js, but 8% more with a size limit, and more memory per entry: 291 bytes instead of 214. In Bun it took
  10 to 13% less.
- **Fewer remembered keys.** Half as many took about 13% less time with an entry limit, but cost 0.2 to 0.3 points
  of hits, and hits are what it is for.

## Why `SieveCache` keeps its linked list

A `Map` keeps its keys in the order they were added, which is the order of a SIEVE queue. So the list can go: an iterator
of the `Map` can be the pointer. That took 8 to 28% less memory per entry, depending on the runtime and the number of
entries. With a size limit it also took about 5% less time in Node.js, but about 8% more in Bun. `SieveCache` is for speed, so it keeps the list.

If you try it again: an iterator that waits keeps old copies of the `Map`'s table alive. Memory then grows while
entries are deleted and added without an eviction, unless the iterator is replaced from time to time.
