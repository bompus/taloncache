# Benchmarks

## Hits

The share of requests that found their value in the cache, in percent. For each log it is the mean of three cache sizes:
0.1%, 1% and 10% of the different keys (entry limit), or of their total size (size limit). Higher is better.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/hits-dark.svg?v=1">
  <img src="assets/hits-light.svg?v=1" alt="Extra hits of TalonCache and SieveCache against an LRU cache on eight logs. TalonCache has more hits on six logs with an entry limit and on all eight with a size limit. The tables below have the numbers." width="100%">
</picture>

**Entry limit**

| Log             | `TalonCache` | `SieveCache` | `LruCache` |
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

| Log             | `TalonCache` | `TalonCache`, `favor: "bytes"` | `SieveCache` | `LruCache` |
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
- **More hits are not always more bytes.** With a size limit, `TalonCache` prefers small entries. The share of
  bytes that came from the cache was 51.0% with `favor: "bytes"`, 50.4% with `SieveCache`, 50.3% with `TalonCache` and 49.1% with `LruCache`.

### How it was measured

- Each log is 1,000,000 requests in their recorded order. For each request, the test calls `get`, and `set` after a miss,
  starting with an empty cache. The counts are exact and do not depend on the computer.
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
  <source media="(prefers-color-scheme: dark)" srcset="assets/speed-dark.svg?v=3">
  <img src="assets/speed-light.svg?v=3" alt="Million requests per second of eight caches in Node.js and Bun, with an entry limit and with a size limit. SieveCache and the two other SIEVE packages are the fastest. The tables below have the numbers." width="100%">
</picture>

<!-- speed tables: written by scripts/make-speed.ts -->

**Node.js 26.15.1, entry limit**

| Cache               | Million requests per second ↑ | Against lru-cache, 10 cases: faster / unclear / slower |
| ------------------- | ----------------------------: | -----------------------------------------------------: |
| **`SieveCache`**    |                          20.0 |                                              8 / 2 / 0 |
| **`LruCache`**      |                          17.6 |                                              7 / 3 / 0 |
| **`TalonCache`**    |                          13.2 |                                              1 / 7 / 2 |
| @neophi/sieve-cache |                          20.9 |                                              8 / 2 / 0 |
| @httpx/sieve        |                          20.6 |                                              8 / 2 / 0 |
| lru-cache           |                          13.5 |                                                        |
| s3-fifo-cache       |                          13.3 |                                              1 / 9 / 0 |

**Node.js 26.15.1, size limit**

| Cache            | Million requests per second ↑ | Against lru-cache, 4 cases: faster / unclear / slower |
| ---------------- | ----------------------------: | ----------------------------------------------------: |
| **`SieveCache`** |                          17.0 |                                             4 / 0 / 0 |
| **`LruCache`**   |                          13.5 |                                             2 / 2 / 0 |
| **`TalonCache`** |                          11.3 |                                             1 / 3 / 0 |
| lru-cache        |                           9.6 |                                                       |
| caffeine-js      |                           7.4 |                                             0 / 2 / 2 |

**Bun 1.5.0, entry limit**

| Cache               | Million requests per second ↑ | Against lru-cache, 10 cases: faster / unclear / slower |
| ------------------- | ----------------------------: | -----------------------------------------------------: |
| **`SieveCache`**    |                          17.5 |                                              6 / 4 / 0 |
| **`LruCache`**      |                          15.9 |                                              4 / 6 / 0 |
| **`TalonCache`**    |                          10.2 |                                              0 / 5 / 5 |
| @neophi/sieve-cache |                          17.5 |                                              5 / 5 / 0 |
| @httpx/sieve        |                          17.0 |                                              6 / 4 / 0 |
| lru-cache           |                          12.3 |                                                        |
| s3-fifo-cache       |                          11.5 |                                              0 / 8 / 2 |

**Bun 1.5.0, size limit**

