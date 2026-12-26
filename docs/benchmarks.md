# Benchmarks

## Hits

The share of requests that found their value in the cache, in percent. For each log it is the mean of three cache sizes:
0.1%, 1% and 10% of the different keys (entry limit), or of their total size (size limit). Higher is better.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/hits-dark.svg?v=1">
  <img src="assets/hits-light.svg?v=1" alt="Extra hits of TalonCache and SieveCache against an LRU cache on eight logs. TalonCache has more hits on six logs with an entry limit and on all eight with a size limit. The tables below have the numbers." width="100%">
</picture>

**Entry limit**

| Hits, % ↑       | `TalonCache` | `SieveCache` | `LruCache` |
| --------------- | -----------: | -----------: | ---------: |
| Twitter 26      |         69.7 |     **72.2** |       72.0 |
| Twitter 52      |     **67.7** |         65.9 |       64.8 |
| Meta KV 1       |     **60.8** |         60.3 |       58.8 |
| Meta KV 2       |     **63.3** |         62.7 |       61.5 |
| Meta CDN 1      |     **53.3** |         53.1 |       52.9 |
| Meta CDN 2      |         30.5 |         30.5 |   **30.9** |
| Wikimedia media |     **18.2** |         16.6 |       12.3 |
| Wikimedia text  |     **18.1** |         16.4 |       13.4 |
| **Mean**        |     **47.7** |         47.2 |       45.8 |

**Size limit**

| Hits, % ↑       | `TalonCache` | `TalonCache`, `favor: "bytes"` | `SieveCache` | `LruCache` |
| --------------- | -----------: | -----------------------------: | -----------: | ---------: |
| Twitter 26      |     **69.6** |                           64.8 |         65.7 |       62.7 |
| Twitter 52      |     **68.1** |                           67.1 |         65.8 |       64.4 |
| Meta KV 1       |     **64.8** |                           62.7 |         61.6 |       59.5 |
| Meta KV 2       |     **64.7** |                           62.5 |         62.0 |       61.2 |
| Meta CDN 1      |     **51.9** |                           50.8 |         50.9 |       51.4 |
| Meta CDN 2      |     **28.3** |                           27.3 |         27.5 |       28.0 |
| Wikimedia media |     **19.9** |                           19.2 |         18.0 |       13.2 |
| Wikimedia text  |     **16.0** |                           15.9 |         14.7 |       12.3 |
| **Mean**        |     **47.9** |                           46.3 |         45.8 |       44.1 |

- **No cache is best everywhere.** `LruCache` has the most hits on the second Meta CDN log with an entry limit.
- **More hits are not always more bytes.** With a size limit, `TalonCache` prefers small entries. The share of bytes
  that came from the cache was 51.0% with `favor: "bytes"`, 50.4% with `SieveCache`, 50.3% with `TalonCache` and 49.1%
  with `LruCache`.

### How it was measured

- Each log is 1,000,000 requests in their recorded order. For each request, the test calls `get`, and `set` after a
  miss, starting with an empty cache. The counts are exact and do not depend on the computer.
- `TalonCache` was designed on other logs, or other parts of these logs. For the size limit, two candidates were then
  tried on the logs above, and the one with more hits became `TalonCache`.
- `favor: "bytes"` was chosen with the logs above, so it had one more test, on the third million requests of Twitter 52,
  Meta KV 1, Meta CDN 1 and Wikimedia media. There, 0.7 points more bytes came from the cache than without it, and there
  were about 1 point fewer hits.
- Measured on 2026-12-23.

## Speed

How many requests per second each cache handles, one at a time. A request is one `get`, and one `set` after a miss. The
time to get a missing value is not included, so a cache with more hits can still save time in an application.

`TalonCache`, `SieveCache` and `LruCache` come first, then the npm packages, each group from fastest to slowest. The rate
is the geometric mean over all cases.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/speed-dark.svg?v=4">
  <img src="assets/speed-light.svg?v=4" alt="Million requests per second of eight caches in Node.js and Bun, with an entry limit and with a size limit. SieveCache and the two other SIEVE packages are the fastest. The tables below have the numbers." width="100%">
</picture>

<!-- speed tables: written by scripts/make-speed.ts -->

**Node.js 26.15.1, entry limit**

