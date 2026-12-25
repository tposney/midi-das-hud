import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * midi-das-hud's contract with midi-qol: every MidiQOL member src/adapter/midi-api.ts declares, and every midi hook the bar
 * listens to, is in midi-next's published surface (docs/surface.json, generated from its code). Skipped without a
 * midi-next checkout beside this one.
 */
const ROOT = join(import.meta.dirname, "..");
const SURFACE = join(ROOT, "../midi-qol-next/docs/surface.json");
const run = existsSync(SURFACE) ? describe : describe.skip;

run("midi-qol contract (docs/surface.json)", () => {
  const surface = existsSync(SURFACE) ? JSON.parse(readFileSync(SURFACE, "utf8")) : { api: [], hooks: [] };
  const api = new Set(surface.api);
  const hooks = new Set((surface.hooks ?? []).map(h => (typeof h === "string" ? h : h.name)));

  it("every MidiQOL member midi-api.ts uses is published", () => {
    const code = readFileSync(join(ROOT, "src/adapter/midi-api.ts"), "utf8");
    const body = code.slice(code.indexOf("export interface MidiApi"));
    const members = [...body.matchAll(/^  (\w+)[:(]/gm)].map(m => m[1]);
    expect(members.length).toBeGreaterThan(3);
    expect(members.filter(m => !api.has(m))).toEqual([]);
  });

  it("every midi hook the bar listens to is published", () => {
    const files = ["src/adapter/engine.ts", "src/runtime/bar.ts"];
    // Hooks: the AWAITING_HOOK(S) constants and route(...) calls (not generic action ids such as "midi-qol.hide")
    const hookLines = f => readFileSync(join(ROOT, f), "utf8").split("\n").filter(l => /AWAITING_HOOKS?\s*=|route\(/.test(l));
    const used = files.flatMap(f => hookLines(f).flatMap(l => [...l.matchAll(/"(midi-qol\.[\w.]+)"/g)].map(m => m[1])));
    expect(used.length).toBeGreaterThan(0);
    expect([...new Set(used)].filter(h => !hooks.has(h))).toEqual([]);
  });
});
