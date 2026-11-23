/**
 * Reads an actor's items (dnd5e 6) for the bar. Fields checked against the vendored source
 * (Foundry dnd5e-automation/references/dnd5e-6/src/module):
 * - activities: item.system.activities (collection), activity.activation.type (config.mjs:998),
 *   activity.requiresSpellSlot, activity.img (data/activity/base-activity.mjs:57);
 * - uses: { spent, max, value, recovery[].period } (data/shared/uses-field.mjs:20);
 * - spells: system.level, system.method, system.prepared (0 unprepared, 1 prepared, 2 always;
 *   data/item/spell.mjs:52, config.mjs:3235), canPrepare (spell.mjs:193);
 * - slots: actor.system.spells.<spell1…spell9|pact>.{value, max, level}
 *   (data/actor/templates/creature.mjs:104-139);
 * - upcasting: usageConfig.spell.slot = slot key (documents/activity/mixin.mjs:487-495).
 * The engine's basic actions: items with flags["dnd5e-combat"].basicAction.
 */
import { reasonsFor, upcastOptions } from "../core/cells.js";
import { cellStateOf, movableZoneOf, carriedLightOf, ritualCastOf, type Activity, type CarriedLight } from "./engine.js";

/** A cell's display model (cellView): what it is, its cost, badges, and why it is greyed */
export interface CellViewData {
  ref: string;
  kind: "macro" | "activity" | "item";
  name: string;
  img: string;
  cost: string | null;
  spellLevel: number | null;
  /** DDU.Reason.* keys of the cell's own */
  reasons: string[];
  /** The engine's (midi's) reasons, worded */
  issues: string[];
  item?: Item.Implementation;
  activity?: Activity | null;
  /** The activity the cell uses (its own, else the item's first) */
  primary?: Activity | null;
  needsSlot?: boolean;
  uses?: { value: number, max: number, period?: string } | null;
  quantity?: number | null;
  unprepared?: boolean;
  moves?: boolean;
  freeCast?: boolean;
  canUpcast?: boolean;
  ritualCast?: boolean;
  concentration?: boolean;
  ritual?: boolean;
  equipped?: boolean | null;
  basic?: boolean;
  enchantments?: string[];
  light?: CarriedLight | null;
  multi?: "left" | "spent" | null;
  upcast?: { key: string, level: number, value: number, max: number, pact: boolean }[];
}

const TIMED: (string | null)[] = ["action", "bonus", "reaction"];

/* -------------------------------------------- */
/*  References                                  */
/* -------------------------------------------- */

/** Reference stored in the layout, relative to the actor (or to the world for a macro). */
export function refOf(doc) {
  if ( !doc ) return null;
  if ( doc.documentName === "Macro" ) return `Macro.${doc.id}`;
  if ( doc.documentName === "Item" ) return `Item.${doc.id}`;
  if ( doc.documentName === "Activity" || doc.item ) return `Item.${doc.item.id}.Activity.${doc.id}`;
  return null;
}

/** @returns {{item?: Item, activity?: object, macro?: Macro}|null} */
export function resolveRef(actor, ref) {
  if ( !ref ) return null;
  const parts = ref.split(".");
  if ( parts[0] === "Macro" ) {
    const macro = game.macros.get(parts[1]);
    return macro ? { macro } : null;
  }
  const item = actor?.items.get(parts[1]);
  if ( !item ) return null;
  if ( parts[2] === "Activity" ) {
    const activity = item.system.activities?.get(parts[3]);
    return activity ? { item, activity } : null;
  }
  return { item };
}

/** All of the actor's valid references (items and their activities). */
/** The macros that exist, on a GM's client (which sees them all); null on a player's, which can't judge */
export function existingMacros(): Set<string> | null {
  return game.user.isGM ? new Set(game.macros.map(m => `Macro.${m.id}`)) : null;
}

export function validRefs(actor): Set<string> {
  const set = new Set<string>();
  for ( const item of actor?.items ?? [] ) {
    set.add(`Item.${item.id}`);
    for ( const a of item.system.activities ?? [] ) set.add(`Item.${item.id}.Activity.${a.id}`);
  }
  return set;
}

/* -------------------------------------------- */
/*  Categories and tabs                         */
/* -------------------------------------------- */

export function isBasicAction(item) {
  return !!foundry.utils.getProperty(item ?? {}, "flags.dnd5e-combat.basicAction");
}

function hasActivities(item) {
  return (item.system.activities?.size ?? 0) > 0;
}

