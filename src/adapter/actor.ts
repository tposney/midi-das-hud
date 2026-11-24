/**
 * Reads a dnd5e 6 actor for the portraits. Fields checked in the vendored dnd5e 6 source
 * (Foundry dnd5e-automation/references/dnd5e-6/src):
 * - HP: system.attributes.hp.{value, effectiveMax, temp, bloodied} (canvas/token.mjs:188,
 *   data/actor/character.mjs:60; `bloodied` = threshold in %, not persisted);
 * - death saves: system.attributes.death.{success, failure}
 *   (data/actor/templates/attributes.mjs:664).
 */
import { readHealth } from "../core/health.js";

/** An actor's normalised health (null if it has no HP: vehicle without HP, group...). */
export function healthOf(actor) {
  const hp = actor?.system?.attributes?.hp;
  if ( !hp ) return null;
  return readHealth({ value: hp.value, max: hp.effectiveMax ?? hp.max, temp: hp.temp, bloodied: hp.bloodied });
}

/** Death saves, only for a character at 0 HP and not dead. */
export function deathSavesOf(actor) {
  if ( actor?.type !== "character" ) return null;
  if ( (actor.system.attributes.hp?.value ?? 1) > 0 || isDead(actor) ) return null;
  const death = actor.system.attributes.death ?? {};
  return { success: death.success ?? 0, failure: death.failure ?? 0 };
}

export function isDead(actor) {
  return !!actor?.statuses?.has(CONFIG.specialStatusEffects.DEFEATED ?? "dead");
}

/**
 * Effects whose icon shows, using core's rule for token icons
 * (canvas/placeables/token.mjs:1869-1871): `showIcon` ALWAYS, or CONDITIONAL and temporary.
 * V14: `Actor#temporaryEffects` is not enough; a status without a duration (Poisoned, Prone) is no longer
 * "temporary" (`ActiveEffect#isTemporary` = duration or `expiry`, documents/active-effect.mjs:225).
 */
export function iconEffectsOf(actor) {
  const SHOW = CONST.ACTIVE_EFFECT_SHOW_ICON;
  return (actor?.appliedEffects ?? []).filter(e => e.img
    && ((e.showIcon === SHOW.ALWAYS) || ((e.showIcon === SHOW.CONDITIONAL) && e.isTemporary)));
}

/** Portrait image: the actor's (character art) or the token's, per the setting. */
export function portraitImage(actor, token, prefer = "actor") {
  const tokenImg = token?.texture?.src ?? actor?.prototypeToken?.texture?.src;
  const actorImg = actor?.img;
  const isDefault = !actorImg || actorImg === CONST.DEFAULT_TOKEN || actorImg.includes("mystery-man");
  if ( prefer === "token" ) return tokenImg || actorImg;
  return isDefault ? (tokenImg || actorImg) : actorImg;
}

/** HP display policy for this client: exact if the user can see the sheet, else the world's. */
export function healthPolicyFor(actor, worldPolicy) {
  if ( game.user.isGM ) return "exact";
  if ( actor?.testUserPermission(game.user, "OBSERVER") ) return "exact";
  return worldPolicy;
}

/**
 * Side colour from the token's disposition, as Foundry's token border on hover: a player's creature is the party's
 * ("secret" shows as hostile to players).
 */
export function sideOf(token) {
  const D = CONST.TOKEN_DISPOSITIONS;
  switch ( token?.disposition ) {
    case D.FRIENDLY: return token?.actor?.hasPlayerOwner ? "party" : "friendly";
    case D.NEUTRAL: return "neutral";
    case D.SECRET: return game.user.isGM ? "secret" : "hostile";
    case D.HOSTILE: return "hostile";
    default: return "friendly";
  }
}

/**
 * Sound played for the whole table after an HP adjustment from the bar. Foundry core sounds (public/sounds/),
 * like the engine's (its core/action-feedback.mjs): a hit, a bright note for healing, a duller one for temp HP.
 */
const HP_SOUNDS = {
  damage: "sounds/combat/epic-turn-1hit.ogg",
  heal: "sounds/doors/magic/unlock.ogg",
  temp: "sounds/doors/magic/lock.ogg"
};

/**
 * Manual damage, healing or temp HP through dnd5e's API, never by writing HP. A number passed to `applyDamage`
 * is applied raw (`options.ignore ??= true`: no resistance or immunity, documents/actor/actor.mjs:790-793);
 * temp HP goes first, healing stops at max (actor.mjs:798); `dnd5e.preApplyDamage` fires (actor.mjs:818), where
 * the engine reads 0 HP, death and failed death saves. Temp HP: `applyTempHP` keeps only the higher value
 * (actor.mjs:1061). dnd5e draws the floating number on the token on each client (`onUpdateHP`,
 * data/actor/templates/attributes.mjs:698); the sound is broadcast here. Actor owner only.
 * @returns {Promise<boolean>} true if HP changed.
 */
export async function adjustHP(actor, { kind, value }: { kind?: string, value?: number } = {}) {
  const hp = actor?.system?.attributes?.hp;
  if ( !hp || !actor.isOwner || !value || !(value > 0) ) return false;
  const before = [hp.value, hp.temp];
  if ( kind === "damage" ) await actor.applyDamage(value);
  else if ( kind === "heal" ) await actor.applyDamage(-value);
  else if ( kind === "temp" ) await actor.applyTempHP(value);
  else return false;
  const after = actor.system.attributes.hp;
  const changed = (after.value !== before[0]) || (after.temp !== before[1]);
  if ( changed ) foundry.audio.AudioHelper.play({ src: HP_SOUNDS[kind], volume: 0.8, loop: false }, true)?.catch?.(() => {});
  return changed;
}

/** The side colours are Foundry's token border colours (CONFIG.Canvas.dispositionColors), so a world's own carry over */
export function applySideColours() {
  const colours = CONFIG.Canvas?.dispositionColors ?? {};
  const css = (n) => typeof n === "number" ? `#${n.toString(16).padStart(6, "0")}` : undefined;
  const root = document.documentElement.style;
  for ( const [side, key] of [["friendly", "FRIENDLY"], ["neutral", "NEUTRAL"], ["hostile", "HOSTILE"], ["secret", "SECRET"], ["party", "PARTY"]] ) {
    const value = css(Number(colours[key]));
    if ( value ) root.setProperty(`--ddu-side-${side}`, value);
  }
}
