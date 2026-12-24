# TalonCache guide

The [README](../README.md) helps you choose a cache. This guide describes the options and methods, which are the same
for `TalonCache`, `SieveCache` and `LruCache`, and how each one chooses what to remove.

## Limits

Set `maxEntries`, `maxSize` or both. Each is a whole number of 1 or more.

```ts
import { LruCache, SieveCache, TalonCache } from "taloncache";

const byCount = new SieveCache<string, string>({ maxEntries: 1000 });
const bySize = new TalonCache<string, Uint8Array>({ maxSize: 64 * 1024 * 1024 });
const byBoth = new LruCache<string, string>({ maxEntries: 1000, maxSize: 5_000_000 });
```

With `maxSize`, give each entry its size as the third argument of `set`. The unit is yours: bytes, characters or
anything else that you can add up. The cache does not measure values, and does not count the memory it needs for itself.

```ts
bySize.set("logo", new Uint8Array(2048), 2048);
```

A cache starts small and grows with its entries, so a high limit costs nothing until it is used.

## Methods

| Method                   | What it does                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| `get(key)`               | Returns the value, or `undefined`. Counts as a use of the entry.                                |
| `peek(key)`              | Returns the value, or `undefined`. Does not count as a use.                                     |
| `has(key)`               | Tells whether the key is stored. Does not count as a use.                                       |
| `set(key, value, size?)` | Stores a value and removes others to make room. Returns `false` if it is larger than `maxSize`. |
| `delete(key)`            | Removes an entry. Returns whether it was stored.                                                |
| `clear()`                | Removes all entries and frees their memory.                                                     |
| `size`                   | The number of entries.                                                                          |
| `totalSize`              | The sum of the sizes, or 0 without `maxSize`.                                                   |
| `entries()`              | Goes through the entries as `[key, value]`. `for (const [key, value] of cache)` does the same.  |

Keys can be of any type and are compared as in a `Map`: two objects are the same key only if they are the same object.

If you store `undefined` as a value, `get` cannot tell it from a missing key. Use `has` then.

With `SieveCache` and `TalonCache`, a key that you set again with the same size keeps its place, so refreshing a value does
not cost it its chance to stay. With another size it starts again as a new entry. With `LruCache`, setting a key always
makes it the newest.

When `set` returns `false`, the new value is not stored, and an older value under the same key is removed. So the cache
never returns a value that you tried to replace.

## How each cache chooses

### SieveCache

Entries wait in a line, in the order they were added. `get` only marks an entry, so a read is very little work. To make
room, a pointer moves along the line, clears the marks it finds and removes the first entry without one. The next search
continues from there. This is [SIEVE](https://www.usenix.org/conference/nsdi24/presentation/zhang-yazhuo), published in 2024.

### TalonCache

New entries first go to a short line that holds a tenth of the limit, or with both limits, of the one that is reached.
Those that are read there move on to a SIEVE line, and the others are removed. So a value that is asked for only once does
not push out one that is used often.

The cache also remembers the keys of removed entries, without their values. If such a key is set again, it goes straight
to the SIEVE line. With `maxSize`, small entries get up to three more chances before they are removed, because many small
entries give more hits than one large one.

That has a cost: it takes more time per request than the others, and remembers up to as many removed keys as `maxEntries`
allows, or as have the total size `maxSize`.

`favor: "bytes"` turns off the extra chances for small entries. Then there are fewer hits, but more bytes come from the
cache, for example to save bandwidth:

```ts
const images = new TalonCache<string, Uint8Array>({ maxSize: 500_000_000, favor: "bytes" });
```

### LruCache

Entries wait in the order they were last used. `get` and `set` make an entry the newest, and the oldest is removed. LRU
means "least recently used". Its choices are easy to predict, and it goes through its entries in that same order.

## Going through the entries

`SieveCache` starts with the entry that was added first, and `LruCache` with the least recently used one. `TalonCache` uses
the order in which it first met the keys. None of this counts as a use.

You may change the cache meanwhile. `SieveCache` and `TalonCache` then behave like a `Map`: entries that you add come
later. `LruCache` goes through the keys it had at the start and skips those that are gone.

## Error messages

- `set maxEntries, maxSize or both` (`TypeError`): the options have no limit. Check the spelling of the option.
- `maxEntries must be a positive safe integer, got …` (`RangeError`), and the same for `maxSize`: the limit is not a whole
  number of 1 or more. To have no limit of one kind, leave the option out.
- `size must be a positive safe integer, got undefined` (`RangeError`): the cache has `maxSize`, so `set` needs a size. Use
  1 for an empty value.
- `favor must be "hits" or "bytes", got …` (`RangeError`): `TalonCache` knows only these two.
- `Map maximum size exceeded` (`RangeError`): Node.js, Deno, Workers and Chrome allow about 16.7 million keys in a `Map`,
  and each cache uses one. For `TalonCache`, the removed keys it remembers count too.
