/**
 * Refreshes live portraits when their actor or token changes.
 */
import { Portrait } from "../apps/portrait.js";
import { route } from "./router.js";

/** The actor holding an effect (the effect may live on one of the actor's items). */
function actorOfEffect(effect) {
  const parent = effect?.parent;
  return parent?.documentName === "Item" ? parent.parent : parent;
}

export function registerPortraits() {
  route("updateActor", "portraits", actor => Portrait.refreshFor(actor));
  route("updateToken", "portraits", (token, changes) => {
    // An unlinked token keeps its HP in its delta: this is a real HP change.
    if ( "delta" in changes ) Portrait.refreshFor(token.actor);
    // The climber's height (climb badge) — an actor portrait (bar, party) has no token of its own.
    else if ( ("elevation" in changes) || ("movementAction" in changes) || changes.flags?.["dnd5e-combat"] ) Portrait.refreshFor(token.actor, { flash: false });
    else Portrait.refreshToken(token);
  });
  // A pool's points (Arcane Ward) are its item's uses.
  route("updateItem", "portraits", item => {
    if ( item.parent?.documentName === "Actor" ) Portrait.refreshFor(item.parent, { flash: false });
  });
  for ( const hook of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"] ) {
    route(hook, "portraits", effect => {
      const actor = actorOfEffect(effect);
      if ( actor ) Portrait.refreshFor(actor, { flash: false });
    });
  }
}
