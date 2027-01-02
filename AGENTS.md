# Agent guidance

Run `bun run check` before committing: it checks formatting, lint, types and tests.

## Landing

The maintainer lands pull requests; contributors' commits keep their author (see CONTRIBUTING.md).

When you land for the maintainer, open a pull request for the record. Once its checks pass and the review of its exact
head is clean, fast-forward `main` to that head and delete the branch, with the maintainer's landing script where there
is one. When that script refuses, fix the cause; do not push around it.

GitHub's merge buttons and any command that merges through GitHub (`gh pr merge`, the merge API) are off limits, because
they write the account's profile name into the public history.

Commits you write on the maintainer's behalf, on any branch, carry `bompus <bompus@users.noreply.github.com>` as author
and committer, because the push keeps them as they are. Set it per commit with
`git -c user.name=bompus -c user.email=bompus@users.noreply.github.com commit`. To land an outside contributor's pull
request, rebase it onto `main` with that committer identity and push the result to its branch. If you cannot push there,
close the pull request with a comment naming the landing commit.

## Releases

`CHANGELOG.md` says what is different for users since the last release. A change they will notice gets an entry under
`Unreleased` in the same commit, or changes the entry it belongs to. Before the first release, the changelog only lists
what the project does, under `### Added`, and a fix or a speed-up gets no entry.

Publishing, tagging and announcing wait for the maintainer's go.

`bench/metrics.json` lists what a release is compared on with the one before it: time, memory, sizes and the build, for
each cache. Its commands run `bench/metric.ts`. A new cache or a new thing to measure gets its rows there.

A release is one commit: the version in `package.json`, a dated `## <version> - <YYYY-MM-DD>` section in `CHANGELOG.md`
in place of `Unreleased`, and a README whose figures and addresses are right. `bun scripts/check-release.ts v<version>`
checks the version, the date, the addresses, and that `bench/speed.json` was measured with the code that ships: a release
whose `src/` differs only in comments or formatting needs no new run, and neither does a change between releases. When the
commit is on `main`, the tag `v<version>` starts the publish workflow.

## Public repository

Write nothing that names a private project, private repository, local path, home directory, customer data or credential.