| Cache               | Million requests per second ↑ | Against lru-cache, 10 cases: faster / unclear / slower |
| ------------------- | ----------------------------: | -----------------------------------------------------: |
| **`SieveCache`**    |                          22.8 |                                             10 / 0 / 0 |
| **`LruCache`**      |                          20.1 |                                             10 / 0 / 0 |
| **`TalonCache`**    |                          15.5 |                                              3 / 5 / 2 |
| @neophi/sieve-cache |                          23.4 |                                             10 / 0 / 0 |
| @httpx/sieve        |                          22.9 |                                             10 / 0 / 0 |
| s3-fifo-cache       |                          15.9 |                                              2 / 6 / 2 |
| lru-cache           |                          15.5 |                                                        |

**Node.js 26.15.1, size limit**

| Cache            | Million requests per second ↑ | Against lru-cache, 4 cases: faster / unclear / slower |
| ---------------- | ----------------------------: | ----------------------------------------------------: |
| **`SieveCache`** |                          20.6 |                                             4 / 0 / 0 |
| **`LruCache`**   |                          16.7 |                                             4 / 0 / 0 |
| **`TalonCache`** |                          14.7 |                                             3 / 1 / 0 |
| lru-cache        |                          11.5 |                                                       |
| caffeine-js      |                           9.0 |                                             0 / 0 / 4 |

**Bun 1.5.0, entry limit**

| Cache               | Million requests per second ↑ | Against lru-cache, 10 cases: faster / unclear / slower |
| ------------------- | ----------------------------: | -----------------------------------------------------: |
| **`SieveCache`**    |                          23.7 |                                             10 / 0 / 0 |
| **`LruCache`**      |                          21.8 |                                              9 / 1 / 0 |
| **`TalonCache`**    |                          14.5 |                                              0 / 2 / 8 |
| @neophi/sieve-cache |                          23.7 |                                             10 / 0 / 0 |
| @httpx/sieve        |                          22.8 |                                             10 / 0 / 0 |
| lru-cache           |                          17.8 |                                                        |
| s3-fifo-cache       |                          16.7 |                                              2 / 6 / 2 |

**Bun 1.5.0, size limit**

| Cache            | Million requests per second ↑ | Against lru-cache, 4 cases: faster / unclear / slower |
| ---------------- | ----------------------------: | ----------------------------------------------------: |
| **`SieveCache`** |                          16.1 |                                             3 / 1 / 0 |
| **`LruCache`**   |                          14.5 |                                             3 / 1 / 0 |
| **`TalonCache`** |                          10.6 |                                             0 / 1 / 3 |
| lru-cache        |                          12.7 |                                                       |
| caffeine-js      |                           8.2 |                                             0 / 0 / 4 |

<details>
<summary>Every case: million requests per second, median [slowest–fastest run]</summary>

**Node.js 26.15.1, entry limit**

