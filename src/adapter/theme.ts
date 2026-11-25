/**
 * Colour themes: reading and writing the settings, applying the `--ddu-*` variables on the root.
 *
 * Settings:
 *   themeWorld          (world)  the table's theme: a built-in id, or `custom:<id>` of a theme in `themeWorldLibrary`
 *   themeWorldLibrary   (world)  the themes the GM shared with the table: `[{ id, name, colors }]`
 *   theme               (user)   each user's choice: "" = the table's, a built-in id, or `custom:<id>`
 *   themeLibrary        (user)   personal themes: `[{ id, name, colors }]`
 * "user" scope (common/constants.mjs, SETTING_SCOPES.USER): stored on the server, follows the user across machines.
 */
import { MODULE_ID, setting } from "../shared.js";

/** A user's or the table's saved theme */
export interface SavedTheme { id: string, name: string, colors: Record<string, string> }
import { TOKENS, activeTheme, cleanColors, diffColors, sideDefaults } from "../core/themes.js";

type LibraryKey = "themeLibrary" | "themeWorldLibrary";
const get = <K extends "theme" | "themeWorld" | LibraryKey>(key: K) => setting(key);
const set = (key: "theme" | "themeWorld" | LibraryKey, value: unknown) => game.settings.set(MODULE_ID, key, value as never);
const list = (key: LibraryKey): SavedTheme[] => { const value = get(key); return Array.isArray(value) ? value : []; };

/** What the user sees: choice, table theme, libraries. */
export function themeState() {
  return {
    choice: get("theme") ?? "", worldChoice: get("themeWorld") || "bg3",
    library: list("themeLibrary"), worldLibrary: list("themeWorldLibrary")
  };
}

/** The theme in force for this user: `{ id, colors }`. */
export const currentTheme = () => activeTheme(themeState());

/**
 * Sets these colours on the root; a side colour the theme doesn't set is Foundry's (the world's token border colours),
 * the others revert to the CSS value. Nothing is saved.
 */
export function paintColors(colors={}) {
  const style = document.documentElement.style;
  const sides = sideDefaults(CONFIG.Canvas?.dispositionColors as Record<string, unknown> | undefined);
  for ( const { key } of TOKENS ) {
    const value = colors[key] ?? sides[key];
    if ( value ) style.setProperty(`--ddu-${key}`, value);
    else style.removeProperty(`--ddu-${key}`);
  }
}

/** Applies the theme in force. */
export function applyTheme() {
  paintColors(currentTheme().colors);
}

/** Chooses this user's theme ("": the table's). */
export const chooseTheme = id => set("theme", id ?? "");

/** The GM chooses the table's theme. */
export const chooseWorldTheme = id => set("themeWorld", id || "bg3");

/** Saves a personal theme (new, or replacing the one with this id). Returns its id `custom:<id>`. */
export async function saveCustomTheme({ id=null, name, colors }: { id?: string | null, name: string, colors: Record<string, string> }, { world=false }: { world?: boolean } = {}) {
  const key = world ? "themeWorldLibrary" : "themeLibrary";
  const library = list(key).filter(t => t?.id !== id);
  const theme = { id: id ?? foundry.utils.randomID(), name: String(name).trim().slice(0, 60) || "Theme", colors: diffColors(cleanColors(colors).colors) };
  await set(key, [...library, theme]);
  return `custom:${theme.id}`;
}

/** Removes a personal (or table) theme; a choice naming it reverts to the table's theme. */
export async function deleteCustomTheme(id, { world=false }={}) {
  const key = world ? "themeWorldLibrary" : "themeLibrary";
  await set(key, list(key).filter(t => t?.id !== id));
  if ( !world && (get("theme") === `custom:${id}`) ) await chooseTheme("");
  if ( world && (get("themeWorld") === `custom:${id}`) ) await chooseWorldTheme("bg3");
}
