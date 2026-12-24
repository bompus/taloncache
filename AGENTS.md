# Agent guidance

Run `bun run check` before committing: it checks formatting, lint, types and tests.

## Releases

Publishing, tagging and announcing wait for the maintainer's go.

A release is one commit: the version in `package.json`, a dated `## <version> - <YYYY-MM-DD>` section in `CHANGELOG.md`
in place of `Unreleased`, and a README whose figures and addresses are right. `bun scripts/check-release.ts v<version>`
checks the version, the date, the addresses, and that `bench/speed.json` was measured with the `src/` that ships. When the
commit is on `main`, the tag `v<version>` starts the publish workflow.
