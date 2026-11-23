/**
 * The hourglass on party portraits and strip slots. Added and removed without redrawing the component:
 * each element carries `data-token-id` / `data-actor-id`, the badge goes in its frame. The list comes from the engine
 * (`awaitingOf`), which decides what this client may see; nothing is computed here.
 */

import { awaitedKeys, awaitedNames } from "../core/awaiting.js";
import { awaitingOf } from "../adapter/engine.js";
import { loc } from "../shared.js";

const BADGE = "ddu-awaiting";

/**
 * Adds or removes the hourglass on each element of `root` matching `selector`.
 * @param {HTMLElement|null} root
 * @param {string} selector             A creature's elements (party `li`, strip slot).
 * @param {string} [frameSelector]      Where to put the badge in the element (default: the element itself).
 */
export function markAwaited(root: HTMLElement, selector: string, frameSelector: string | null = null) {
  if ( !root ) return;
  const keys = awaitedKeys(awaitingOf());
  for ( const el of root.querySelectorAll<HTMLElement>(selector) ) {
    const names = awaitedNames(keys, { tokenId: el.dataset.tokenId ?? null, actorId: el.dataset.actorId ?? null });
    const host = (frameSelector && el.querySelector<HTMLElement>(frameSelector)) || el;
    const badge = host.querySelector<HTMLElement>(`:scope > .${BADGE}`);
    el.classList.toggle(`${BADGE}--on`, !!names);
    if ( !names ) { badge?.remove(); continue; }
    // Just the hourglass: no name.
    const tip = loc("Awaiting.Someone");
    if ( badge ) { badge.dataset.tooltip = tip; continue; }
    host.insertAdjacentHTML("beforeend", `<i class="${BADGE} fa-solid fa-hourglass-half" data-tooltip="${foundry.utils.escapeHTML(tip)}"></i>`);
  }
}
