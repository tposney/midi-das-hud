/**
 * Reads the party for the portrait column.
 * - Summons: the engine marks the token (`flags["dnd5e-combat"].summonedBy` = uuid of an effect on the
 *   summoner, engine adapter/summons.mjs:76); dnd5e marks the summoned actor
 *   (`flags.dnd5e.summon.origin` = uuid of the summoning item, documents/activity/summon.mjs:145).
 * - Heroic Inspiration: system.attributes.inspiration (data/actor/character.mjs:83).
 */
import { iconEffectsOf } from "./actor.js";

/**
 * The party's characters.
 * @param {"assigned"|"owned"} mode  assigned: the players' `user.character`; owned: also every
 *                                   character a player owns.
 * @param {boolean} connectedOnly    Only those with a connected player.
 * @returns {Actor[]}
 */
export function partyActors({ mode = "active", connectedOnly = false } = {}) {
  const players = game.users.filter(u => !u.isGM && (!connectedOnly || u.active));
  const set = new Set<Actor.Implementation>();
  for ( const user of players ) if ( user.character ) set.add(user.character);
  // Active: the assigned characters, and the player-owned characters with a token on the scene
  if ( mode === "active" ) {
    for ( const token of canvas.scene?.tokens ?? [] ) {
      const actor = token.actorLink ? token.actor : null;
      if ( !actor || (actor.type as string) !== "character" ) continue;
      if ( players.some(u => actor.testUserPermission(u, "OWNER")) ) set.add(actor);
    }
  }
  if ( mode === "owned" ) {
    for ( const actor of game.actors ) {
      // @ts-expect-error no dnd5e types
      if ( (actor.type as string) !== "character" || actor.isPolymorphed ) continue;
      if ( players.some(u => actor.testUserPermission(u, "OWNER")) ) set.add(actor);
    }
  }
  // A transformed character (Wild Shape): its form takes its place in the column while the form has a token
  // on the scene; otherwise keep the original (a form left without a token is a leftover).
  // @ts-expect-error no dnd5e types
  return [...set].filter(a => !a.isPolymorphed).map(a => currentFormOf(a) ?? a);
}

/** The current form of an original actor (a transformed actor with a token on the scene), or null. */
export function currentFormOf(original) {
  const scene = canvas.scene;
  if ( !scene ) return null;
  for ( const token of scene.tokens ) {
    const actor = token.actor;
    // @ts-expect-error no dnd5e types
    if ( actor?.isPolymorphed && (actor.getFlag("dnd5e", "originalActor") === original.id) ) return actor;
  }
  return null;
}

/** The actor that summoned this token (engine or dnd5e), or null. */
export function summonerOf(tokenDoc): Actor.Implementation | null {
  const effectUuid = foundry.utils.getProperty(tokenDoc ?? {}, "flags.dnd5e-combat.summonedBy");
  if ( effectUuid ) {
    const effect = fromUuidSync(String(effectUuid), { strict: false }) as ActiveEffect.Implementation | null;
    const owner = effect?.parent instanceof Item ? effect.parent.parent : effect?.parent;
    if ( owner ) return owner;
  }
  const origin = tokenDoc.actor?.getFlag?.("dnd5e", "summon.origin");
  if ( origin ) {
    const item = fromUuidSync(String(origin), { strict: false });
    if ( item instanceof Item && item.parent ) return item.parent;
  }
  return null;
}

/**
 * A character's companions on the viewed scene: its summons, and other tokens its players own
 * (familiar, mount...) that are not party members themselves.
 * @param {Actor} actor
 * @param {Set<Actor>} members
 * @returns {TokenDocument[]}
 */
export function companionsOf(actor, members) {
  const scene = canvas.scene;
  if ( !scene ) return [];
  const owners = game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER"));
  const out: TokenDocument.Implementation[] = [];
  for ( const token of scene.tokens ) {
    const tActor = token.actor;
    if ( !tActor || members.has(tActor) || tActor.id === actor.id ) continue;
    const summoner = summonerOf(token);
    if ( summoner ) {
      if ( summoner.id === actor.id ) out.push(token);
      continue;
    }
    if ( (tActor.type as string) === "character" ) continue;
    if ( owners.length && owners.every(u => tActor.testUserPermission(u, "OWNER")) ) out.push(token);
  }
  return out;
}

/** Colour of the player who owns this character (the first found). */
export function ownerColor(actor) {
  const user = game.users.find(u => !u.isGM && u.character?.id === actor.id)
    ?? game.users.find(u => !u.isGM && actor.testUserPermission(u, "OWNER"));
  return user?.color?.css ?? user?.color ?? null;
}

/** The character this client currently controls (the one the bar shows). */
export function currentActor() {
  const controlled = canvas.tokens?.controlled ?? [];
  if ( controlled.length ) return controlled.at(-1)?.actor ?? null;
  return game.user.character ?? null;
}

/** This character's token on the viewed scene (the first). */
export function tokenOnScene(actor) {
  return actor?.getActiveTokens?.(false, true)?.[0] ?? null;
}

/**
 * This character's combatant in the viewed combat, or null.
 * An unlinked token actor (three Ghouls from one sheet) carries its sheet's id: match it by token, otherwise
 * every copy would return the first one's combatant. A linked actor present several times: the one whose turn
 * it is, else the first.
 */
export function combatantOf(actor, combat) {
  if ( !combat || !actor ) return null;
  if ( actor.isToken ) return combat.combatants.find(c => c.tokenId === actor.token?.id) ?? null;
  const all = combat.combatants.filter(c => (c.actorId === actor.id) || (c.actor?.id === actor.id));
  const linked = all.filter(c => c.token?.actorLink);
  const pool = linked.length ? linked : all;
  return pool.find(c => c.id === combat.combatant?.id) ?? pool[0] ?? null;
}

/**
 * Effects to show beside the portrait (those whose icon the token shows), concentration marked.
 * @returns {{id: string, name: string, img: string, concentration: boolean, duration: string}[]}
 */
export function effectsOf(actor) {
  return iconEffectsOf(actor).map(e => ({
    id: e.id,
    name: e.name,
    img: e.img,
    concentration: !!e.statuses?.has("concentrating"),
    duration: e.duration?.label ?? ""
  }));
}

export function hasInspiration(actor) {
  return !!actor?.system?.attributes?.inspiration;
}
