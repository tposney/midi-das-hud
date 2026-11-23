/**
 * Canvas: hooks up the soft path, smooth movement and camera follow (apps/canvas.mjs).
 */
import { installRuler, installMotion, followToken, quietCorePan, refreshRulers, stopCameraFollow } from "../apps/canvas.js";
import { route } from "./router.js";

/** At `init`: core freezes the movement actions afterwards (client/game.mjs:812). */
export function registerCanvas() {
  installMotion();
  for ( const hook of ["combatStart", "updateCombat", "deleteCombat", "createCombatant", "deleteCombatant"] ) {
    route(hook, "token ruler: combat or not", refreshRulers);
  }
  route("moveToken", "camera: follow own token", (document, movement, operation, user) =>
    followToken(document, movement, user));
  route("preUpdateToken", "camera: skip the core quick pan", quietCorePan);
  route("canvasTearDown", "camera: stop following", stopCameraFollow);
}

/** At `setup`: ruler class already set by the system, canvas not drawn yet. */
export function setupCanvas() {
  installRuler();
}
