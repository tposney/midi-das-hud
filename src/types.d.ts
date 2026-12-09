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
      "midi-das-hud"?: {
        /** The bar's layout (core/layout's Layout) */
        layout?: import("./core/layout.js").Layout;
        /** A polymorphed creature's layouts, by form key */
        forms?: Record<string, import("./core/layout.js").Layout>;
        /** The player raised their character's hand (party portraits) */
        handRaised?: boolean;
        /** Away from the table (AFK): the party portrait dimmed with a Zzz */
        away?: boolean;
        /** Weapons that left the sheet, by item id, to put back in their set when they return (adapter/weapon-return) */
        departed?: Record<string, { name?: string, type?: string, source?: string | null, at?: number }>;
      };
    };
  }
  interface ModuleConfig {
    "midi-das-hud": { api: Record<string, unknown> };
  }
  interface RequiredModules {
    "midi-das-hud": true;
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
    "midi-das-hud.portraitImage": "actor" | "token";
    "midi-das-hud.scale": number;
    "midi-das-hud.scaleFrieze": number;
    "midi-das-hud.scaleParty": number;
    "midi-das-hud.scaleBar": number;
    "midi-das-hud.scaleAuto": boolean;
    "midi-das-hud.fadeOpacity": number;
    "midi-das-hud.enemyHealth": "exact" | "tiers" | "none";
    "midi-das-hud.friezeRound": boolean;
    "midi-das-hud.friezeInitiativeText": boolean;
    "midi-das-hud.friezeAutoSelect": boolean;
    "midi-das-hud.friezeAutoSelectGM": "none" | "npc" | "all";
    "midi-das-hud.friezePrepToPlayers": boolean;
    "midi-das-hud.friezeEnemyInitiative": boolean;
    "midi-das-hud.friezeHideDefeated": boolean;
    "midi-das-hud.partyPosition": "left" | "right" | "hidden";
    "midi-das-hud.partyPlacement": "auto" | "edge" | "beside";
    "midi-das-hud.partyHideInCombat": boolean;
    "midi-das-hud.partyMembers": "owned" | "assigned";
    "midi-das-hud.partyConnectedOnly": boolean;
    "midi-das-hud.partyCompanions": boolean;
    "midi-das-hud.partyHealthExact": boolean;
    "midi-das-hud.partyCollapsed": boolean;
    "midi-das-hud.partyOrder": string[];
    "midi-das-hud.barFullTooltips": boolean;
    "midi-das-hud.barLockPlayers": boolean;
    "midi-das-hud.barRememberTab": boolean;
    "midi-das-hud.barTabs": Record<string, string>;
    "midi-das-hud.weaponSets": number;
    "midi-das-hud.barCollapsed": boolean;
    "midi-das-hud.softPath": "flat" | "soft" | "dots";
    "midi-das-hud.rulerOutOfCombat": boolean;
    "midi-das-hud.smoothMovement": boolean;
    "midi-das-hud.cameraFollow": boolean;
    "midi-das-hud.themeWorld": string;
    "midi-das-hud.themeWorldLibrary": SavedTheme[];
    "midi-das-hud.theme": string;
    "midi-das-hud.themeLibrary": SavedTheme[];
  }
}
