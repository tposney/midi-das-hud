/**
 * DAS HUD's settings as midi-qol's Turn HUD window draws them (passed when it registers with midi's HUD registry): the
 * tabs of core/settings-tabs (DAS's settings window), the colour editor as a tool on Appearance.
 */
import { MODULE_ID } from "../shared.js";
import { ThemeEditor } from "../apps/theme-editor.js";
import { TABS } from "../core/settings-tabs.js";

const OPEN = Object.freeze({ theme: () => new ThemeEditor().render({ force: true }) });

export function hudSettings() {
  return {
    tabs: TABS.map(t => ({
      id: t.id, icon: t.icon, label: `DDU.SettingsWindow.Tab.${t.id}`, ...(t.roles ? { roles: [...t.roles] } : {}),
      keys: t.keys.map(key => `${MODULE_ID}.${key}`),
      tools: (t.tools ?? []).map(tool => ({ icon: tool.icon, gmOnly: !tool.everyone, open: OPEN[tool.id],
        label: `DDU.SettingsWindow.Tool.${tool.id}.Name`, hint: `DDU.SettingsWindow.Tool.${tool.id}.Hint`, button: `DDU.SettingsWindow.Tool.${tool.id}.Button` }))
    }))
  };
}

/** Credit shown in midi's Turn HUD window */
export const HUD_CREDIT = 'Built from <a href="https://github.com/Darshyne/darsh-dnd-ui">DAS · Combat UI</a> by Darshyne (MIT); not made or endorsed by Darshyne.';
