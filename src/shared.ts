export const MODULE_ID = "midi-das-hud";

/** Size settings, one per component (strip, party, bar). */
export const SCALE_KEYS = Object.freeze(["scaleFrieze", "scaleParty", "scaleBar"] as const);

export const log = {
  info: (...a) => console.log(`${MODULE_ID} |`, ...a),
  warn: (...a) => console.warn(`${MODULE_ID} |`, ...a),
  error: (...a) => console.error(`${MODULE_ID} |`, ...a)
};

/** Translates a module key (`DDU.x` → `DDU.x`). */
export function loc(key: string, data?: Record<string, unknown>): string {
  const full = `DDU.${key}`;
  return data ? game.i18n.format(full, data) : game.i18n.localize(full);
}

/** Whether midi's Turn HUD setting has this HUD chosen (midi calls the provider's show / hide); every piece checks it */
let chosen = false;
export const hudChosen = () => chosen;
export function setHudChosen(on: boolean) {
  chosen = !!on;
}

/** A DAS HUD setting's key (SettingConfig "midi-das-hud.<key>", types.d.ts) */
export type HudSettingKey = { [K in keyof SettingConfig]: K extends `midi-das-hud.${infer R}` ? R : never }[keyof SettingConfig];

export function setting<K extends HudSettingKey>(key: K): SettingConfig[`midi-das-hud.${K}`] {
  return game.settings.get(MODULE_ID, key) as SettingConfig[`midi-das-hud.${K}`];
}