| Log, cache size ↑    |       SieveCache |         LruCache |       TalonCache | @neophi/sieve-cache |     @httpx/sieve |    s3-fifo-cache |        lru-cache |
| -------------------- | ---------------: | ---------------: | ---------------: | ------------------: | ---------------: | ---------------: | ---------------: |
| Zipf, 1%             | 22.8 [21.6–24.7] | 18.1 [17.6–20.1] | 16.4 [15.7–18.4] |    23.9 [23.1–25.9] | 23.8 [23.4–25.8] | 15.5 [14.8–18.1] | 14.6 [14.3–16.3] |
| Zipf, 10%            | 22.8 [19.3–23.2] | 18.2 [14.5–18.6] | 14.8 [10.8–15.8] |    23.2 [20.5–23.3] | 23.3 [20.2–23.6] | 14.0 [11.4–14.8] | 13.8 [11.3–14.3] |
| Twitter 52, 1%       | 30.0 [29.9–30.7] | 29.0 [28.5–29.7] | 22.8 [22.6–23.7] |    31.2 [30.7–31.7] | 29.7 [29.3–30.5] | 22.5 [21.6–23.1] | 22.1 [21.9–22.3] |
| Twitter 52, 10%      | 28.3 [24.4–28.4] | 24.1 [21.6–24.5] | 23.5 [19.3–24.2] |    28.2 [26.3–28.9] | 27.6 [25.4–28.1] | 21.8 [17.2–22.5] | 18.9 [17.1–19.3] |
| Meta KV 1, 1%        | 30.0 [29.8–30.1] | 30.3 [29.9–30.3] | 19.8 [19.4–20.0] |    31.3 [30.8–31.5] | 31.0 [30.5–31.0] | 21.0 [20.4–21.0] | 22.7 [22.4–22.7] |
| Meta KV 1, 10%       | 25.7 [25.1–25.9] | 26.0 [25.6–26.5] | 19.5 [19.4–19.8] |    25.9 [25.6–26.0] | 25.4 [24.9–25.6] | 19.2 [18.6–19.3] | 19.4 [19.3–19.5] |
| Meta CDN 1, 1%       | 22.7 [22.6–23.2] | 21.9 [21.8–22.5] | 17.7 [17.7–18.1] |    23.3 [23.3–24.0] | 22.9 [22.7–23.2] | 18.4 [18.3–18.8] | 17.2 [17.1–17.4] |
| Meta CDN 1, 10%      | 18.9 [18.8–19.4] | 17.2 [17.1–17.8] |  10.2 [9.7–10.7] |    19.4 [18.9–20.1] | 19.1 [18.5–19.6] | 12.0 [11.8–12.6] | 12.9 [12.6–13.5] |
| Wikimedia media, 1%  | 16.1 [15.9–16.5] | 13.7 [13.5–14.2] | 10.6 [10.4–10.9] |    16.9 [16.8–17.6] | 16.8 [16.7–17.4] | 11.8 [11.5–12.1] | 10.8 [10.6–11.1] |
| Wikimedia media, 10% | 16.0 [13.2–16.6] | 11.5 [10.1–11.6] |    8.3 [7.2–8.3] |    16.2 [13.7–16.8] | 15.5 [13.4–15.7] |    9.3 [8.8–9.3] |    8.8 [7.6–8.9] |

**Node.js 26.15.1, size limit**

| Log, cache size ↑    |       SieveCache |         LruCache |       TalonCache |        lru-cache |      caffeine-js |
| -------------------- | ---------------: | ---------------: | ---------------: | ---------------: | ---------------: |
| Twitter 52, 10%      | 30.5 [27.8–31.5] | 27.1 [24.8–28.2] | 21.5 [18.9–23.2] | 18.4 [16.8–18.9] | 13.1 [11.8–13.4] |
| Meta KV 1, 10%       | 29.0 [28.2–31.3] | 24.1 [23.8–26.4] | 20.1 [19.0–22.9] | 16.4 [16.1–17.7] | 12.5 [12.0–13.2] |
| Meta CDN 1, 10%      | 20.1 [19.9–20.5] | 16.7 [16.3–17.0] | 13.7 [13.1–14.4] | 11.3 [11.2–11.8] |    8.7 [8.4–9.0] |
| Wikimedia media, 10% |  10.2 [8.4–10.2] |    7.2 [6.7–7.3] |    7.9 [6.7–7.9] |    5.2 [4.9–5.2] |    4.6 [4.3–4.6] |

**Bun 1.5.0, entry limit**

