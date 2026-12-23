# Benchmarks

## Hits

The share of requests that found their value in the cache, in percent. For each log it is the mean of three cache sizes:
0.1%, 1% and 10% of the different keys (entry limit), or of their total size (size limit). Higher is better.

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

<!-- speed tables: written by scripts/make-speed.ts -->

**Node.js 26.15.1, entry limit**

| Cache               | Million requests per second ↑ | Against lru-cache, 10 cases: faster / unclear / slower |
| ------------------- | ----------------------------: | -----------------------------------------------------: |
| **`SieveCache`**    |                          16.3 |                                             10 / 0 / 0 |
| **`LruCache`**      |                          14.1 |                                              9 / 1 / 0 |
| **`TalonCache`**    |                           9.6 |                                              0 / 4 / 6 |
| @httpx/sieve        |                          16.7 |                                             10 / 0 / 0 |
| @neophi/sieve-cache |                          16.7 |                                              6 / 4 / 0 |
| lru-cache           |                          11.1 |                                                        |
| s3-fifo-cache       |                          10.4 |                                              0 / 7 / 3 |

**Node.js 26.15.1, size limit**

| Cache            | Million requests per second ↑ | Against lru-cache, 4 cases: faster / unclear / slower |
| ---------------- | ----------------------------: | ----------------------------------------------------: |
| **`SieveCache`** |                          12.7 |                                             3 / 1 / 0 |
| **`LruCache`**   |                          10.1 |                                             3 / 1 / 0 |
| **`TalonCache`** |                           7.7 |                                             0 / 4 / 0 |
| lru-cache        |                           7.1 |                                                       |
| caffeine-js      |                           5.3 |                                             0 / 1 / 3 |

**Bun 1.5.0, entry limit**

| Cache               | Million requests per second ↑ | Against lru-cache, 10 cases: faster / unclear / slower |
| ------------------- | ----------------------------: | -----------------------------------------------------: |
| **`SieveCache`**    |                          15.6 |                                              4 / 6 / 0 |
| **`LruCache`**      |                          14.1 |                                              3 / 7 / 0 |
| **`TalonCache`**    |                           8.5 |                                              0 / 5 / 5 |
| @neophi/sieve-cache |                          15.4 |                                              4 / 6 / 0 |
| @httpx/sieve        |                          14.9 |                                              3 / 7 / 0 |
| lru-cache           |                          11.1 |                                                        |
| s3-fifo-cache       |                          10.3 |                                             0 / 10 / 0 |

**Bun 1.5.0, size limit**

| Cache            | Million requests per second ↑ | Against lru-cache, 4 cases: faster / unclear / slower |
| ---------------- | ----------------------------: | ----------------------------------------------------: |
| **`SieveCache`** |                           7.8 |                                             0 / 4 / 0 |
| **`LruCache`**   |                           6.5 |                                             0 / 4 / 0 |
| **`TalonCache`** |                           4.4 |                                             0 / 4 / 0 |
| lru-cache        |                           5.6 |                                                       |
| caffeine-js      |                           4.2 |                                             0 / 3 / 1 |

<details>
<summary>Every case: million requests per second, median [slowest–fastest run]</summary>

**Node.js 26.15.1, entry limit**

