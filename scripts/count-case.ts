// Repeats one case many times, for scripts/count.ts, which counts the instructions of this process. Runs in Bun and in
// Node, with the dist/ of any version: `<dist> <cache> <case> <turns>`. With 0 turns, it only prepares the case.
import path from "node:path";
import { CASES, type Cache, type Make } from "./count-cases.ts";

const [dist = "", cacheName = "", name = "", turns = "0"] = process.argv.slice(2);
const Chosen: (new (limits: Parameters<Make>[0]) => Cache) | undefined = (
  await import(path.join(dist, "index.js"))
)[cacheName];
const turn = Chosen && CASES[name]?.((limits) => new Chosen(limits));
if (turn === undefined) {
  throw new Error(`There is no case "${cacheName}, ${name}".`);
}
let used = 0;
for (let count = 0; count < Number(turns); count++) {
  used += turn();
  // Now and then, so that the runtime can compile the code in between.
  if (count % Math.ceil(Number(turns) / 100) === 0) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
}
if (used === 0 && Number(turns) > 0) {
  throw new Error("The case did nothing.");
}
