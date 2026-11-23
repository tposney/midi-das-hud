/**
 * Hooks the bar up to core hooks.
 */
import { Bar } from "../apps/bar.js";
import { route } from "./router.js";
import { setting, log } from "../shared.js";
import { recordDeparture, returnWeapons } from "../adapter/weapon-return.js";
import { forgetMacro } from "../adapter/forms.js";

let bar: Bar | null = null;

export function getBar() {
  return bar;
}

export function startBar() {
  bar = new Bar();
  void bar.render({ force: true });
}


/** The fields a movement step changes (`_id` is always there). */
// `_movementHistory` (in combat each step carries the movement history) and `_regions` (regions crossed) are steps too —
// without them every square of a move in combat redrew the whole bar (~55 ms with three rows).
const MOVE_KEYS = new Set(["_id", "x", "y", "elevation", "rotation", "level", "sort", "movementAction", "_movementHistory", "_regions"]);
const onlyMoved = changes => Object.keys(changes ?? {}).every(k => MOVE_KEYS.has(k));

export function registerBar() {
  const redraw = () => bar?.scheduleRender();
  const mine = actor => !!bar?.actor && (actor?.id === bar.actor.id);
  // While the bar's token is moving the bar doesn't redraw; it redraws once, after half a second still. The engine's click-to-move
  // chains core movements; on The Forge each piece waits on the server, and a fixed delay (0.4 s) expired mid-move — a full redraw
  // per piece, freezing the animation. Moving: a core movement pending or paused, or a movement animation running
  // (V14, documents/token.mjs `movement.state`, canvas/placeables/token.mjs `animationContexts`).
  const moving = doc => ["pending", "paused"].includes(doc?.movement?.state)
    || !!doc?.object?.animationContexts?.has?.(doc.object.movementAnimationName);
  const walking = () => (bar?.actor?.getActiveTokens?.(false, true) ?? []).some(moving);
  // Once still, the bar recomputes only what depends on position (`refreshPosition`: disabled reasons, ring) — unless the
  // sheet, an item, an effect or the combatant changed during the move: then a full render.
  let waiting: ReturnType<typeof setTimeout> | null = null;
  let full = false;
  const redrawWhenStill = ({ complete=false }={}) => {
    full ||= complete;
    if ( waiting ) return;
    let still = 0;
    const check = () => {
      still = walking() ? 0 : still + 1;
      if ( still < 2 ) { waiting = setTimeout(check, 250); return; }
      waiting = null;
      const wasFull = full;
      full = false;
      if ( wasFull || !bar?.refreshPosition ) redraw();
      else bar.refreshPosition();
    };
    waiting = setTimeout(check, 250);
  };
  // Changes during a move (sheet, effects, budget) also wait for the end, and ask for a full render.
  const redrawMine = () => (walking() ? redrawWhenStill({ complete: true }) : redraw());
  // midi's turn model for the bar's creature was recomputed (costs, reasons, budget): redraw
  route("midi-qol.turnModelChanged", "bar: midi turn model", uuid => { if ( bar?.actor?.uuid === uuid ) redrawMine(); });

  for ( const hook of [
    "controlToken", "canvasReady", "createCombat", "updateCombat", "deleteCombat", "combatStart",
    "combatTurnChange", "createCombatant", "deleteCombatant"
  ] ) route(hook, "bar", redraw);

  route("updateUser", "bar", (user, changes) => {
    if ( user.isSelf && ("character" in changes) ) redraw();
  });
  route("updateActor", "bar", actor => {
    if ( mine(actor) ) redrawMine();
  });
  for ( const hook of ["createItem", "updateItem", "deleteItem"] ) {
    route(hook, "bar", item => {
      if ( mine(item.parent) ) redrawMine();
    });
  }
  // A weapon set's weapon leaving the sheet is recorded; picked up again, it takes its place back (equipped if its set is in hand).
  // On the active GM (adapter/weapon-return.mjs).
  // A deleted macro leaves every bar it was on (the active GM)
  route("deleteMacro", "bar", macro => {
    if ( game.users.activeGM?.isSelf ) void forgetMacro(macro.id);
  });
  route("preDeleteItem", "bar", item => {
    if ( game.users.activeGM?.isSelf ) recordDeparture(item);
  });
  route("createItem", "bar", async item => {
    if ( !game.users.activeGM?.isSelf || (item.parent?.documentName !== "Actor") ) return;
    const back = await returnWeapons(item.parent);
    for ( const r of back ) log.info?.(`${item.parent.name}: ${item.name} back in weapon set ${r.set + 1}`);
  });
  for ( const hook of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"] ) {
    route(hook, "bar", effect => {
      const actor = effect.parent?.documentName === "Item" ? effect.parent.parent : effect.parent;
      if ( mine(actor) ) redrawMine();
    });
  }
  // The engine's budget (combatant flags) and movement (token history): pips and ring.
  route("updateCombatant", "bar", combatant => {
    if ( mine(combatant.actor) ) redrawMine();
  });
  // Lighting recomputed by core (light moved, scene darkness, magical darkness): the indicator only.
  route("lightingRefresh", "bar", () => bar?.refreshLight());
  // A plain movement step (position, rotation, level): the bar redraws once, when the token stops. The engine's click-to-move
  // updates the token at each waypoint; a full redraw (35-45 ms for a PC) per square froze the animation — jerky on
  // The Forge, where each piece also waits on the server.
  route("updateToken", "bar", (token, changes) => {
    // Transformation (Wild Shape, Polymorph): the token keeps its id but changes actor; if it is
    // controlled, the bar must follow the new actor (no controlToken is fired).
    if ( ("actorId" in changes) && token.object?.controlled ) return redraw();
    if ( !mine(token.actor) ) return;
    if ( onlyMoved(changes) ) return redrawWhenStill();
    redrawMine();
  });
}

