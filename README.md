<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/bompus/taloncache/HEAD/docs/assets/banner-dark.svg?v=1">
    <img src="docs/assets/banner-light.svg?v=1" alt="TalonCache: Fast in-memory caches for JavaScript" width="100%">
  </picture>
</h1>

<p align="center">
  <a href="https://github.com/bompus/taloncache/actions/workflows/ci.yml"><img src="https://github.com/bompus/taloncache/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="https://github.com/bompus/taloncache/releases/latest"><img src="https://badgen.net/github/release/bompus/taloncache" alt="Latest GitHub release"></a>
  <a href="https://www.npmjs.com/package/taloncache"><img src="https://badgen.net/npm/v/taloncache" alt="Latest TalonCache version on npm"></a>
  <a href="LICENSE"><img src="https://badgen.net/badge/license/MIT/blue" alt="MIT license"></a>
</p>

<p align="center">
  <a href="https://docs.bompus.com/taloncache/">Documentation</a>&nbsp;·
  <a href="#install">Install</a>&nbsp;·
  <a href="docs/benchmarks.md">Benchmarks</a>&nbsp;·
  <a href="docs/comparison.md">Feature comparison</a>&nbsp;·
  <a href="#which-cache-to-use">Choose a cache</a>&nbsp;·
  <a href="docs/guide.md">Learn how to use it</a>
</p>

TalonCache keeps values in memory and removes some of them when a limit is reached: a number of entries, a total size, or
both. It has three caches with the same methods, and your bundle contains only the one you import.

```ts
import { TalonCache } from "taloncache";

const pages = new TalonCache<string, string>({ maxSize: 50_000_000 }); // about 50 MB of text

function page(path: string): string {
  let html = pages.get(path);
  if (html === undefined) {
    html = `<h1>${path}</h1>`; // the slow work you want to do less often
    pages.set(path, html, html.length);
  }
  return html;
}

page("/about");
console.log(pages.has("/about"), pages.size, pages.totalSize); // true 1 15
```

**Good fit**

- Results that take time to get again: rendered pages, database rows, API responses, compiled templates.
- Values of very different sizes, where a limit on the number of entries says little about memory.
- Code that runs in several places. It works in Bun, Node.js, Deno, Cloudflare Workers and browsers.

**Not a fit**

- Entries that expire after some time, or a cache that loads missing values itself. Use
  [lru-cache](https://github.com/isaacs/node-lru-cache).
- A cache that several processes share, or that must survive a restart. Use [Valkey](https://valkey.io) or Redis.
- A few hundred values that always fit. A `Map` is enough.

## Install

```sh
bun add taloncache # or: npm install taloncache
```

It is an ES module with its own types, and has no dependencies. It needs Bun 1.4.4 or Node.js 22, or a later version.

Then [make a first cache](docs/first-cache.md). If it does not do what you expect, see
[Troubleshooting](docs/troubleshooting.md).

If TalonCache is useful to you, please [star it on GitHub](https://github.com/bompus/taloncache). It helps other
people find it.

## Which cache to use

The table goes from most to fewest hits. A hit is a request that finds its value in the cache.

| Cache            | Use it when                                                                     | Hits, entry limit ↑ | Hits, size limit ↑ | Minified, gzip |
| ---------------- | ------------------------------------------------------------------------------- | ------------------- | ------------------ | -------------- |
| **`TalonCache`** | getting a value again is slow, so each extra hit counts                         | 47.7%               | 47.9%              | 1.7 kB         |
| **`SieveCache`** | values are quick to get again, so the cache itself should take little time      | 47.2%               | 45.8%              | 1.0 kB         |
| **`LruCache`**   | the least recently used entry must go first, for example to replace another LRU | 45.8%               | 44.1%              | 1.0 kB         |

The hits are means over eight recorded request logs from Twitter, Meta and Wikimedia, each with three cache sizes. The
best cache differs from log to log: `LruCache` had the most hits on one of the eight with an entry limit.
[The benchmarks](docs/benchmarks.md) show each log.

## Hits, speed and memory

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/bompus/taloncache/HEAD/docs/assets/overview-dark.svg?v=3">
  <img src="docs/assets/overview-light.svg?v=3" alt="Bar charts of hits and speed with an entry limit, hits and speed with a size limit, and memory, for seven caches. TalonCache has the most extra hits against an LRU cache, 19 in 1,000 requests with an entry limit and 38 with a size limit. SieveCache and the two other SIEVE packages are the fastest with an entry limit, and SieveCache is the fastest with a size limit. TalonCache and s3-fifo-cache need the most memory for each entry." width="100%">
</picture>

An extra hit is a miss less. If getting a missing value takes 10 ms, 38 extra hits in 1,000 requests save 380 ms.

In Node.js 26.15.1, `SieveCache` handles 1.5 times as many requests per second as `lru-cache` 11.6.6, and `LruCache` 1.3
times as many with the same hits. `SieveCache` is level with the two other SIEVE packages, which have no size limit.

`TalonCache` was slower than `lru-cache` in 2 of 14 cases in Node.js and faster in 6. In Bun it was slower in 11 of 14.
It had more hits in all of them, which makes up for the time once getting a missing value takes more than 0.01 ms, as a
database or network request does.
Measured on 2026-12-24. [The benchmarks](docs/benchmarks.md) have every case, and how it was measured.

## Changing the cache

To change to another cache, change the import. The methods and the limits stay the same:

```ts
import { SieveCache } from "taloncache/sieve";

const users = new SieveCache<number, { name: string }>({ maxEntries: 10_000 });
users.set(7, { name: "Ann" });
console.log(users.get(7)?.name, users.get(8)); // Ann undefined
```

[The guide](docs/guide.md) has every method and option, and how each cache chooses what to remove.

## Documentation

Read it on [docs.bompus.com](https://docs.bompus.com/taloncache/), with search, or here: the [overview](docs/README.md) lists every page: a first cache, the guide, troubleshooting, the benchmarks,
the feature comparison and the design notes.

## Development

To set up, test and send a change, see [CONTRIBUTING.md](CONTRIBUTING.md). The [design notes](docs/design.md) say why
the caches are built the way they are.

## Sponsoring

TalonCache is built and maintained by one person. If it saves you time, you can
sponsor it monthly or once through
[GitHub Sponsors](https://github.com/sponsors/bompus), or leave a tip on
[Ko-fi](https://ko-fi.com/bompus).

## Security

See [SECURITY.md](SECURITY.md).

## Code of Conduct

Participation is covered by the [Code of Conduct](CODE_OF_CONDUCT.md), which is the
Contributor Covenant under CC BY 4.0.

## License

[MIT](LICENSE)
