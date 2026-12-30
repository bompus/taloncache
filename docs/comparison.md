# Feature comparison

What each in-memory JavaScript cache in the benchmark cohort supports, read from its package metadata and TypeScript declarations on 2026-12-29. [Benchmarks](benchmarks.md) measures hit rates for `taloncache`'s three exports, speed for each package on the limit modes it supports, and memory for the seven caches in `bench/memory.json` (`@skj48817/caffeine-js` was not measured in the memory test). Each table lists `taloncache`'s three exports first, then the five benchmarked npm packages in alphabetical order.

## Eviction and capacity

Upfront memory comes from [Benchmarks § Memory](benchmarks.md#memory) (a cache configured for 1,000,000 entries holding 100 entries).

| Cache                 | Policy                           | Entry limit           | Byte or size limit    | High-limit upfront memory    |
| --------------------- | -------------------------------- | --------------------- | --------------------- | ---------------------------- |
| **`TalonCache`**      | Small queue + SIEVE + ghost keys | Yes (`maxEntries`)    | Yes (`maxSize`)       | Grows on demand              |
| **`SieveCache`**      | SIEVE                            | Yes (`maxEntries`)    | Yes (`maxSize`)       | Grows on demand              |
| **`LruCache`**        | LRU                              | Yes (`maxEntries`)    | Yes (`maxSize`)       | Grows on demand              |
| @httpx/sieve          | SIEVE                            | Yes (`maxSize` count) | No                    | Grows on demand              |
| @neophi/sieve-cache   | SIEVE                            | Yes (`maxSize` count) | No                    | Pre-allocates (25 MB for 1M) |
| @skj48817/caffeine-js | W-TinyLFU                        | Yes (`maximumSize`)   | Yes (`maximumWeight`) | Not measured                 |
| lru-cache             | LRU                              | Yes (`max`)           | Yes (`maxSize`)       | Pre-allocates (28 MB for 1M) |
| s3-fifo-cache         | S3-FIFO                          | Yes (`limit`)         | No                    | Grows on demand              |

In `@httpx/sieve` and `@neophi/sieve-cache`, the `maxSize` option caps the number of entries, not total byte size. In `taloncache` and `lru-cache`, `maxSize` caps the sum of per-entry sizes, and can be combined with an entry limit.

## Expiration, hooks and loaders

| Cache                 | TTL expiration                      | Eviction callback               | Loader or fetch                               |
| --------------------- | ----------------------------------- | ------------------------------- | --------------------------------------------- |
| **`TalonCache`**      | No                                  | No                              | No                                            |
| **`SieveCache`**      | No                                  | No                              | No                                            |
| **`LruCache`**        | No                                  | No                              | No                                            |
| @httpx/sieve          | Yes (`TimeSieveCache`)              | Yes (`onEviction`)              | Sync (`getOrSet`)                             |
| @neophi/sieve-cache   | No                                  | Yes (`evictHook`)               | No                                            |
| @skj48817/caffeine-js | Yes (write, read, custom)           | Yes (`removalListener`)         | Sync and async (`AsyncLoader`)                |
| lru-cache             | Yes (`ttl`, stale-while-revalidate) | Yes (`dispose`, `disposeAfter`) | Sync (`memoMethod`) and async (`fetchMethod`) |
| s3-fifo-cache         | No                                  | No                              | No                                            |

## Package

| Cache                                        | Version | Direct deps ↓ | License       |
| -------------------------------------------- | ------- | ------------: | ------------- |
| **`TalonCache` / `SieveCache` / `LruCache`** | 0.1.0   |             0 | MIT           |
| @httpx/sieve                                 | 0.2.1   |             0 | MIT           |
| @neophi/sieve-cache                          | 1.5.0   |             0 | MIT           |
| @skj48817/caffeine-js                        | 1.0.0   |             0 | MIT           |
| lru-cache                                    | 11.6.6  |             0 | BlueOak-1.0.0 |
| s3-fifo-cache                                | 0.1.2   |             0 | MIT           |

All three `taloncache` exports share one API, run in Bun, Node.js, Deno, Cloudflare Workers and browsers, and are split into separate entry points (`taloncache/talon`, `taloncache/sieve`, `taloncache/lru`) at 1.0 to 1.7 kB minified and gzipped. See the [Guide](guide.md) for methods and options.

## When another cache fits better

- Use `lru-cache` when you need TTL expiration, stale-while-revalidate, `dispose` hooks, or synchronous (`memoMethod`) or async (`fetchMethod`) loaders.
- Use `@skj48817/caffeine-js` when you want W-TinyLFU with TTL, removal listeners and async loaders built in.
- Use `@httpx/sieve` when you want SIEVE with TTL or an eviction callback and only need an entry count limit.
- Use Valkey or Redis when several processes must share one cache, or a plain `Map` for a few hundred entries.