/**
 * An activity the user triggers. Passive: no activation type (dnd5e 6 gives one to many passive features:
 * Regeneration, Elemental Affinity…) or a type dnd5e marks `passive` (rest, turn start and end, encounter;
 * config.mjs:1031-1096, read the same way by the NPC sheet, applications/actor/npc-sheet.mjs:514).
 * Except "Special", also marked passive but carried by features that are clicked (Action Surge, Brutal Strike).
 * Without an activation type, an activity that spends ANOTHER item's uses (an option of a shared pool) is still
 * triggered: Vow of Enmity (2024: "when you take the Attack action", no cost of its own) spends Channel Divinity and
 * stayed in Passives, unusable. A feature that spends only its own uses (Relentless Endurance, Lucky: the engine
 * plays them) stays passive.
 */
function spendsUses(activity) {
  const own = activity?.item?.id;
  return (activity?.consumption?.targets ?? []).some(t => (t.type === "itemUses") && t.target && (t.target !== own));
}

/**
 * A trap actor: custom creature type "Trap" (the 2024 DMG traps), or the token of an engine object. Its activities have
 * no activation type ("Trigger Trap") but the GM uses them by hand: they go in the bar, not in Passives.
 */
const TRAP_TYPE = /^(traps?|pièges?)$/i;
function trapActor(actor) {
  const type = actor?.system?.details?.type;
  if ( (type?.value === "custom") && TRAP_TYPE.test(String(type.custom ?? "").trim()) ) return true;
  return !!foundry.utils.getProperty(actor?.token ?? {}, "flags.dnd5e-combat.object");
}

function isActiveActivity(activity) {
  const type = activity?.activation?.type;
  if ( !type || (type === "none") ) return spendsUses(activity) || trapActor(activity?.actor);
  if ( type === "special" ) return true;
  return !CONFIG.DND5E.activityActivationTypes[type]?.passive;
}

/** An item with at least one activity the user triggers. */
export function isActiveItem(item) {
  return (item.system.activities ?? []).some(isActiveActivity);
}

/** A spell usable without preparation, or prepared. */
export function isSpellReady(item) {
  if ( (item.type as string) !== "spell" ) return true;
  if ( item.system.level === 0 ) return true;
  return !item.system.canPrepare || (item.system.prepared ?? 0) > 0;
}

/**
 * The tab an item goes in: "common" (basic actions, weapons), "class" (spells, features),
 * "items" (consumables and other items with activities), "passives" (feature with no triggered activity) or null.
 */
export function tabOf(item): string | null {
  // The spell copy dnd5e keeps for a "cast" activity (Favored Enemy → Hunter's Mark, magic item): dnd5e's sheet hides
  // it; the bar showed it as a second, "unprepared" cell.
  if ( item?.getFlag?.("dnd5e", "cachedFor") ) return null;
  if ( isBasicAction(item) ) return "common";
  if ( !hasActivities(item) ) return ["feat", "spell"].includes(item.type) ? "passives" : null;
  if ( (item.type as string) === "weapon" ) return "common";
  if ( (item.type as string) === "spell" ) return "class";
  // A feature with no triggered activity: nothing to click in the bar. Not items: a lamp carries an activity
  // without an activation type and must stay.
  if ( ((item.type as string) === "feat") && !isActiveItem(item) ) return "passives";
  if ( (item.type as string) === "spell" || (item.type as string) === "feat" ) return "class";
  return "items";
}

/**
 * Entries placed automatically in the default view: basic actions, equipped weapons, ready spells,
 * features with activities, consumables.
 * @returns {{ref: string, container: string}[]}
 */
