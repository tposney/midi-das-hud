/**
 * Layout of the Combat UI settings window (runtime/settings-window.mjs): tabs, their settings, tools. Pure.
 */

/** The layout: each tab, its settings (this module's keys) and its tools. */
/** A tab of the settings: its settings' keys, its tools (a button opening an app; everyone: not only the GM) */
export interface SettingsTab { id: string, icon: string, keys: readonly string[], tools?: readonly { id: string, icon: string, everyone?: boolean }[],
  /** midi's HUD roles the tab belongs to: shown only while one of them is DAS HUD's (none: always) */
  roles?: readonly ("combat" | "party" | "turnOrder")[] }

export const TABS: readonly SettingsTab[] = Object.freeze([
  { id: "appearance", icon: "fa-solid fa-palette",
    keys: ["portraitImage", "scaleBar", "scaleFrieze", "scaleParty", "scaleAuto", "fadeOpacity", "enemyHealth"],
    tools: [{ id: "theme", icon: "fa-solid fa-palette", everyone: true }] },
  { id: "bar", icon: "fa-solid fa-table-cells", roles: ["combat"], keys: ["barFullTooltips", "barLockPlayers", "barRememberTab", "weaponSets"] },
  { id: "frieze", icon: "fa-solid fa-list-ol", roles: ["turnOrder"],
    keys: ["friezeRound", "friezeInitiativeText", "friezeAutoSelect", "friezeAutoSelectGM", "friezePrepToPlayers", "friezeEnemyInitiative", "friezeHideDefeated"] },
  { id: "party", icon: "fa-solid fa-users", roles: ["party"],
    keys: ["partyPosition", "partyPlacement", "partyHideInCombat", "partyMembers", "partyConnectedOnly", "partyCompanions", "partyHealthExact"] },
  { id: "board", icon: "fa-solid fa-map", keys: ["softPath", "rulerOutOfCombat", "smoothMovement", "cameraFollow"] }
]);
