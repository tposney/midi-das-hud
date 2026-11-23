// Bundles src/ into dist/midi-hud.js and copies the module's static files (module.json, styles, lang, assets)
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });
const entry = existsSync("src/midi-hud.ts") ? "src/midi-hud.ts" : "src/darsh-dnd-ui.mjs";
await build({ entryPoints: [entry], bundle: true, format: "esm", target: "es2022", sourcemap: true, outfile: "dist/midi-hud.js", logLevel: "warning" });
for (const dir of ["styles", "lang", "assets"]) if (existsSync(`module/${dir}`)) cpSync(`module/${dir}`, `dist/${dir}`, { recursive: true });
cpSync("module/module.json", "dist/module.json");
console.log("dist/ built");