export function autoEntries(actor) {
  const out: { ref: string, container: string }[] = [];
  const items = [...(actor?.items ?? [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  for ( const item of items ) {
    const tab = tabOf(item);
    if ( !tab || tab === "passives" ) continue;
    // A natural weapon (a Monk's Unarmed Strike, claws…) is never "equipped": it isn't held. Otherwise the Monk had no
    // attack in the bar.
    if ( (item.type as string) === "weapon" && !item.system.equipped && (item.system.type?.value !== "natural") ) continue;
    if ( (item.type as string) === "spell" && !isSpellReady(item) ) continue;
    out.push({ ref: `Item.${item.id}`, container: tab });
  }
  // Spells by level, then name: the class tab reads like a spellbook.
  return out.sort((a, b) => spellOrder(actor, a.ref) - spellOrder(actor, b.ref));
}

function spellOrder(actor, ref) {
  const item = actor.items.get(ref.split(".")[1]);
  return item?.type === "spell" ? 1 + item.system.level : 0;
}

/** References (items and activities) of what doesn't belong in the default view (passive features). */
export function inactiveRefs(actor) {
  const set = new Set();
  for ( const item of actor?.items ?? [] ) {
    if ( ["common", "class", "items"].includes(tabOf(item) ?? "") ) continue;
    set.add(`Item.${item.id}`);
    for ( const a of item.system.activities ?? [] ) set.add(`Item.${item.id}.Activity.${a.id}`);
  }
  return set;
}

/** References of a generated tab (everything that belongs there, ready or not). */
export function tabRefs(actor, tab) {
  const items = [...(actor?.items ?? [])].filter(i => tabOf(i) === tab);
  items.sort((a, b) => {
    const la = (a.type as string) === "spell" ? a.system.level : -1;
    const lb = (b.type as string) === "spell" ? b.system.level : -1;
    return (la - lb) || a.name.localeCompare(b.name);
  });
  return items.map(i => `Item.${i.id}`);
}

/**
 * The class tab's name: the actor's classes ("Cleric", "Cleric / Fighter"). In Wild Shape, the form's name
 * (dnd5e names the actor "Druid (Wolf)" and gives it a "Temporary Class").
 */
export function classLabel(actor) {
  if ( actor?.isPolymorphed ) {
    const form = actor.name.match(/\(([^()]+)\)\s*$/)?.[1];
    if ( form ) return form;
  }
  const names = actor?.items.filter(i => (i.type as string) === "class").map(i => i.name) ?? [];
  return names.join(" / ");
}

/* -------------------------------------------- */
/*  Resources                                   */
/* -------------------------------------------- */

/** The actor's spell slots (those it has). */
export function slotsOf(actor) {
  const spells: Record<string, { value?: number, max?: number, level?: number }> = actor?.system?.spells ?? {};
  const out: { key: string, level: number, value: number, max: number, pact: boolean }[] = [];
  for ( const [key, s] of Object.entries(spells) ) {
    if ( !((s?.max ?? 0) > 0) ) continue;
    const level = key === "pact" ? (s.level ?? 0) : Number(key.replace("spell", ""));
    if ( !(level > 0) ) continue;
    out.push({ key, level, value: s.value ?? 0, max: s.max ?? 0, pact: key === "pact" });
  }
  return out.sort((a, b) => (a.level - b.level) || (a.pact ? 1 : -1));
}

/** Whether the actor has cantrips (to show the filter) */
export function hasCantrips(actor) {
  return !!actor?.items.some(i => (i.type as string) === "spell" && i.system.level === 0);
}

function usesOf(doc) {
  const u = doc?.system?.uses ?? doc?.uses;
  const max = Number(u?.max) || 0;
  if ( !max ) return null;
  const value = Number.isFinite(u.value) ? u.value : max - (u.spent ?? 0);
  return { value, max, period: u.recovery?.[0]?.period ?? null };
}

/**
 * Class resources: features with limited uses recovered on a rest (Channel Divinity, Ki, Bardic
 * Inspiration…). Derived from the items, not a hard-coded list.
 */
export function classResources(actor) {
  const out: { item: Item.Implementation, value: number, max: number, period: string }[] = [];
  for ( const item of actor?.items ?? [] ) {
    if ( (item.type as string) !== "feat" || isBasicAction(item) ) continue;
    const uses = usesOf(item);
    if ( !uses || !["sr", "lr", "day", "dawn", "dusk"].includes(uses.period) ) continue;
    out.push({ item, ...uses });
  }
  return out;
}

/* -------------------------------------------- */
/*  Cell                                        */
/* -------------------------------------------- */

/**
 * Enchantments applied to an item (Elemental Weapon, Magic Weapon, Pact of the Blade…): "enchantment" effects
 * on the item (`ActiveEffect5e#isAppliedEnchantment`, documents/active-effect.mjs:163;
 * `EnchantmentData#isApplied` = `transfer` on an item, data/active-effect/enchantment.mjs:50).
 * @returns {string[]}  Names of the active enchantments.
 */
export function enchantmentsOf(item) {
  return (item?.effects ?? []).filter(e => e.isAppliedEnchantment && !e.disabled && !e.isSuppressed).map(e => e.name);
}

/**
 * A cell's display model.
 * @param {Actor} actor
 * @param {string} ref
 * @param {object} ctx   { slots, multi }
 *   `reasons`: the cell's own DDU.Reason.* keys; `issues`: the engine's sentences (turn, budget, conditions), already localized.
 */
export function cellView(actor, ref, ctx): CellViewData | null {
  const r = resolveRef(actor, ref);
  if ( !r ) return null;
  if ( r.macro ) {
    return { ref, kind: "macro", name: r.macro.name, img: r.macro.img ?? "", cost: null, reasons: [], issues: [], spellLevel: null };
  }
  const { item } = r;
  if ( item.getFlag?.("dnd5e", "cachedFor") ) return null;   // spell copy of a "cast" activity (see tabOf)
  const activity = r.activity ?? item.system.activities?.contents?.[0] ?? null;
  const type = activity?.activation?.type ?? null;
  // The cost the engine will charge (Observant: Search as a Bonus Action), else the data's activation.
  // Computed with the reasons in one engine call (`cellStateOf`).
  const engineState = cellStateOf(activity);
  const engineCost = engineState.cost;
  const cost = TIMED.includes(engineCost) ? engineCost : TIMED.includes(type) ? type : (type ? "other" : null);
  const isSpell = (item.type as string) === "spell";
  const spellLevel = isSpell ? item.system.level : null;
  // Moving an already placed area (Moonbeam) spends no slot: not greyed, no level drawer.
  const moves = movableZoneOf(activity);
  // As in dnd5e (`requiresSpellSlot && consumption.spellSlot`), an activity that spends no slot doesn't need one: Magic
  // Initiate's "free cast (1/day)" greyed the spell for a Monk with no slots. An item cell is greyed only if none of its
  // activities can be used without a slot (uses included).
  const leveled = !moves && isSpell && spellLevel > 0;
  const acts = item.system.activities?.contents ?? [];
  // The "forward" activity dnd5e creates for a free cast (SpellConfigurationData#applySpellChanges) casts the spell
  // without a slot (ForwardActivity#use: `spellSlot: false`) and spends the item's uses.
  const slotted = a => !!(a?.requiresSpellSlot && a.consumption?.spellSlot) && (a.type !== "forward");
  const spent = u => (u?.max > 0) && (u.value <= 0);
  const itemSpent = a => (a?.consumption?.targets ?? []).some(t => t.type === "itemUses" && !t.target) && spent(usesOf(item));
  const free = a => !slotted(a) && !spent(usesOf(a)) && !itemSpent(a);
  // A free cast is an activity that CASTS the spell without a slot: dnd5e's "forward", or an activity with limited uses
  // (its own or the item's). A running spell's slotless activities (Hunter's Mark's "Bonus Mark Damage", "Move Mark")
  // are not: they left the cell active with no slot, and the click did nothing (dnd5e refused the cast).
  const limited = a => ((usesOf(a)?.max ?? 0) > 0) || (a?.consumption?.targets ?? []).some(t => (t.type === "itemUses") && !t.target);
  const freeCast = a => free(a) && ((a.type === "forward") || limited(a));
  // The spell already running (concentrating on it): its slotless activities are usable (move the mark).
  // Cast from another item (Favored Enemy), concentration is on dnd5e's copy of the spell: same identifier.
  const running = isSpell && Array.from<Item.Implementation>(item.actor?.concentration?.items ?? []).some(i => (i === item)
    // @ts-expect-error no dnd5e types
    || (!!item.system.identifier && (i.system?.identifier === item.system.identifier)));
  // A spell the engine will cast as a ritual anyway (out of combat, no slot; even unprepared with ritual casting)
  // is not greyed as "unprepared" or "no slot", and doesn't open the level drawer.
  const ritualCast = isSpell && !!activity && ritualCastOf(r.activity ?? activity);
  const needsSlot = !ritualCast && !running && leveled && (r.activity ? slotted(r.activity)
    : acts.length ? (acts.some(slotted) && !acts.some(freeCast)) : !!CONFIG.DND5E.spellcasting[item.system.method]?.slots);
  const castsWithSlot = leveled && (r.activity ? slotted(r.activity) : acts.some(slotted));
  const uses = usesOf(r.activity) ?? usesOf(item) ?? (r.activity ? null : usesOf(activity));
  // Weapons are counted too (javelins, daggers): thrown or dropped via darsh-loot, the last one stays on the sheet at 0 and
  // the cell still used it. Not natural weapons (Unarmed Strike, claws).
  const counted = ((item.type as string) === "consumable") || (((item.type as string) === "weapon") && (item.system.type?.value !== "natural"));
  const quantity = counted ? (item.system.quantity ?? null) : null;
  const unprepared = isSpell && !ritualCast && !isSpellReady(item);
  const view: CellViewData = {
    ref, kind: r.activity ? "activity" : "item", item, activity: r.activity ?? null, primary: activity,
    name: r.activity ? `${item.name} : ${r.activity.name}` : item.name,
    img: r.activity?.img || item.img,
    cost, spellLevel, needsSlot, uses, quantity, unprepared, moves,
    // A free cast remains (Faithful Steed: Find Steed 1/long rest): the click goes through dnd5e's activity choice, where the
    // engine takes it, instead of the level drawer, which spends a slot.
    freeCast: leveled && !running && !r.activity && acts.some(freeCast),
    canUpcast: !ritualCast && castsWithSlot && !!item.system.canScale,
    ritualCast,
    concentration: !!(item.system.properties?.has?.("concentration") || activity?.duration?.concentration),
    ritual: !!item.system.properties?.has?.("ritual"),
    equipped: item.system.equipped ?? null,
    basic: isBasicAction(item),
    enchantments: enchantmentsOf(item),
    // Torch, lamp, lantern, candle: lit or not, time remaining (from the engine).
    light: carriedLightOf(item),
    reasons: [], issues: []
  };
  // When the engine judges slots, uses, quantity and preparation itself, and the click opens its "Use anyway" dialog,
  // its reasons suffice (ours duplicated them). Older engine: ours.
  view.reasons = engineState.resources ? [] : reasonsFor({ ...view, slots: ctx.slots });
  view.issues = engineState.issues ?? [];
  // Multiple attacks the engine opened this turn: those still to make, those used up.
  view.multi = ctx.multi?.left.has(item.uuid) ? "left" : ctx.multi?.spent.has(item.uuid) ? "spent" : null;
  view.upcast = view.canUpcast ? upcastOptions(ctx.slots, spellLevel) : [];
  return view;
}

/* -------------------------------------------- */
/*  Weapons                                     */
/* -------------------------------------------- */

/**
 * The weapon's off-hand mode per dnd5e (a Light weapon: "offhand", "thrown-offhand" for a thrown weapon), or null: a
 * weapon without that mode makes no off-hand attack.
 */
export function offhandMode(item) {
  const modes = (item?.system?.attackModes ?? []).map(m => m.value);
  return modes.includes("offhand") ? "offhand" : modes.includes("thrown-offhand") ? "thrown-offhand" : null;
}

/** The actor's weapons, for first filling the weapon sets. */
export function weaponsOf(actor) {
  return (actor?.items ?? []).filter(i => (i.type as string) === "weapon").map(i => ({
    ref: `Item.${i.id}`,
    equipped: !!i.system.equipped,
    ranged: ["simpleR", "martialR"].includes(i.system.type?.value) || !!i.system.range?.long
  }));
}

/**
 * Switch weapon sets: equips the chosen set's items, unequips the other sets' items (only those: the rest of the
 * equipment is untouched). One batched update.
 * N sets; `released`: references taken out of the active set (removed, replaced), unequipped too.
 */
export async function equipWeaponSet(actor, sets, active, { released=[] }={}) {
  const idOf = r => r.split(".")[1];
  const want = new Set((sets[active] ?? []).filter(Boolean).map(idOf));
  const other = new Set([...sets.flatMap((set, s) => ((s === active) ? [] : set)), ...released].filter(Boolean).map(idOf));
  const updates: { _id: string, "system.equipped": boolean }[] = [];
  for ( const id of new Set([...want, ...other]) ) {
    const item = actor.items.get(id);
    if ( !item || !("equipped" in (item.system ?? {})) ) continue;
    const equipped = want.has(id);
    if ( item.system.equipped !== equipped ) updates.push({ _id: id, "system.equipped": equipped });
  }
  if ( updates.length ) await actor.updateEmbeddedDocuments("Item", updates);
}

/** A two-handed weapon (dnd5e's "two" property): it takes both hands of a set. */
export function isTwoHanded(item) {
  return (item?.type === "weapon") && (item.system.properties?.has?.("two") === true);
}

/**
 * What can go in a weapon set, for the configuration dialog: weapons (not Unarmed Strike or the engine's basic actions)
 * and shields; `extra(item)` adds others (a carried light source). Sorted by name.
 */
export function weaponSetCandidates(actor, extra: (item: Item.Implementation) => boolean = () => false) {
  return (actor?.items?.contents ?? Array.from(actor?.items ?? []))
    .filter(i => (((i.type as string) === "weapon") && (i.system.identifier !== "unarmed-strike") && !foundry.utils.getProperty(i ?? {}, "flags.dnd5e-combat.basicAction"))
      || (((i.type as string) === "equipment") && (i.system.type?.value === "shield")) || extra(i))
    .sort((a, b) => a.name.localeCompare(b.name));
}
