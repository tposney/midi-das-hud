import { describe, it, expect, vi } from "vitest";
import { useFromBar } from "../src/adapter/engine.ts";

/**
 * midi-das-hud: a use from the bar is dnd5e's use (activity.use / item.use), which midi-qol runs as a workflow, with the same
 * arguments. (DAS's engine routed spells in an antimagic field through api.antimagic.use; dnd5e 6.1 itself and midi now
 * handle antimagic.)
 */
describe("using from the bar", () => {
  const subject = () => ({ use: vi.fn(async () => "dnd5e") });

  it("passes the usage, dialog and message to dnd5e's use", async () => {
    const activity = subject();
    const usage = { event: null, spell: { slot: "spell3" } };
    expect(await useFromBar(activity, usage, { configure: false })).toBe("dnd5e");
    expect(activity.use).toHaveBeenCalledWith(usage, { configure: false }, {});
  });

  it("an item's use with no usage given", async () => {
    const item = subject();
    await useFromBar(item);
    expect(item.use).toHaveBeenCalledWith({}, {}, {});
  });

  describe("midi's click to attack", () => {
    const withMidi = ({ enabled = true, targets = 0 } = {}) => {
      const prime = vi.fn(() => true);
      globalThis.game = { modules: { get: () => ({ active: true }) }, user: { targets: { size: targets } } };
      globalThis.MidiQOL = { attack: { enabled: () => enabled, prime } };
      return prime;
    };
    const cleanup = () => { delete globalThis.game; delete globalThis.MidiQOL; };

    it("an attack with no target is primed, not used", () => {
      const prime = withMidi();
      const attack = { type: "attack", use: vi.fn() };
      useFromBar(attack, {}, {}, {}, { attackMode: "offhand" });
      expect(prime).toHaveBeenCalledWith(attack, { attackMode: "offhand" });
      expect(attack.use).not.toHaveBeenCalled();
      cleanup();
    });

    it("with a target, or the setting off, the attack is used (the off hand's mode passed to midi)", () => {
      withMidi({ targets: 1 });
      const attack = { type: "attack", use: vi.fn() };
      useFromBar(attack, {}, {}, {}, { attackMode: "offhand" });
      expect(attack.use).toHaveBeenCalledWith({ midiOptions: { workflowOptions: { attackMode: "offhand" } } }, {}, {});
      withMidi({ enabled: false });
      const other = { type: "attack", use: vi.fn() };
      useFromBar(other);
      expect(other.use).toHaveBeenCalled();
      cleanup();
    });
  });
});