| Log, cache size      |       SieveCache |         LruCache |       TalonCache |     @httpx/sieve | @neophi/sieve-cache |        lru-cache |    s3-fifo-cache |
| -------------------- | ---------------: | ---------------: | ---------------: | ---------------: | ------------------: | ---------------: | ---------------: |
| Zipf, 1%             | 20.2 [19.2–21.3] | 16.4 [16.0–17.1] | 13.6 [13.6–14.0] | 21.4 [20.8–22.7] |    21.9 [20.8–23.0] | 13.2 [12.8–13.8] | 13.8 [12.9–14.6] |
| Zipf, 10%            | 14.3 [14.3–16.5] | 10.5 [10.3–11.9] |    7.4 [7.1–8.7] | 15.5 [14.9–17.5] |    15.2 [14.7–17.3] |    8.3 [7.7–9.7] |    7.6 [7.1–8.7] |
| Twitter 52, 1%       | 27.4 [27.0–28.2] | 26.0 [25.9–28.0] | 19.6 [19.2–20.5] | 27.0 [26.6–28.2] |    28.0 [27.4–29.6] | 20.3 [20.1–21.3] | 18.9 [18.8–19.9] |
| Twitter 52, 10%      | 17.5 [17.0–19.2] | 14.9 [14.8–17.0] | 12.4 [12.1–13.8] | 17.9 [17.9–20.6] |    18.7 [18.6–20.5] | 12.7 [12.3–13.6] | 11.4 [10.9–12.6] |
| Meta KV 1, 1%        | 24.2 [24.1–27.0] | 24.8 [24.7–27.2] | 15.4 [15.2–16.7] | 25.4 [25.3–28.0] |    25.9 [25.7–28.3] | 19.1 [18.8–20.5] | 16.1 [15.6–17.4] |
| Meta KV 1, 10%       | 14.6 [14.2–15.2] | 13.6 [13.4–14.5] |    9.3 [8.7–9.7] | 15.1 [14.8–16.1] |    15.2 [15.0–15.9] | 10.7 [10.7–11.2] |    9.8 [9.2–9.8] |
| Meta CDN 1, 1%       | 19.6 [19.4–20.4] | 19.0 [18.9–19.8] | 13.8 [13.7–14.6] | 19.5 [18.8–20.7] |     20.1 [8.9–21.1] | 14.8 [14.7–15.6] | 14.0 [13.6–14.8] |
| Meta CDN 1, 10%      | 11.6 [10.8–14.4] |  10.0 [9.5–13.4] |    4.9 [4.7–6.5] | 12.0 [11.8–14.8] |     11.8 [6.3–14.9] |   8.2 [7.3–10.1] |    6.3 [6.2–8.1] |
| Wikimedia media, 1%  | 11.9 [11.5–11.9] |  10.4 [9.8–10.4] |    7.5 [7.3–7.7] | 12.4 [11.4–12.5] |     12.3 [5.4–12.4] |    8.3 [8.0–8.4] |    8.4 [8.0–8.5] |
| Wikimedia media, 10% |  10.2 [7.7–10.4] |    7.3 [5.9–7.6] |    3.7 [3.6–4.1] |    9.2 [8.2–9.7] |       8.3 [4.5–9.8] |    5.1 [4.3–5.4] |    5.4 [4.2–5.5] |

**Node.js 26.15.1, size limit**

| Log, cache size      |       SieveCache |         LruCache |       TalonCache |        lru-cache |   caffeine-js |
| -------------------- | ---------------: | ---------------: | ---------------: | ---------------: | ------------: |
| Twitter 52, 10%      | 19.1 [18.4–21.9] | 16.8 [16.2–19.1] | 11.5 [11.5–13.6] | 11.7 [11.4–13.2] | 8.1 [7.6–8.9] |
| Meta KV 1, 10%       | 16.3 [15.0–16.8] | 12.3 [11.9–13.2] |    8.8 [8.7–9.5] |    8.6 [8.5–9.5] | 7.1 [6.9–7.6] |
| Meta CDN 1, 10%      | 14.3 [13.7–14.7] | 11.9 [11.1–12.0] |    8.5 [7.4–9.0] |    8.4 [7.7–8.5] | 5.5 [5.0–6.0] |
| Wikimedia media, 10% |    5.8 [2.6–6.8] |    4.3 [2.1–5.1] |    4.0 [2.3–4.7] |    3.0 [1.6–3.5] | 2.6 [1.4–2.9] |

**Bun 1.5.0, entry limit**

| Log, cache size      |       SieveCache |         LruCache |       TalonCache | @neophi/sieve-cache |     @httpx/sieve |        lru-cache |    s3-fifo-cache |
| -------------------- | ---------------: | ---------------: | ---------------: | ------------------: | ---------------: | ---------------: | ---------------: |
| Zipf, 1%             | 26.8 [25.6–30.8] | 24.6 [22.6–26.3] | 15.7 [14.7–16.9] |    26.9 [25.1–29.0] | 26.5 [24.4–30.0] | 19.3 [17.5–20.9] | 17.5 [15.6–19.5] |
| Zipf, 10%            |  10.0 [7.9–12.4] |   7.2 [6.0–10.2] |    4.5 [4.0–6.0] |      9.8 [8.0–12.5] |   9.0 [7.5–12.5] |    5.6 [4.6–8.2] |    5.4 [4.9–6.9] |
| Twitter 52, 1%       | 34.6 [31.4–35.9] | 32.2 [29.8–34.2] | 21.8 [20.3–22.5] |    32.1 [30.5–33.5] | 29.9 [27.8–33.5] | 24.5 [23.4–28.6] | 26.2 [24.6–26.6] |
| Twitter 52, 10%      | 12.7 [10.0–16.5] |  11.4 [8.5–13.8] |    7.9 [6.3–9.4] |     13.3 [9.8–16.8] |  12.4 [9.2–16.3] |   9.4 [7.3–12.0] |    8.1 [6.6–9.0] |
| Meta KV 1, 1%        | 33.0 [31.3–33.9] | 35.5 [35.2–37.6] | 20.7 [20.1–20.8] |    33.0 [31.2–33.4] | 33.5 [31.5–34.7] | 29.5 [24.9–30.2] | 27.5 [24.4–28.8] |
| Meta KV 1, 10%       |  13.2 [9.9–13.7] |  12.1 [8.8–12.8] |    6.4 [5.1–7.3] |    12.5 [10.0–14.2] |  12.4 [9.3–14.3] |   9.3 [6.4–10.3] |    8.6 [6.4–9.0] |
| Meta CDN 1, 1%       | 24.9 [20.6–27.5] | 25.0 [19.9–27.5] | 13.8 [10.3–15.2] |    23.8 [19.1–27.0] | 23.9 [18.5–27.0] | 20.4 [17.4–22.7] | 16.2 [11.5–21.1] |
| Meta CDN 1, 10%      |    7.3 [5.6–9.4] |    6.2 [4.7–8.2] |    4.0 [3.3–4.7] |       7.3 [5.9–9.4] |    7.2 [5.5–9.4] |    5.1 [4.1–7.2] |    5.3 [4.5–6.3] |
| Wikimedia media, 1%  | 17.9 [12.4–18.7] | 18.4 [14.2–19.5] |    8.1 [6.1–9.0] |    18.1 [13.0–19.6] | 17.1 [13.9–19.8] | 13.7 [10.6–15.6] |   9.3 [6.5–11.5] |
| Wikimedia media, 10% |    5.1 [3.4–5.3] |    3.9 [2.6–4.0] |    2.7 [2.0–2.8] |       5.0 [3.4–5.2] |    5.0 [3.3–5.0] |    2.8 [2.0–3.0] |    3.5 [2.7–3.8] |

