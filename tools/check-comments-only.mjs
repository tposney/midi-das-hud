// node tools/check-comments-only.mjs <file.ts>...: each file differs from git HEAD only in comments (TypeScript transpiles
// both versions with removeComments; the code must be identical). Exit 1 and the files that changed code otherwise.
import ts from "typescript";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const strip = code => ts.transpileModule(code, { compilerOptions: { removeComments: true, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } }).outputText;
let bad = 0;
for ( const file of process.argv.slice(2) ) {
  const before = execFileSync("git", ["show", `HEAD:${file}`], { encoding: "utf8" });
  const after = readFileSync(file, "utf8");
  if ( strip(before) !== strip(after) ) { console.log(`CODE CHANGED: ${file}`); bad++; }
  else console.log(`ok: ${file}`);
}
process.exit(bad ? 1 : 0);
