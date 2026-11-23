/**
 * Hooks the party up to core hooks.
 */
import { Party } from "../apps/party.js";
import { route } from "./router.js";
import { AWAITING_HOOKS } from "../adapter/engine.js";
import { MODULE_ID } from "../shared.js";

let party: Party | null = null;

export function getParty() {
  return party;
}

export function startParty() {
  party = new Party();
  void party.render({ force: true });
}

export function registerParty() {
  const redraw = () => party?.scheduleRender();

  for ( const hook of [
    "canvasReady", "controlToken", "userConnected",
    "createActor", "deleteActor", "createToken", "deleteToken",
    "createCombat", "updateCombat", "deleteCombat", "combatStart", "combatTurnChange",
    "createCombatant", "deleteCombatant",
    "createActiveEffect", "updateActiveEffect", "deleteActiveEffect"
  ] ) route(hook, "party", redraw);

  // Assigned character, player colour.
  route("updateUser", "party", (_user, changes) => {
    if ( ("character" in changes) || ("color" in changes) ) redraw();
  });
  // Name, image, ownership, raised hand, inspiration; HP goes through the portrait only.
  route("updateActor", "party", (_actor, changes) => {
    if ( ["name", "img", "ownership"].some(k => k in changes)
      || foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`)
      || foundry.utils.hasProperty(changes, "system.attributes.inspiration") ) redraw();
  });
  route("updateCombatant", "party", (_c, changes) => {
    if ( foundry.utils.hasProperty(changes, "flags.dnd5e-combat") || ("initiative" in changes) ) redraw();
  });
  route("updateToken", "party", (_t, changes) => {
    // actorId: transformation (the form replaces the character in the column).
    if ( ["name", "texture", "actorLink", "flags", "actorId"].some(k => k in changes) ) redraw();
  });
  route("hoverToken", "party", (token, hovered) => party?.onTokenHover(token, hovered));
  // Who the table is waiting for: the hourglass only, no redraw.
  for ( const hook of AWAITING_HOOKS ) route(hook, "party: awaiting", () => party?.markAwaited());
  // Scene controls change height with the active layer: the column may move from the edge to beside them.
  route("renderSceneControls", "party", () => requestAnimationFrame(() => party?.place()));
}