| Log, cache size ↑    |       SieveCache |         LruCache |       TalonCache | @neophi/sieve-cache |     @httpx/sieve |        lru-cache |    s3-fifo-cache |
| -------------------- | ---------------: | ---------------: | ---------------: | ------------------: | ---------------: | ---------------: | ---------------: |
| Zipf, 1%             | 34.6 [32.7–34.9] | 27.3 [26.8–27.8] | 20.6 [20.5–22.1] |    32.7 [32.4–32.8] | 31.9 [31.7–32.2] | 22.8 [22.8–22.9] | 24.1 [23.8–26.0] |
| Zipf, 10%            | 20.0 [19.3–20.1] | 16.0 [15.7–16.1] | 11.1 [11.1–11.2] |    19.9 [19.5–20.0] | 19.2 [19.0–19.4] | 13.1 [12.6–13.7] | 11.9 [11.8–13.0] |
| Twitter 52, 1%       | 40.1 [39.2–40.8] | 35.1 [34.9–35.5] | 27.5 [26.9–28.5] |    36.6 [35.7–36.6] | 34.7 [34.5–35.7] | 30.6 [28.9–30.7] | 31.8 [31.6–33.4] |
| Twitter 52, 10%      | 26.6 [25.7–27.2] | 22.3 [22.1–23.1] | 17.0 [16.5–18.2] |    25.9 [25.4–26.1] | 24.9 [24.7–25.8] | 19.4 [18.1–20.1] | 15.8 [15.2–17.3] |
| Meta KV 1, 1%        | 37.3 [35.3–37.9] | 39.4 [38.8–39.7] | 24.8 [24.4–25.8] |    35.6 [35.2–35.7] | 35.9 [35.7–37.4] | 31.0 [29.8–31.2] | 31.8 [31.3–33.4] |
| Meta KV 1, 10%       | 23.6 [18.3–24.6] | 21.5 [18.7–22.5] | 14.2 [12.8–14.5] |    24.2 [19.1–25.6] | 21.8 [19.4–24.0] | 17.6 [15.1–17.7] | 16.0 [12.8–17.6] |
| Meta CDN 1, 1%       | 27.6 [26.4–28.4] | 28.3 [27.1–29.2] | 18.2 [17.4–19.0] |    28.9 [27.0–29.2] | 27.0 [25.7–27.2] | 22.5 [22.2–22.9] | 23.3 [21.5–24.1] |
| Meta CDN 1, 10%      | 14.2 [13.4–15.1] | 14.1 [12.3–14.6] |    8.6 [7.6–9.3] |    15.3 [14.3–15.7] | 14.8 [13.8–15.6] | 11.6 [10.3–12.4] |  10.2 [9.0–10.8] |
| Wikimedia media, 1%  | 20.8 [20.7–22.0] | 21.7 [21.2–22.1] | 11.9 [11.3–12.3] |    22.2 [22.1–22.2] | 20.9 [20.4–21.3] | 17.3 [17.2–17.4] | 14.2 [13.6–14.6] |
| Wikimedia media, 10% |  10.6 [8.4–11.1] |    9.5 [7.5–9.6] |    5.8 [4.2–5.9] |     11.1 [9.0–11.2] |  10.9 [8.4–11.0] |    7.2 [5.6–7.4] |    7.0 [5.2–7.0] |

**Bun 1.5.0, size limit**

| Log, cache size ↑    |       SieveCache |         LruCache |       TalonCache |        lru-cache |      caffeine-js |
| -------------------- | ---------------: | ---------------: | ---------------: | ---------------: | ---------------: |
| Twitter 52, 10%      | 24.2 [23.8–26.2] | 22.5 [21.9–23.8] | 15.0 [14.8–16.7] | 19.6 [19.4–21.0] | 11.5 [11.1–11.9] |
| Meta KV 1, 10%       | 21.3 [20.6–21.8] | 18.3 [17.8–18.8] | 14.9 [14.9–15.8] | 16.4 [16.1–17.1] | 12.3 [12.1–12.8] |
| Meta CDN 1, 10%      | 17.1 [13.3–17.2] | 14.7 [12.5–15.7] |    9.2 [8.6–9.8] | 13.1 [11.7–13.9] |    7.6 [6.8–8.0] |
| Wikimedia media, 10% |    7.7 [7.7–8.5] |    7.3 [7.3–7.8] |    6.2 [6.0–6.6] |    6.1 [6.0–6.8] |    4.2 [4.0–4.3] |

</details>

<!-- end of speed tables -->

- **`SieveCache` is as fast as the other SIEVE packages, not faster.** Against `@neophi/sieve-cache` and
  `@httpx/sieve`, 16 of the 20 cases each show no clear difference. In the others, `@neophi/sieve-cache` was faster in 3
  and slower in 1, and `@httpx/sieve` faster in 2 and slower in 2. Those two have no size limit.
- **`TalonCache` is the slowest of the three.** With an entry limit it was slower than `lru-cache` in 2 of 10 cases in
  Node.js and faster in 3. In Bun it was slower in 8 of 10. On these logs it had more hits than `lru-cache` and
  `SieveCache` in every case. Against either one, the extra hits make up for the extra time once a miss costs more than
  0.01 ms, and in most cases far less.