| Cache            | Million requests per second ↑ | Against lru-cache, 4 cases: faster / unclear / slower |
| ---------------- | ----------------------------: | ----------------------------------------------------: |
| **`SieveCache`** |                          10.8 |                                             2 / 2 / 0 |
| **`LruCache`**   |                           9.5 |                                             0 / 4 / 0 |
| **`TalonCache`** |                           7.1 |                                             0 / 2 / 2 |
| lru-cache        |                           8.2 |                                                       |
| caffeine-js      |                           5.7 |                                             0 / 2 / 2 |

<details>
<summary>Every case: million requests per second, median [slowest–fastest run]</summary>

**Node.js 26.15.1, entry limit**

| Log, cache size      |       SieveCache |         LruCache |       TalonCache | @neophi/sieve-cache |     @httpx/sieve |        lru-cache |    s3-fifo-cache |
| -------------------- | ---------------: | ---------------: | ---------------: | ------------------: | ---------------: | ---------------: | ---------------: |
| Zipf, 1%             | 22.5 [22.3–23.4] | 18.8 [18.4–18.9] | 16.8 [16.4–16.9] |    24.4 [24.3–24.4] | 24.3 [24.1–24.4] | 15.0 [15.0–15.2] | 16.2 [15.9–16.2] |
| Zipf, 10%            | 19.1 [18.3–19.5] | 14.2 [13.6–14.5] | 11.2 [10.7–11.8] |    19.7 [19.3–19.8] | 19.6 [19.6–20.0] | 10.9 [10.6–11.5] | 10.7 [10.0–10.7] |
| Twitter 52, 1%       | 28.9 [27.3–29.4] | 27.6 [26.5–28.5] | 21.7 [20.7–22.2] |    30.2 [28.6–30.2] | 28.6 [27.3–28.7] | 20.9 [20.2–21.3] | 20.8 [19.4–20.9] |
| Twitter 52, 10%      | 21.9 [14.6–24.1] | 19.1 [13.3–20.9] | 16.8 [10.7–18.4] |    23.4 [15.7–25.3] | 23.2 [15.8–24.6] | 14.9 [10.8–16.6] |  15.3 [9.2–16.4] |
| Meta KV 1, 1%        | 29.3 [25.3–29.3] | 29.2 [25.9–29.3] | 19.1 [16.7–19.2] |    30.2 [26.9–30.5] | 30.0 [26.2–30.0] | 21.7 [19.5–21.9] | 19.5 [16.5–19.6] |
| Meta KV 1, 10%       | 20.8 [15.3–21.7] | 20.8 [14.5–21.8] |  15.2 [9.4–15.7] |    21.8 [15.5–22.3] | 21.7 [15.3–22.2] | 15.7 [10.8–16.4] |  14.3 [9.8–15.3] |
| Meta CDN 1, 1%       | 22.0 [20.8–22.0] | 20.9 [20.0–21.2] | 17.0 [15.4–17.1] |    22.4 [21.4–22.6] | 21.8 [21.0–22.0] | 16.4 [15.6–16.5] | 16.8 [14.9–16.9] |
| Meta CDN 1, 10%      | 15.5 [13.5–17.5] | 13.9 [12.2–16.2] |    7.5 [6.5–9.1] |    16.0 [13.8–18.3] | 15.8 [13.2–18.1] |  10.6 [9.8–12.2] |   9.2 [8.2–11.0] |
| Wikimedia media, 1%  | 14.1 [11.2–15.8] |  11.9 [9.7–13.5] |   9.0 [7.5–10.4] |    14.7 [11.5–16.6] | 14.8 [11.8–16.5] |   9.4 [8.0–10.6] |   9.8 [7.7–11.1] |
| Wikimedia media, 10% |  12.9 [9.3–13.6] |   9.5 [7.7–10.0] |    6.8 [4.9–7.1] |     13.5 [9.7–13.5] |  13.1 [9.5–13.4] |    7.0 [5.5–7.4] |    7.3 [6.0–8.1] |

