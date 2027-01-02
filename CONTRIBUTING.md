# Contributing to TalonCache

Bug reports and pull requests are welcome. For a larger change, such as a new algorithm, open an issue first so
that we can agree on the scope.

## Setup

You need [Bun](https://bun.sh) 1.4.4 or later, and [Node.js](https://nodejs.org) for the test of the built package.

```sh
bun install --frozen-lockfile
bun run check
```

`bun run check` runs, in this order:

1. `bun fmt --no-script --check`: the format. `bun fmt --no-script` fixes it.
2. `oxlint --deny-warnings .`: lint rules that know the types.
3. `bun --check --tsconfig-override tsconfig.json`: the types.
4. `bun test`: the tests. `bun test test/<name>.test.ts` runs one file.

## Speed

A pull request that changes `src/` or how it is built also runs `bun run count` on GitHub. It counts the processor
instructions of ten cases for each cache in Bun and Node.js, and fails when one needs over 3% more than in the last
release. On Linux with `perf`, you can run it yourself in less than a minute.

It sees only its own cases. When you make something else faster, add a case to `scripts/count-cases.ts` and its number of
turns to `scripts/count.ts`. Fewer instructions are mostly, but not always, less time, and the count says nothing about
waiting for memory: a claim about speed still needs a [measured time](docs/benchmarks.md#how-speed-was-measured).

## Pull requests

- Keep a change to one topic. A bug fix has a test that fails before the fix.
- TalonCache has no dependencies, and that stays so.
- Each cache is a class in a file of its own, so an application ships only the one it imports.
- Write an algorithm from its paper or description. Do not copy or adapt another package's code, whatever its
  license, and name your sources in the pull request.
- A claim about hits, speed or memory comes with the measurement and how to repeat it.
- A change that users will notice since the last release gets a line under `Unreleased` in [CHANGELOG.md](CHANGELOG.md),
  or changes the line it belongs to. Before the first release, only a new feature does.
- Never commit credentials, customer data, or the names or paths of private projects.

## How changes land

The maintainer lands pull requests, and your commits keep you as their author.

## Conduct

Participation is covered by the [Code of Conduct](CODE_OF_CONDUCT.md).
