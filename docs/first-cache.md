# Make a first cache

You keep the results of slow work in memory, set a limit, and count how often the cache helps.

## 1. Find slow work that repeats

A cache helps when the same thing is asked for again and is slow to get: a database row, a rendered page, an answer from
an API. This page uses a function that waits 50 ms, in place of your own:

```js
async function loadUser(id) {
  await new Promise((resolve) => setTimeout(resolve, 50)); // your query goes here
  return { id, name: `User ${id}` };
}
```

## 2. Put a cache in front of it

Save this as `cache.mjs` in a folder where you [installed TalonCache](../README.md#install), with `loadUser` at the top:

```js
import { TalonCache } from "taloncache";

const users = new TalonCache({ maxEntries: 1000 });
let hits = 0;
let misses = 0;

async function getUser(id) {
  const stored = users.get(id);
  if (stored !== undefined) {
    hits++;
    return stored;
  }
  misses++;
  const user = await loadUser(id);
  users.set(id, user);
  return user;
}

for (const id of [1, 2, 1, 3, 1, 2]) {
  await getUser(id);
}
console.log(`hits ${hits}, misses ${misses}, stored ${users.size}`);
```

Run it with `bun cache.mjs` or `node cache.mjs`:

```text
hits 3, misses 3, stored 3
```

Three of the six requests did not wait. The hit rate is `hits / (hits + misses)`, here 50%.

## 3. Choose a limit

Without a limit, a cache grows until the memory is full, so TalonCache always asks for one.

- **Values of about the same size:** use `maxEntries`. Take the memory you can spare and divide it by the size of one
  value. With 100 MB and values of about 10 kB, that is 10,000.
- **Values of very different sizes**, such as pages or files: use `maxSize`, and tell `set` how large each value is:

  ```js
  const pages = new TalonCache({ maxSize: 100_000_000 });
  pages.set(path, html, html.length);
  ```

  The unit is yours. `html.length` counts characters, not bytes, which is close enough for most limits.

The cache needs some memory for itself on top of that ([how much](benchmarks.md#memory)).

## 4. Keep it correct

A cache returns what you stored, also when the original has changed. When you change something, delete it from the cache:

```js
await saveUser(user);
users.delete(user.id);
```

Entries don't expire after a time. If you need that, use [lru-cache](https://github.com/isaacs/node-lru-cache).

Each process has its own cache. A change in one does not reach the others.

## 5. See if it was worth it

Count hits and misses in your real program for a day. If the hit rate is low, try a higher limit first, then another
cache: change the import and the class name, and the rest stays the same. If it is still low, the requests may just not
repeat, and the cache is not worth its memory.

## Next

- [Every method and option](guide.md)
- [Troubleshooting](troubleshooting.md)