**Node.js 26.15.1, size limit**

| Log, cache size      |       SieveCache |         LruCache |       TalonCache |        lru-cache |     caffeine-js |
| -------------------- | ---------------: | ---------------: | ---------------: | ---------------: | --------------: |
| Twitter 52, 10%      | 25.4 [18.9–27.6] | 21.3 [15.6–24.2] | 16.1 [11.3–17.9] | 15.2 [11.5–16.6] | 10.6 [7.7–11.5] |
| Meta KV 1, 10%       | 23.0 [17.9–24.1] | 18.4 [13.4–18.6] | 14.7 [10.6–15.4] |  13.1 [9.7–13.3] | 10.3 [8.0–10.6] |
| Meta CDN 1, 10%      | 16.8 [12.2–18.7] | 13.8 [10.2–15.0] |  10.8 [6.9–12.4] |   9.6 [7.2–10.3] |   7.2 [4.6–7.9] |
| Wikimedia media, 10% |    8.5 [8.1–9.2] |    6.1 [6.0–6.7] |    6.4 [5.8–7.1] |    4.4 [4.3–4.8] |   3.9 [3.6–4.1] |

**Bun 1.5.0, entry limit**

| Log, cache size      |       SieveCache |         LruCache |       TalonCache | @neophi/sieve-cache |     @httpx/sieve |        lru-cache |    s3-fifo-cache |
| -------------------- | ---------------: | ---------------: | ---------------: | ------------------: | ---------------: | ---------------: | ---------------: |
| Zipf, 1%             | 29.2 [24.6–33.0] | 24.2 [21.7–26.9] | 17.4 [15.0–19.4] |    27.1 [24.9–30.0] | 27.0 [24.3–31.0] | 19.0 [17.9–22.1] | 17.8 [14.9–21.5] |
| Zipf, 10%            | 13.3 [11.9–14.2] |  11.0 [9.0–11.5] |    6.8 [5.7–7.0] |    13.9 [11.7–14.0] | 13.1 [11.9–13.7] |    8.7 [7.4–9.4] |    7.3 [6.4–7.6] |
| Twitter 52, 1%       | 37.0 [30.9–37.2] | 32.8 [27.9–34.3] | 24.2 [20.6–24.8] |    34.7 [28.3–34.8] | 32.6 [28.4–34.1] | 26.6 [23.3–29.1] | 28.0 [22.1–28.6] |
| Twitter 52, 10%      | 17.0 [16.3–19.4] | 14.3 [13.0–16.4] |  10.0 [9.2–11.5] |    17.8 [15.8–19.1] | 17.1 [15.4–18.7] | 12.1 [11.3–14.2] |   9.6 [8.8–10.5] |
| Meta KV 1, 1%        | 36.3 [29.5–36.4] | 37.7 [31.8–37.7] | 23.6 [18.3–24.1] |    35.4 [28.4–36.0] | 34.1 [28.7–34.3] | 26.7 [25.5–30.2] | 29.7 [22.3–29.8] |
| Meta KV 1, 10%       | 17.7 [11.2–18.1] | 15.5 [11.7–16.1] |    9.2 [7.1–9.8] |    17.6 [11.3–18.1] | 16.6 [11.3–16.8] |  11.4 [9.3–13.3] |  11.0 [7.5–11.1] |
| Meta CDN 1, 1%       | 25.3 [24.3–26.2] | 26.2 [24.1–27.1] | 16.1 [15.8–16.2] |    25.4 [23.1–28.2] | 24.7 [22.8–26.3] | 19.9 [19.3–21.2] | 19.2 [18.4–19.7] |
| Meta CDN 1, 10%      |  10.2 [9.7–10.8] |   8.8 [8.5–10.1] |    5.4 [5.2–6.1] |     10.7 [9.7–11.5] |  10.5 [9.7–11.2] |    7.5 [7.1–8.2] |    6.7 [6.5–7.3] |
| Wikimedia media, 1%  | 15.8 [14.4–18.2] | 16.7 [16.6–19.2] |   8.9 [7.4–10.3] |    16.0 [15.1–19.3] | 15.8 [15.7–19.6] | 13.2 [12.9–15.3] |   8.6 [7.0–12.2] |
| Wikimedia media, 10% |    4.2 [4.0–6.9] |    3.6 [3.0–5.9] |    2.6 [2.3–3.4] |       4.4 [3.9–6.9] |    4.5 [3.7–6.8] |    2.5 [2.2–4.1] |    3.3 [3.1–4.3] |

