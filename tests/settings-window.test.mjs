import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { TABS } from "../src/core/settings-tabs.ts";

/** The settings shown in midi's Turn HUD window: those registered with a name (`DDU.Settings.<key>.Name` or `DDU.Settings.${key}`); all are config: false. */
function visibleKeys() {
  const src = readFileSync(new URL("../src/settings.ts", import.meta.url), "utf8");
  const shared = readFileSync(new URL("../src/shared.ts", import.meta.url), "utf8");
  const scale = JSON.parse(shared.match(/SCALE_KEYS = Object\.freeze\((\[[^\]]*\])(?: as const)?\)/)[1]);
  const direct = [...src.matchAll(/register\(MODULE_ID, "(\w+)", \{[^}]*?name: "DDU\.Settings\./gs)].map(m => m[1]);
  const helpers = [...src.matchAll(/^\s*(?:client|world|reg)\("(\w+)"/gm)].map(m => m[1]);
  return [...new Set([...direct, ...scale, ...helpers])];
}

describe("fenêtre de réglages", () => {
  it("chaque réglage visible est rangé une fois, et rien d'autre", () => {
    const placed = TABS.flatMap(t => t.keys);
    expect(new Set(placed).size).toBe(placed.length);
    expect([...placed].sort()).toEqual(visibleKeys().sort());
  });
  it("chaque outil a un id ; l'éditeur de couleurs est ouvert à tous", () => {
    const tools = TABS.flatMap(t => t.tools ?? []);
    expect(tools.map(t => t.id)).toEqual(["theme"]);
    expect(tools[0].everyone).toBe(true);
  });
});