**Bun 1.5.0, size limit**

| Log, cache size      |       SieveCache |        LruCache |    TalonCache |       lru-cache |   caffeine-js |
| -------------------- | ---------------: | --------------: | ------------: | --------------: | ------------: |
| Twitter 52, 10%      | 14.1 [10.6–16.1] | 12.7 [8.6–13.8] | 7.4 [5.9–8.5] | 10.9 [8.2–13.0] | 7.0 [5.5–7.7] |
| Meta KV 1, 10%       |   9.0 [7.8–14.3] |  7.7 [7.0–12.5] | 5.5 [5.0–8.0] |  6.8 [6.1–11.5] | 5.4 [4.8–8.6] |
| Meta CDN 1, 10%      |  10.2 [7.3–11.6] |   7.4 [4.8–9.2] | 4.2 [3.2–4.8] |   6.4 [4.3–8.2] | 4.5 [3.4–5.0] |
| Wikimedia media, 10% |    2.9 [2.7–4.3] |   2.4 [2.1–3.7] | 2.2 [2.1–3.0] |   2.0 [1.8–3.0] | 1.8 [1.8–2.5] |

</details>

<!-- end of speed tables -->

- **`SieveCache` is as fast as the other SIEVE packages, not faster.** In none of the 20 cases was there a clear
  difference from `@neophi/sieve-cache` or `@httpx/sieve`. Those two have no size limit.
- **`TalonCache` is the slowest of the three.** With an entry limit it was slower than `lru-cache` in 11 of 20 cases, and
  faster in none. On these logs it had more hits than `lru-cache` and `SieveCache` in every case. Against either one, the
  extra hits make up for the extra time once a miss costs more than 0.02 ms, and in most cases far less.
- **The runs in Bun varied more,** so fewer differences are clear there. Large caches are slower in Bun than in Node.js,
  for every package: [reading a large `Map` with text keys](https://github.com/oven-sh/bun/issues/51220) takes longer.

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
- **Versions:** @httpx/sieve 0.1.3, @neophi/sieve-cache 1.5.0, @skj48817/caffeine-js 1.0.0, lru-cache 11.6.6 and
  s3-fifo-cache 0.1.2, on an Intel Core Ultra 7 270K Plus with Linux, on 2026-12-23.
- **Results:** [`bench/speed.json`](../bench/speed.json) has the time of every case. `bun scripts/make-speed.ts` writes
  the tables and the chart from it.

### The logs

| Name                  | Source                                                                                                                              | License        |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Twitter 26, 52        | [Twitter cache traces](https://github.com/twitter/cache-trace), clusters 26 and 52                                                  | CC BY 4.0      |
| Meta KV 1, 2          | [CacheLib traces](https://cachelib.org/docs/Cache_Library_User_Guides/Cachebench_FB_HW_eval/), key-value cache, 2022-10 and 2024-01 | Apache-2.0     |
| Meta CDN 1, 2         | the same, content delivery network, clusters `reag` and `rnha`                                                                      | Apache-2.0     |
| Wikimedia media, text | [Wikimedia caching dataset](https://wikitech.wikimedia.org/wiki/Data_Platform/Data_Lake/Traffic/Caching), 2019                      | CC0, CC BY 4.0 |

For the hits of Twitter 52, Meta KV 1, Meta CDN 1 and Wikimedia media, the test uses the second million requests, because the first
million was used during development. For the others, it uses the first million. The speed test also has a generated log,
Zipf: a few keys are asked for very often and most of them rarely (exponent 0.99).
