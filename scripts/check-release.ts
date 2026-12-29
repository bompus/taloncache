// Whether this commit can be released as the version in a tag: `bun scripts/check-release.ts v0.1.0`. It needs no
// dependencies.
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const [tag = ""] = process.argv.slice(2);
const read = (file: string): Promise<string> => Bun.file(join(root, file)).text();
const { version, private: isPrivate } = JSON.parse(await read("package.json")) as {
  readonly version: string;
  readonly private?: boolean;
};
const { source } = JSON.parse(await read("bench/speed.json")) as { readonly source: string };
/** The code of a git tree without comments and spaces, which change no speed or size. */
const codeOf = (tree: string): string => {
  const git = (...args: string[]): string => {
    const child = Bun.spawnSync(["git", ...args], { cwd: root });
    if (!child.success) {
      throw new Error(`git ${args.join(" ")}: ${child.stderr.toString()}`);
    }
    return child.stdout.toString();
  };
  const transpiler = new Bun.Transpiler({ loader: "ts", minifyWhitespace: true });
  return git("ls-tree", "-r", "--format=%(objectname) %(path)", tree)
    .trim()
    .split("\n")
    .map((line) => {
      const [blob = "", file = ""] = line.split(" ");
      return `${file}\n${transpiler.transformSync(git("cat-file", "blob", blob))}`;
    })
    .join("\n");
};
const newest = /^## .*$/m.exec(await read("CHANGELOG.md"))?.[0] ?? "";
const readme = await read("README.md");

const problems = [
  tag !== `v${version}` && `The tag is "${tag}", and package.json has ${version}.`,
  isPrivate === true && 'package.json has "private": true.',
  !new RegExp(`^## ${RegExp.escape(version)} - \\d{4}-\\d{2}-\\d{2}$`).test(newest) &&
    `The newest entry of CHANGELOG.md is "${newest}", and not "## ${version} - <date>".`,
  codeOf(source) !== codeOf("HEAD:src") &&
    "bench/speed.json was not measured with the code of this src/: measure again.",
  // npm shows the README too, and does not know where a relative address in `srcset` leads.
  /srcset="(?!https:)/.test(readme) && "README.md has a relative address in srcset.",
  readme.includes("not on npm yet") && "README.md says that the package is not on npm yet.",
].filter((problem) => problem !== false);
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`This commit can be released as ${version}.`);
