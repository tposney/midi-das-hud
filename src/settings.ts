/**
 * Base settings. The bar's, party's and strip's own settings are registered with them.
 */
import { MODULE_ID, SCALE_KEYS } from "./shared.js";
import { POLICIES } from "./core/health.js";
import { GM_SELECT_MODES } from "./core/select.js";
import { PATH_STYLES } from "./core/path-style.js";
import { Portrait } from "./apps/portrait.js";

const refreshAll = () => Portrait.refreshFor(null, { flash: false });

/**
 * @param {Function} rescale   Recompute the scale (`{ auto }`: the value that just changed).
 * @param {Function} refade    Recompute the not-hovered opacity (%).
 */
export function registerSettings(rescale, refade) {
  game.settings.register(MODULE_ID, "portraitImage", {
    name: "DDU.Settings.PortraitImage.Name",
    hint: "DDU.Settings.PortraitImage.Hint",
    scope: "client",
    config: false,
    type: String,
    choices: {
      actor: "DDU.Settings.PortraitImage.Actor",
      token: "DDU.Settings.PortraitImage.Token"
    },
    default: "actor",
    onChange: refreshAll
  });

  // Former single setting, replaced by one per component; kept hidden so its value can be migrated
  // (runtime/display.mjs, `migrateScale`).
  game.settings.register(MODULE_ID, "scale", {
    scope: "client", config: false, type: Number, default: 100
  });
  for ( const key of SCALE_KEYS ) {
    game.settings.register(MODULE_ID, key, {
      name: `DDU.Settings.${key}.Name`,
      hint: `DDU.Settings.${key}.Hint`,
      scope: "client",
      config: false,
      type: Number,
      range: { min: 50, max: 150, step: 5 },
      default: 100,
      onChange: () => rescale()
    });
  }

  game.settings.register(MODULE_ID, "scaleAuto", {
    name: "DDU.Settings.ScaleAuto.Name",
    hint: "DDU.Settings.ScaleAuto.Hint",
    scope: "client",
    config: false,
    type: Boolean,
    default: true,
    onChange: auto => rescale({ auto })
  });

  game.settings.register(MODULE_ID, "fadeOpacity", {
    name: "DDU.Settings.FadeOpacity.Name",
    hint: "DDU.Settings.FadeOpacity.Hint",
    scope: "client",
    config: false,
    type: Number,
    range: { min: 10, max: 100, step: 5 },
    default: 50,
    onChange: refade
  });

  game.settings.register(MODULE_ID, "enemyHealth", {
    name: "DDU.Settings.EnemyHealth.Name",
    hint: "DDU.Settings.EnemyHealth.Hint",
    scope: "world",
    config: false,
    type: String,
    choices: Object.fromEntries(POLICIES.map(p => [p, `DDU.Settings.EnemyHealth.${p}`])),
    default: "tiers",
    onChange: refreshAll
  });
}

/** Strip settings. `redraw`: redraw the strip. */
export function registerFriezeSettings(redraw) {
  const client = (key, def, extra = {}) => game.settings.register(MODULE_ID, key, {
    name: `DDU.Settings.${key}.Name`, hint: `DDU.Settings.${key}.Hint`,
    scope: "client", config: false, type: Boolean, default: def, onChange: redraw, ...extra
  });
  const world = (key, def, extra = {}) => game.settings.register(MODULE_ID, key, {
    name: `DDU.Settings.${key}.Name`, hint: `DDU.Settings.${key}.Hint`,
    scope: "world", config: false, type: Boolean, default: def, onChange: redraw, ...extra
  });
  client("frieze", true);
  client("friezeRound", true);
  client("friezeInitiativeText", true);
  client("friezeAutoSelect", false, { onChange: undefined });
  // The GM chooses separately: none, NPCs only, all (world setting: the window shows it to the GM only).
  world("friezeAutoSelectGM", "none", { type: String, onChange: undefined,
    choices: Object.fromEntries(GM_SELECT_MODES.map(m => [m, `DDU.Settings.friezeAutoSelectGM.${m}`])) });
  world("friezePrepToPlayers", true);
  world("friezeEnemyInitiative", true);
  world("friezeHideDefeated", false);
}