**Bun 1.5.0, size limit**

| Log, cache size      |       SieveCache |         LruCache |      TalonCache |        lru-cache |   caffeine-js |
| -------------------- | ---------------: | ---------------: | --------------: | ---------------: | ------------: |
| Twitter 52, 10%      | 16.2 [15.4–16.8] | 14.6 [13.6–15.5] |  9.6 [9.3–10.3] | 12.8 [12.1–14.7] | 8.0 [7.6–8.6] |
| Meta KV 1, 10%       |  14.9 [8.6–15.8] |  13.3 [8.2–14.0] | 10.7 [6.4–10.8] |  12.4 [7.3–12.6] | 9.3 [5.9–9.4] |
| Meta CDN 1, 10%      | 13.1 [11.1–13.6] |  10.6 [8.8–11.0] |   7.0 [6.1–7.0] |    9.0 [8.0–9.1] | 5.9 [5.0–6.0] |
| Wikimedia media, 10% |    4.3 [3.7–5.4] |    4.0 [3.1–4.9] |   3.6 [3.2–4.2] |    3.1 [2.5–3.9] | 2.5 [2.2–2.9] |

</details>

<!-- end of speed tables -->

- **`SieveCache` is as fast as the other SIEVE packages, not faster.** Against `@neophi/sieve-cache` and
  `@httpx/sieve`, 19 of the 20 cases show no clear difference, and both were faster in the other one. Those two have no
  size limit.
- **`TalonCache` is the slowest of the three.** With an entry limit it was slower than `lru-cache` in 7 of 20 cases, and
  faster in one. On these logs it had more hits than `lru-cache` and `SieveCache` in every case. Against either one, the
  extra hits make up for the extra time once a miss costs more than 0.01 ms, and in most cases far less.
- **The runs varied by 20 to 30%** in a typical case, so only larger differences are clear.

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
  s3-fifo-cache 0.1.2, on an Intel Core Ultra 7 270K Plus with Linux, on 2026-12-24.
- **Results:** [`bench/speed.json`](../bench/speed.json) has the time of every case. `bun scripts/make-speed.ts` writes
  the tables from it, and `bun scripts/make-figures.ts` draws all charts from the results in `bench/`.

## Memory

What each cache needs for itself, without the keys and values.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/memory-dark.svg?v=1">
  <img src="assets/memory-light.svg?v=1" alt="Memory of seven caches. In Node.js, LruCache and SieveCache need 98 bytes per entry and TalonCache 201. In Bun they need 160, 161 and 191. Two packages reserve 25 and 28 MB for a limit of 1,000,000 entries before it is used." width="100%">
</picture>

- **`TalonCache` needs more,** because it also remembers the keys of removed entries. The larger your values are, the less
  this matters.
- **A high limit costs nothing until it is used.** All caches here except `lru-cache` and `@neophi/sieve-cache` start small and grow.
- **The number changes with the size of the cache,** because a `Map` and arrays grow in steps.

### How memory was measured

Each cache with a limit of 100,000 entries got 300,000 different text keys, in a process of its own. The figure is the
memory in use after a garbage collection, minus that before the cache was made. The nearly empty caches have a limit of
1,000,000 entries and hold 100. Median of three processes, which differed by 0.2 bytes per entry at most. The results are in
[`bench/memory.json`](../bench/memory.json), and the versions are those of the speed test.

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
