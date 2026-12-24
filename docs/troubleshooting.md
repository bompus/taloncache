# Troubleshooting

If you have an error message, look in [error messages](guide.md#error-messages). This page is for a cache that runs but
does not do what you expect.

## Nothing is ever found

- **The keys are objects.** Two objects with the same content are two keys. Use text or a number: `` `${user}:${page}` ``.
- **The key has another type.** `1` and `'1'` are two keys. Ids from an address are text, so convert them.
- **The cache is made again for each request.** Create it once, outside the function that uses it.
- **`set` returned `false`.** The value was larger than `maxSize`, so it was not stored.
- **Your program runs in several processes**, or restarts often, as on serverless hosts. Each start begins with an empty
  cache.

## The hit rate is low

1. See if the cache is full. With `maxEntries`, compare it with `cache.size`; with `maxSize`, compare that with
   `cache.totalSize`. If you set both, one of them at its limit is enough. If neither is near its limit, the limit is not
   the problem: the requests don't repeat.
2. If the cache is full, try twice the limit and compare.
3. Then try another cache on the same requests. No cache is best everywhere
   ([hits on eight request logs](benchmarks.md#hits)).

## It returns old data

The cache doesn't know that the original changed. Call `delete(key)` when you change something. Entries don't expire by
themselves.

If you change an object that you got from the cache, you change the stored one too, because it is the same object. Make a
copy first.

## Two requests do the same slow work at the same time

Both looked before the first one had stored its result. Store the promise instead of the value, and take it out again
when it fails:

```js
function getUser(id) {
  let user = users.get(id);
  if (user === undefined) {
    user = loadUser(id);
    users.set(id, user);
    user.catch(() => {
      if (users.peek(id) === user) users.delete(id);
    });
  }
  return user;
}
```

## The program uses more memory than `maxSize`

`maxSize` is the sum of the sizes you gave to `set`, not the memory of the process. The entries themselves cost extra, and
so do the removed keys that `TalonCache` remembers ([memory](benchmarks.md#memory)). A size in characters can also be
smaller than the size in bytes. Choose a lower limit, or `SieveCache`.

## `get` returns `undefined` for a key I stored

Either the entry was removed to make room, or you stored `undefined` itself. `has(key)` tells you which.

## Still stuck?

[Open an issue](https://github.com/bompus/taloncache/issues) with the smallest program that shows it, the runtime and its
version.