/**
 * Party settings.
 * @param {Function} redraw     Redraw the party.
 * @param {Function} reattach   Move it (side changed).
 */
export function registerPartySettings(redraw, reattach) {
  const reg = (key, scope, type, def, extra = {}) => game.settings.register(MODULE_ID, key, {
    name: `DDU.Settings.${key}.Name`, hint: `DDU.Settings.${key}.Hint`,
    scope, config: false, type, default: def, onChange: redraw, ...extra
  });
  reg("party", "client", Boolean, true);
  reg("partyPosition", "client", String, "left", {
    choices: {
      left: "DDU.Settings.partyPosition.left",
      right: "DDU.Settings.partyPosition.right",
      hidden: "DDU.Settings.partyPosition.hidden"
    },
    onChange: reattach
  });
  reg("partyPlacement", "client", String, "auto", {
    choices: {
      auto: "DDU.Settings.partyPlacement.auto",
      edge: "DDU.Settings.partyPlacement.edge",
      beside: "DDU.Settings.partyPlacement.beside"
    },
    onChange: reattach
  });
  reg("partyHideInCombat", "client", Boolean, false);
  reg("partyMembers", "world", String, "owned", {
    choices: { owned: "DDU.Settings.partyMembers.owned", assigned: "DDU.Settings.partyMembers.assigned" }
  });
  reg("partyConnectedOnly", "world", Boolean, false);
  reg("partyCompanions", "world", Boolean, true);
  reg("partyHealthExact", "world", Boolean, true);
  // Collapsed by the button at the top of the party.
  game.settings.register(MODULE_ID, "partyCollapsed", {
    scope: "client", config: false, type: Boolean, default: false, onChange: redraw
  });
  game.settings.register(MODULE_ID, "partyOrder", {
    scope: "world", config: false, type: Array, default: [], onChange: redraw
  });
}

/**
 * Canvas settings: path drawing, movement and camera.
 * @param {Function} rulers   Redraw the displayed rulers.
 */
export function registerCanvasSettings(rulers) {
  const reg = (key, scope, def, extra = {}) => game.settings.register(MODULE_ID, key, {
    name: `DDU.Settings.${key}.Name`, hint: `DDU.Settings.${key}.Hint`,
    scope, config: false, type: Boolean, default: def, ...extra
  });
  // Flat fills / soft dots / small circles; formerly a checkbox (old value read by `pathStyleOf`).
  reg("softPath", "client", "soft", { onChange: rulers, type: String,
    choices: Object.fromEntries(PATH_STYLES.map(k => [k, `DDU.Settings.softPath.${k}`])) });
  reg("rulerOutOfCombat", "client", false, { onChange: rulers });
  reg("smoothMovement", "world", true);
  reg("cameraFollow", "client", true);
}

/**
 * Bar settings.
 * @param {Function} redraw   Redraw the bar.
 * @param {Function} hotbar   Apply "collapse the macro hotbar".
 */
export function registerBarSettings(redraw) {
  const reg = (key, scope, def, extra = {}) => game.settings.register(MODULE_ID, key, {
    name: `DDU.Settings.${key}.Name`, hint: `DDU.Settings.${key}.Hint`,
    scope, config: false, type: Boolean, default: def, onChange: redraw, ...extra
  });
  reg("barFullTooltips", "client", false);
  reg("barLockPlayers", "world", false);
  // The chosen tab is remembered per character on this client (stored in the hidden `barTabs`).
  reg("barRememberTab", "client", true);
  game.settings.register(MODULE_ID, "barTabs", { scope: "client", config: false, type: Object, default: {} });
  // Weapon sets cycled on this client (arrows and shortcuts), 2 to 6.
  game.settings.register(MODULE_ID, "weaponSets", {
    name: "DDU.Settings.weaponSets.Name", hint: "DDU.Settings.weaponSets.Hint",
    scope: "client", config: false, type: Number, range: { min: 2, max: 6, step: 1 }, default: 2, onChange: redraw
  });
  // Collapsed by its tab (or the shortcut): only the tab remains. Client setting, like `partyCollapsed`.
  game.settings.register(MODULE_ID, "barCollapsed", {
    scope: "client", config: false, type: Boolean, default: false, onChange: redraw
  });
}
