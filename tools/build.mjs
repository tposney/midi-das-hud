// Bundles src/ into dist/midi-das-hud.js and copies the module's static files (module.json, styles, lang, assets)
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });
const entry = existsSync("src/midi-das-hud.ts") ? "src/midi-das-hud.ts" : "src/darsh-dnd-ui.ts";
await build({ entryPoints: [entry], bundle: true, format: "esm", target: "es2022", sourcemap: true, outfile: "dist/midi-das-hud.js", logLevel: "warning" });
for (const dir of ["styles", "lang", "assets"]) if (existsSync(`module/${dir}`)) cpSync(`module/${dir}`, `dist/${dir}`, { recursive: true });
cpSync("module/module.json", "dist/module.json");
// DAS's MIT licence and the attribution go in every copy
for (const file of ["LICENSE", "NOTICE.md", "README.md"]) cpSync(file, `dist/${file}`);
console.log("dist/ built");
