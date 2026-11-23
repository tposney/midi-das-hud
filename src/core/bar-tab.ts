/**
 * The bar tab remembered per character, on this client. Pure: the memory is an object
 * `{ [character key]: tab }` kept in the hidden client setting `barTabs`.
 */
import { TABS } from "./layout.js";

/** All bar tabs: the default view, the generated tabs, Custom. */
export const BAR_TABS = Object.freeze(["default", ...TABS, "custom"]);

/**
 * The tab to show when the bar switches to this character.
 * @param {object} memory     The `barTabs` setting.
 * @param {string|null} key   The character key (id of the actor holding the layout).
 * @param {boolean} enabled   The "Remember the chosen tab" setting.
 * @returns {{tab: string, stale: boolean}}  stale: the remembered value is no longer a tab (to forget).
 */
export function rememberedTab(memory, key, enabled) {
  if ( !enabled || !key ) return { tab: "default", stale: false };
  const saved = memory?.[key];
  if ( saved === undefined || saved === null ) return { tab: "default", stale: false };
  if ( !BAR_TABS.includes(saved) ) return { tab: "default", stale: true };
  return { tab: saved, stale: false };
}

/**
 * The memory after a tab choice. The default view isn't written (it is the absence of a choice): the key is removed.
 * @returns {object}  A new object; the memory passed in is not modified.
 */
export function rememberTab(memory, key, tab) {
  const next = { ...(memory ?? {}) };
  if ( !key ) return next;
  if ( (tab === "default") || !BAR_TABS.includes(tab) ) delete next[key];
  else next[key] = tab;
  return next;
}
