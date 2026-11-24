/**
 * Scale and fade of the module's whole UI: two CSS variables kept up to date,
 * `--ddu-scale` (each component's own size × window fit — set on the strip, the party and the bar,
 * and on the root for the rest, with no setting) and `--ddu-fade-opacity`
 * (opacity of a component the mouse isn't over). The fade itself is in the stylesheet.
 */
import { scaleFor, fadeOpacity } from "../core/scale.js";
import { MODULE_ID, SCALE_KEYS, setting } from "../shared.js";
import { getBar } from "./bar.js";
import { getFrieze } from "./frieze.js";
import { getParty } from "./party.js";

/** Class set on a component a drag is over: it stays unfaded (CSS hover is frozen during a drag). */
const AWAKE = "ddu-awake";

/**
 * Recomputes `--ddu-scale`: on the root (window fit only) and on each component (its size × that fit).
 * The stylesheet redeclares derived sizes (`--ddu-cell`, portraits) on each component so they follow
 * its own scale. The value passed overrides the setting (called from its `onChange`).
 * @param {object} [options]
 * @param {boolean} [options.auto]
 */
export function applyScale({ auto = setting("scaleAuto") } = {}) {
  const size = { auto, width: window.innerWidth, height: window.innerHeight };
  let changed = setScale(document.documentElement, scaleFor(size));
  changed = setScale(getFrieze()?.element, scaleFor({ ...size, percent: setting("scaleFrieze") })) || changed;
  const party = setScale(getParty()?.element, scaleFor({ ...size, percent: setting("scaleParty") }));
  changed = setScale(getBar()?.element, scaleFor({ ...size, percent: setting("scaleBar") })) || changed;
  if ( party || changed ) getParty()?.place();    // the column centres on its height, which just changed
}

/** Sets `--ddu-scale` on an element; true if the value changed. */
function setScale(element, scale) {
  if ( !element ) return false;
  const value = String(scale);
  if ( element.style.getPropertyValue("--ddu-scale") === value ) return false;
  element.style.setProperty("--ddu-scale", value);
  return true;
}

/**
 * The old single "Interface size" setting becomes the starting value of the three per-component settings,
 * once, for this user (when none of the three is saved yet). The settings are the user's (scope "user": stored as the
 * world's Setting documents for the user), so a player's sizes follow them to any browser.
 */
export async function migrateScale() {
  const legacy = setting("scale");
  if ( legacy === 100 ) return;
  const storage = game.settings.storage.get("world") as unknown as { getSetting?(key: string, user: string | null): unknown } | undefined;
  if ( SCALE_KEYS.some(key => !!storage?.getSetting?.(`${MODULE_ID}.${key}`, game.userId ?? null)) ) return;
  for ( const key of SCALE_KEYS ) await game.settings.set(MODULE_ID, key, legacy);
  await game.settings.set(MODULE_ID, "scale", 100);
}

/** Recomputes `--ddu-fade-opacity` (1 = no fade). */
export function applyFade(percent = setting("fadeOpacity")) {
  document.documentElement.style.setProperty("--ddu-fade-opacity", String(fadeOpacity(percent)));
}

/** On ready, once the three components exist: track the window size, wake on drag. */
export function startDisplay() {
  window.addEventListener("resize", foundry.utils.debounce(() => applyScale(), 50));

  for ( const element of [getBar()?.element, getParty()?.element, getFrieze()?.element] ) {
    if ( !element ) continue;
    const sleep = () => element.classList.remove(AWAKE);
    element.addEventListener("dragenter", () => element.classList.add(AWAKE));
    element.addEventListener("dragleave", event => {
      if ( !element.contains(event.relatedTarget as Node | null) ) sleep();
    });
    for ( const type of ["drop", "dragend", "mouseleave"] ) element.addEventListener(type, sleep);
  }
}
