/**
 * Colour themes: settings, an "Interface colours" button in the module settings (open to all: each user
 * chooses their theme; the GM also chooses the table's), applied on load and on every change.
 */
import { MODULE_ID } from "../shared.js";
import { applyTheme } from "../adapter/theme.js";
import { ThemeEditor } from "../apps/theme-editor.js";

export function registerTheme() {
  const hidden = (key, scope, type, def) => game.settings.register(MODULE_ID, key, {
    scope, config: false, type, default: def, onChange: () => applyTheme()
  });
  hidden("themeWorld", "world", String, "bg3");
  hidden("themeWorldLibrary", "world", Array, []);
  hidden("theme", "user", String, "");
  hidden("themeLibrary", "user", Array, []);
}

/** On `ready`: the theme in force. */
export const startTheme = () => applyTheme();
