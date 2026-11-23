/**
 * Keybindings, editable in Foundry's "Configure Controls".
 * Each binding only takes the key (returns true) if it has something to do; otherwise the key
 * keeps its core role (client/helpers/interaction/client-keybindings.mjs):
 * - 1 – 0: Custom tab slots, before core macros (`executeMacro`, DEFERRED, :654);
 *   an empty slot lets the macro through;
 * - T: pins the hovered slot's tooltip; otherwise core targeting (`target`, :411);
 * - F: next weapon set (Shift+F: previous), except during a ruler or token drag (`rulerWaypoint`, :647).
 * Never Escape or Enter (the combat engine listens to them for its targeting). No key for End Turn.
 */
import { CUSTOM_KEYS } from "../apps/bar.js";
import { MODULE_ID } from "../shared.js";

/** The engine's basic actions that can be bound to a key (none by default: Foundry already takes many letters). */
const BASIC_ACTIONS = ["dash", "disengage", "dodge", "hide", "search", "help", "ready", "escape"];

const KEY_CODES = {
  "1": "Digit1", "2": "Digit2", "3": "Digit3", "4": "Digit4", "5": "Digit5", "6": "Digit6",
  "7": "Digit7", "8": "Digit8", "9": "Digit9", "0": "Digit0", "-": "Minus", "=": "Equal"
};

/** @param {() => import("../apps/bar.js").Bar|null} getBar */
export function registerKeys(getBar) {
  const PRIORITY = CONST.KEYBINDING_PRECEDENCE.PRIORITY;

  CUSTOM_KEYS.forEach((key, i) => {
    game.keybindings.register(MODULE_ID, `customSlot${i + 1}`, {
      name: game.i18n.format("DDU.Keys.CustomSlot", { n: i + 1 }),
      hint: "DDU.Keys.CustomSlotHint",
      editable: [{ key: KEY_CODES[key] }],
      precedence: PRIORITY,
      onDown: context => !!getBar()?.useCustomSlot(i, context.event)
    });
  });

  game.keybindings.register(MODULE_ID, "pinTooltip", {
    name: "DDU.Keys.PinTooltip",
    hint: "DDU.Keys.PinTooltipHint",
    editable: [{ key: "KeyT" }],
    precedence: PRIORITY,
    onDown: () => !!getBar()?.pinHovered()
  });

  game.keybindings.register(MODULE_ID, "swapWeapons", {
    name: "DDU.Keys.SwapWeapons",
    hint: "DDU.Keys.SwapWeaponsHint",
    editable: [{ key: "KeyF" }],
    precedence: PRIORITY,
    onDown: () => {
      // During a measurement or token drag, F places a waypoint (core): let it.
      if ( canvas.ready && (canvas.controls?.ruler?.active || canvas.tokens?._draggedToken) ) return false;
      return !!getBar()?.swapWeapons();
    }
  });

  // The previous weapon set (F: the next), Shift+F by default.
  game.keybindings.register(MODULE_ID, "prevWeapons", {
    name: "DDU.Keys.PrevWeapons",
    hint: "DDU.Keys.PrevWeaponsHint",
    editable: [{ key: "KeyF", modifiers: [foundry.helpers.interaction.KeyboardManager.MODIFIER_KEYS.SHIFT] }],
    precedence: PRIORITY,
    onDown: () => {
      if ( canvas.ready && (canvas.controls?.ruler?.active || canvas.tokens?._draggedToken) ) return false;
      return !!getBar()?.cycleWeapons(-1);
    }
  });

  // Collapse / expand the bar. No key by default, like the basic actions.
  game.keybindings.register(MODULE_ID, "toggleBar", {
    name: "DDU.Keys.ToggleBar",
    hint: "DDU.Keys.ToggleBarHint",
    editable: [],
    onDown: () => !!getBar()?.toggleCollapsed()
  });

  for ( const action of BASIC_ACTIONS ) {
    game.keybindings.register(MODULE_ID, `basic.${action}`, {
      name: `DDU.Keys.Basic.${action}`,
      hint: "DDU.Keys.BasicHint",
      editable: [],
      onDown: context => !!getBar()?.useBasicAction(action, context.event)
    });
  }
}
