/**
 * Hooks the strip up to core hooks.
 */
import { Frieze, TOP_DISPLAYS } from "../apps/frieze.js";
import { route } from "./router.js";
import { AWAITING_HOOKS } from "../adapter/engine.js";
import { setting } from "../shared.js";
import { autoSelectsTurn } from "../core/select.js";

let frieze: Frieze | null = null;

export function getFrieze() {
  return frieze;
}

/** On ready: creates the strip. */
export function startFrieze() {
  frieze = new Frieze();
  void frieze.render({ force: true });
}

/**
 * "Select the active combatant": at each turn change (`combatTurnChange`, fired on all clients at combat start
 * and every turn, client/documents/combat.mjs:888), the token whose turn it is is controlled and the view centred on
 * it (`Canvas#animatePan`, like clicking its portrait). A player: their `friezeAutoSelect` checkbox, their own only. The GM:
 * world setting `friezeAutoSelectGM` — none, NPCs only (core's `Combatant#isNPC`: no player owner,
 * client/documents/combatant.mjs:64), all. Nothing if the token isn't on the viewed scene.
 * @param {Combat} combat
 */
function selectCurrent(combat) {
  if ( combat !== game.combat ) return;
  const combatant = combat.combatant;
  const token = combatant?.token?.object;
  if ( !token || (token.document.parent !== canvas.scene) ) return;
  if ( !autoSelectsTurn({ isGM: game.user.isGM, gmMode: setting("friezeAutoSelectGM"), playerOn: setting("friezeAutoSelect"),
    isOwner: combatant.isOwner, isNPC: combatant.isNPC }) ) return;
  if ( !token.controlled || (canvas.tokens.controlled.length > 1) ) token.control({ releaseOthers: true });
  canvas.animatePan({ x: token.center.x, y: token.center.y });
}

export function registerFrieze() {
  const redraw = () => frieze?.scheduleRender();
  for ( const hook of [
    "createCombat", "updateCombat", "deleteCombat", "combatStart", "combatTurnChange",
    "createCombatant", "updateCombatant", "deleteCombatant", "canvasReady"
  ] ) route(hook, "frieze", redraw);

  // A token's name, image, disposition; effects (status pip): light redraw.
  route("updateToken", "frieze", (token, changes) => {
    if ( ["name", "texture", "disposition", "displayName", "hidden"].some(k => k in changes) ) redraw();
  });
  for ( const hook of ["createActiveEffect", "deleteActiveEffect", "updateActiveEffect"] ) {
    route(hook, "frieze", redraw);
  }
  // Away (AFK) set or cleared
  route("updateActor", "frieze", (_actor, changes) => {
    if ( foundry.utils.hasProperty(changes, "flags.midi-das-hud.away") || foundry.utils.hasProperty(changes, "flags.midi-das-hud.-=away") ) redraw();
  });

  // Another top display drawn after the strip: the strip needs its swap button
  route("renderApplicationV2", "frieze: top display", app => {
    if ( frieze?.shown && !frieze.hasTopDisplay && TOP_DISPLAYS.includes(app.id) ) redraw();
  });

  route("combatStart", "frieze-initiative", combat => frieze?.announceInitiative(combat));
  route("combatTurnChange", "frieze-select", selectCurrent);
  route("hoverToken", "frieze", (token, hovered) => frieze?.onTokenHover(token, hovered));
  // Who the table is waiting for: the hourglass only, no redraw.
  for ( const hook of AWAITING_HOOKS ) route(hook, "frieze: awaiting", () => frieze?.markAwaited());
}