- **Bun is faster with few entries and slower with many.** With an entry limit of 1%, our three caches were clearly
  faster in Bun than in Node.js in 14 of 15 cases. With a limit of 10% of the keys or of their size, they were clearly
  slower in 20 of 27 cases and clearly faster in none. With an entry limit this is reported as
  [oven-sh/bun#51220](https://github.com/oven-sh/bun/issues/51220), which is also a possible cause with a size limit.
- **The runs of a cache differed by 7 to 8%** in a typical case, so smaller differences are often not clear.

### How speed was measured

Every cache replayed the first million requests of a log with this loop, where `size` is left out with an entry limit:

```js
for (const [key, size] of requests) {
  if (cache.get(key) === undefined) cache.set(key, value, size);
  else hits++;
}
```

- **Cases:** an entry limit of 1% and 10% of the different keys, and a size limit of 10% of their total size.
- **Order:** all caches of a case take turns in one process, 50,000 requests at a time, in a changing order. After one
  round to warm up, each part runs three times and the fastest counts.
- **Runs:** three processes for each runtime, one at a time. The tables show the median.
- **Clear differences:** a difference counts only if it is over 3%, over the difference between two identical
  `SieveCache` arms, and no run of one cache overlaps a run of the other.
- **Versions:** @httpx/sieve 0.2.1, @neophi/sieve-cache 1.5.0, @skj48817/caffeine-js 1.0.0, lru-cache 11.6.6 and
  s3-fifo-cache 0.1.2, on an Intel Core Ultra 7 270K Plus with memory at 6000 MT/s and Linux, on 2026-12-24. The
  processor did not slow down from heat during any run.
- **Results:** [`bench/speed.json`](../bench/speed.json) has the time of every case. `bun scripts/make-speed.ts` writes
  the tables from it, and `bun scripts/make-figures.ts` draws all charts from the results in `bench/`.

## Memory

What each cache needs for itself, without the keys and values.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/memory-dark.svg?v=1">
  <img src="assets/memory-light.svg?v=1" alt="Memory of seven caches. In Node.js, LruCache and SieveCache need 98 bytes per entry and TalonCache 201. In Bun they need 160, 161 and 191. Two packages reserve 25 and 28 MB for a limit of 1,000,000 entries before it is used." width="100%">
</picture>

- **`TalonCache` needs more,** because it also remembers the keys of removed entries. The larger your values are, the
  less this matters.
- **A high limit costs nothing until it is used.** All caches here except `lru-cache` and `@neophi/sieve-cache` start
  small and grow.
- **The number changes with the size of the cache,** because a `Map` and arrays grow in steps. A `Map` grows at other
  sizes in Bun than in Node.js, so the difference between the two is larger at some limits and gone at others. At
  100,000 entries, the extra memory of `LruCache` and `SieveCache` in Bun is that of their `Map`, reported as
  [oven-sh/bun#51761](https://github.com/oven-sh/bun/issues/51761).

### How memory was measured

Each cache with a limit of 100,000 entries got 300,000 different text keys, in a process of its own. The figure is the
memory in use after a garbage collection, minus that before the cache was made. The nearly empty caches have a limit of
1,000,000 entries and hold 100. Median of three processes, which differed by 0.2 bytes per entry at most. The results are in
[`bench/memory.json`](../bench/memory.json), and the versions are those of the speed test.

No key was read in this test. Once entries are read, `TalonCache` also fills its second queue and needs 10 to 11 bytes
more per entry at this limit (Node.js and Bun, 2026-12-26).

## The logs

| Name                  | Source                                                                                                                              | License        |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Twitter 26, 52        | [Twitter cache traces](https://github.com/twitter/cache-trace), clusters 26 and 52                                                  | CC BY 4.0      |
| Meta KV 1, 2          | [CacheLib traces](https://cachelib.org/docs/Cache_Library_User_Guides/Cachebench_FB_HW_eval/), key-value cache, 2022-10 and 2024-01 | Apache-2.0     |
| Meta CDN 1, 2         | the same, content delivery network, clusters `reag` and `rnha`                                                                      | Apache-2.0     |
| Wikimedia media, text | [Wikimedia caching dataset](https://wikitech.wikimedia.org/wiki/Data_Platform/Data_Lake/Traffic/Caching), 2019                      | CC0, CC BY 4.0 |

For the hits of Twitter 52, Meta KV 1, Meta CDN 1 and Wikimedia media, the test uses the second million requests, because the first
million was used during development. For the others, it uses the first million. The speed test also has a generated log,
Zipf: a few keys are asked for very often and most of them rarely (exponent 0.99).
