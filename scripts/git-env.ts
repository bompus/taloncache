// The git variables a `check` script clears before it runs its steps. A git hook, `git rebase --exec` or
// `git --literal-pathspecs` exports them, and every step that runs git would then work on the caller's
// repository (or list other files) instead of the checkout being checked.
//
// Run mode, which is how `check` uses it (no Unix tool needed, so it runs on Windows too):
//   bun scripts/git-env.ts <command> [args...]
// runs the command with those variables removed from its environment and exits with its exit code
// (`bun` means the Bun that runs this script). It has no import beyond Node's, so it works as a copy in a
// project of its own.
import { spawnSync } from "node:child_process";
import { constants } from "node:os";

/**
 * Variables git does not list as repository-local but exports to the commands it runs: the hook's work-tree
 * prefix, the pre-receive quarantine folder, the ref namespace, and the pathspec switches (which change what
 * `git ls-files` returns for a pathspec such as ':!research/**').
 */
const EXTRA_GIT_VARIABLES = [
  "GIT_PREFIX",
  "GIT_QUARANTINE_PATH",
  "GIT_NAMESPACE",
  "GIT_LITERAL_PATHSPECS",
  "GIT_NOGLOB_PATHSPECS",
  "GIT_ICASE_PATHSPECS",
  "GIT_GLOB_PATHSPECS",
];

/** `git rev-parse --local-env-vars` of git 2.x, always included (git older than 2.31 lacks GIT_CONFIG_COUNT). */
const KNOWN_LOCAL = [
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_CONFIG",
  "GIT_CONFIG_COUNT",
  "GIT_CONFIG_PARAMETERS",
  "GIT_DIR",
  "GIT_GRAFT_FILE",
  "GIT_IMPLICIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_NO_REPLACE_OBJECTS",
  "GIT_OBJECT_DIRECTORY",
  "GIT_PREFIX",
  "GIT_REPLACE_REF_BASE",
  "GIT_SHALLOW_FILE",
  "GIT_WORK_TREE",
];

/** What this git lists as local to a repository (empty when git is missing or fails). */
export function gitLocalVariables(): string[] {
  const run = spawnSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" });
  return run.status === 0 ? run.stdout.split("\n").filter(Boolean) : [];
}

/**
 * The sorted variables to clear: git's own list, the known list (so the result does not shrink on an older git
 * or when git cannot answer) and the extras.
 */
export function gitEnvVariables(listed: string[] = gitLocalVariables()): string[] {
  return [...new Set([...listed, ...KNOWN_LOCAL, ...EXTRA_GIT_VARIABLES])].sort();
}

/** The `check` script of this repository and of a generated project: the steps, run through this script. */
export const CHECK_THROUGH_GIT_ENV = "bun scripts/git-env.ts bun run check:steps";

/** The environment without those variables (names compare case-insensitively, as on Windows). */
export function withoutGitVariables(
  env: NodeJS.ProcessEnv,
  variables: string[] = gitEnvVariables(),
): NodeJS.ProcessEnv {
  const cleared = new Set(variables.map((name) => name.toUpperCase()));
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => !cleared.has(name.toUpperCase())),
  );
}

if (import.meta.main) {
  const [program, ...args] = process.argv.slice(2);
  if (program === undefined) {
    console.error("usage: bun git-env.ts <command> [args...]");
    process.exit(2);
  }
  const run = spawnSync(program === "bun" ? process.execPath : program, args, {
    env: withoutGitVariables(process.env),
    stdio: "inherit",
  });
  if (run.error) {
    console.error(`git-env: cannot run ${program}: ${run.error.message}`);
    process.exit(127);
  }
  process.exit(run.status ?? (run.signal ? 128 + constants.signals[run.signal] : 1));
}
