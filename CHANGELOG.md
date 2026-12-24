# Changelog

## Unreleased

### Added

- The documentation has an overview, a first-cache page and a troubleshooting page.

## 0.1.0 - 2026-12-24

The first release.

### Added

- `TalonCache`, `SieveCache` and `LruCache`: three in-memory caches with the same methods and an entry limit, a size
  limit or both.
- An import for each cache, so that a bundle contains only the one you use.
- `favor: "bytes"` for `TalonCache`, to get more bytes from the cache instead of more hits.
- Types for keys and values. No dependencies.
