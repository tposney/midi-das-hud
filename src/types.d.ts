/*
 * Type declarations for DAS HUD: the module runs its UI after `ready` (fvtt-types then types `game` as ready), and its
 * settings' value types (registered in settings.ts, theme.ts, display.ts).
 */
export {};

import type { SavedTheme } from "./adapter/theme.js";

/** The dnd5e CONFIG.DND5E entries this module reads */
interface Dnd5eLabelled { label: string }
interface Dnd5eConfig {
  abilities: Record<string, Dnd5eLabelled & { abbreviation?: string }>;
  skills: Record<string, Dnd5eLabelled & { ability: string }>;
  activityActivationTypes: Record<string, Dnd5eLabelled & { passive?: boolean, group?: string }>;
  defaultAbilities: Record<string, string>;
  spellcasting: Record<string, Dnd5eLabelled & { slots?: boolean }>;
}

declare module "fvtt-types/configuration" {
  interface AssumeHookRan {
    ready: never;
  }
  interface FlagConfig {
    Actor: {
      "midi-hud"?: {
        /** The bar's layout (core/layout's Layout) */
        layout?: import("./core/layout.js").Layout;
        /** A polymorphed creature's layouts, by form key */
        forms?: Record<string, import("./core/layout.js").Layout>;
        /** The player raised their character's hand (party portraits) */
        handRaised?: boolean;
        /** Weapons that left the sheet, by item id, to put back in their set when they return (adapter/weapon-return) */
        departed?: Record<string, { name?: string, type?: string, source?: string | null, at?: number }>;
      };
    };
  }
  interface ModuleConfig {
    "midi-hud": { api: Record<string, unknown> };
  }
  interface RequiredModules {
    "midi-hud": true;
  }
}

/** Dice So Nice's API, as far as this module uses it */
interface Dice3d {
  box?: object;
  canvas?: HTMLElement;
  isEnabled?(): boolean;
  waitFor3DAnimationByMessageID?(messageId: string | null): Promise<boolean>;
}

declare global {
  interface ReadyGame {
    dice3d?: Dice3d;
  }
  interface CONFIG {
    DND5E: Dnd5eConfig;
  }
}

declare global {
  interface SettingConfig {
    "midi-hud.rollWindow": boolean;
    "midi-hud.portraitImage": "actor" | "token";
    "midi-hud.scale": number;
    "midi-hud.scaleFrieze": number;
    "midi-hud.scaleParty": number;
    "midi-hud.scaleBar": number;
    "midi-hud.scaleAuto": boolean;
    "midi-hud.fadeOpacity": number;
    "midi-hud.enemyHealth": "exact" | "tiers" | "none";
    "midi-hud.frieze": boolean;
    "midi-hud.friezeRound": boolean;
    "midi-hud.friezeInitiativeText": boolean;
    "midi-hud.friezeAutoSelect": boolean;
    "midi-hud.friezeAutoSelectGM": "none" | "npc" | "all";
    "midi-hud.friezePrepToPlayers": boolean;
    "midi-hud.friezeEnemyInitiative": boolean;
    "midi-hud.friezeHideDefeated": boolean;
    "midi-hud.party": boolean;
    "midi-hud.partyPosition": "left" | "right" | "hidden";
    "midi-hud.partyPlacement": "auto" | "edge" | "beside";
    "midi-hud.partyHideInCombat": boolean;
    "midi-hud.partyMembers": "owned" | "assigned";
    "midi-hud.partyConnectedOnly": boolean;
    "midi-hud.partyCompanions": boolean;
    "midi-hud.partyHealthExact": boolean;
    "midi-hud.partyCollapsed": boolean;
    "midi-hud.partyOrder": string[];
    "midi-hud.barFullTooltips": boolean;
    "midi-hud.barLockPlayers": boolean;
    "midi-hud.barRememberTab": boolean;
    "midi-hud.barTabs": Record<string, string>;
    "midi-hud.weaponSets": number;
    "midi-hud.barCollapsed": boolean;
    "midi-hud.softPath": "flat" | "soft" | "dots";
    "midi-hud.rulerOutOfCombat": boolean;
    "midi-hud.smoothMovement": boolean;
    "midi-hud.cameraFollow": boolean;
    "midi-hud.themeWorld": string;
    "midi-hud.themeWorldLibrary": SavedTheme[];
    "midi-hud.theme": string;
    "midi-hud.themeLibrary": SavedTheme[];
  }
}
