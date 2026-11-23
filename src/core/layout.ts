/**
 * The bar's layout, pure (tested by Vitest). Stored in an actor flag (`flags["midi-das-hud"].layout`);
 * every function returns a new layout.
 *
 * A cell holds a reference relative to the actor: "Item.<id>", "Item.<id>.Activity.<id>" or
 * "Macro.<id>" (world). Containers are sparse lists filled row by row: slot i is at
 * (i % columns, ⌊i / columns⌋). Shrinking a container loses nothing: cells beyond it are kept, only hidden.
 */

/** 2: passive features with an activity left the default view (`withdrawRefs`). */
export const VERSION = 2;

/** The default view's containers, left to right (Common, Class, Items). */
export const CONTAINERS = ["common", "class", "items"];

/** Default widths in columns (≈ 7 / 5 / 2). */
export const DEFAULT_WIDTHS = { common: 7, class: 5, items: 2 };

export const MIN_ROWS = 1;
export const MAX_ROWS = 4;

/**
 * Tabs that are containers in their own right: filled initially with what belongs there, then rearranged and
 * pruned like the rest. Keys have no dot (`tab_common`): Foundry would expand a dotted key into an object when
 * writing the flag.
 */
export const TABS = ["common", "class", "items", "passives"];
export const tabContainer = tab => `tab_${tab}`;
export const isTabContainer = container => typeof container === "string" && container.startsWith("tab_");

/** A weapon a set lost (dropped, thrown), kept to put back */
export interface LostWeapon { ref: string, set: number, hand: number, [key: string]: unknown }
/** The bar's arrangement: its cells per container, what is known, the weapon sets */
export interface Layout {
  v: number;
  rows: number;
  locked: boolean;
  widths: Record<string, number>;
  cells: Record<string, (string | null)[]>;
  known: string[];
  tabKnown: Record<string, string[]>;
  weapons: { sets: (string | null)[][], active: number, lost: LostWeapon[] };
  [key: string]: unknown;
}

export function emptyLayout(): Layout {
  return {
    v: VERSION,
    rows: 2,
    locked: false,
    widths: { ...DEFAULT_WIDTHS },
    cells: {
      common: [], class: [], items: [], custom: [],
      ...Object.fromEntries(TABS.map(t => [tabContainer(t), []]))
    },
    known: [],
    tabKnown: Object.fromEntries(TABS.map(t => [tabContainer(t), []])),
    weapons: { sets: [[null, null], [null, null]], active: 0, lost: [] }
  };
}

/** Most weapon sets a layout keeps (each client's setting shows 2 up to this many). */
export const MAX_WEAPON_SETS = 6;

/** A read layout's weapon sets: 2 to MAX_WEAPON_SETS, each (main hand, off hand). */
function normalizeWeapons(raw) {
  const count = clamp(Array.isArray(raw?.sets) ? raw.sets.length : 0, 2, MAX_WEAPON_SETS);
  const active = Number.isInteger(raw?.active) && (raw.active >= 0) && (raw.active < count) ? raw.active : 0;
  return {
    active,
    sets: Array.from({ length: count }, (_, s) => [0, 1].map(h => raw?.sets?.[s]?.[h] ?? null)),
    lost: (Array.isArray(raw?.lost) ? raw.lost : [])
      .filter(l => l && (typeof l.ref === "string") && Number.isInteger(l.set) && (l.set >= 0) && (l.set < count) && [0, 1].includes(l.hand))
      .map(l => ({ ...l }))
  };
}

/** Completes a read layout (old, partial or missing). */
export function normalize(raw) {
  const base = emptyLayout();
  if ( !raw || typeof raw !== "object" ) return base;
  const out = {
    ...base,
    ...raw,
    widths: { ...base.widths, ...(raw.widths ?? {}) },
    cells: { ...base.cells, ...(raw.cells ?? {}) },
    weapons: normalizeWeapons(raw.weapons),
    v: Number(raw.v) || 1,
    known: Array.isArray(raw.known) ? [...raw.known] : [],
    tabKnown: Object.fromEntries(TABS.map(t => {
      const k = tabContainer(t);
      return [k, Array.isArray(raw.tabKnown?.[k]) ? [...raw.tabKnown[k]] : []];
    }))
  };
  out.rows = clamp(Number(out.rows) || 2, MIN_ROWS, MAX_ROWS);
  for ( const c of CONTAINERS ) out.widths[c] = Math.max(1, Math.round(Number(out.widths[c]) || 1));
  for ( const k of Object.keys(out.cells) ) out.cells[k] = Array.isArray(out.cells[k]) ? [...out.cells[k]] : [];
  return out;
}

/** A container's columns (Custom and the tabs take the full width). */
export function columnsOf(layout, container) {
  if ( container === "custom" || isTabContainer(container) ) return totalColumns(layout);
  return layout.widths[container] ?? 1;
}

/**
 * Dragging between containers: a move (or swap) within the default view and within one container; otherwise a
 * copy (from a tab to the default view or Custom, the icon stays in its tab).
 */
export function isMove(from, to) {
  if ( from === to ) return true;
  return CONTAINERS.includes(from) && CONTAINERS.includes(to);
}

/**
 * An item in a generated tab that is no longer its own (its classification changed: Vow of Enmity, Passives to Class)
 * leaves it and becomes "new" again for its tab, where `populateTab` then places it. An item removed by hand is
 * unaffected: it is in no tab.
 * @param {object} layout
 * @param {(ref: string) => string|null} tabFor  The tab the item belongs in now (null: none, or item gone — left alone).
 * @returns {{layout: object, changed: boolean}}
 */
export function retab(layout: Layout, tabFor: (ref: string) => string | null) {
  let out: Layout | null = null;
  for ( const tab of TABS ) {
    const key = tabContainer(tab);
    (layout.cells[key] ?? []).forEach((ref, i) => {
      if ( !ref ) return;
      const now = tabFor(ref);
      if ( !now || (now === tab) || !TABS.includes(now) ) return;
      out ??= clone(layout);
      out.cells[key][i] = null;
      const known = out.tabKnown?.[tabContainer(now)];
      if ( known ) out.tabKnown[tabContainer(now)] = known.filter(r => r !== ref);
    });
  }
  return out ? { layout: out, changed: true } : { layout, changed: false };
}

/**
 * Fills a tab: what belongs there and was never placed goes in the first free slot (the tab grows as needed).
 * An item removed by hand does not come back (`tabKnown`).
 * @param {string[]} refs   What belongs in the tab, in order.
 */
export function populateTab(layout, tab, refs) {
  const key = tabContainer(tab);
  const known = new Set(layout.tabKnown?.[key] ?? []);
  const present = new Set((layout.cells[key] ?? []).filter(Boolean));
  const fresh = refs.filter(r => !known.has(r) && !present.has(r));
  if ( !fresh.length ) return { layout, changed: false };
  const out = clone(layout);
  const list = out.cells[key] ??= [];
  out.tabKnown ??= {};
  const mark = out.tabKnown[key] ??= [];
  let i = 0;
  for ( const ref of fresh ) {
    while ( list[i] ) i++;
    list[i] = ref;
    mark.push(ref);
  }
  for ( let j = 0; j < list.length; j++ ) list[j] ??= null;
  return { layout: out, changed: true };
}

export function totalColumns(layout) {
  return CONTAINERS.reduce((n, c) => n + layout.widths[c], 0);
}

export function capacity(layout, container) {
  return columnsOf(layout, container) * layout.rows;
}

/** All references in the default view. */
export function placedRefs(layout) {
  return new Set(CONTAINERS.flatMap(c => layout.cells[c]).filter(Boolean));
}

/** Puts a reference in a slot (overwriting what was there). */
export function place(layout, container, index, ref) {
  const out = clone(layout);
  const list = out.cells[container] ??= [];
  while ( list.length <= index ) list.push(null);
  list[index] = ref;
  return out;
}

export function remove(layout, container, index) {
  const out = clone(layout);
  if ( out.cells[container]?.[index] !== undefined ) out.cells[container][index] = null;
  return out;
}

/** Moves a cell to another; if the destination is occupied, the two swap. */
export function move(layout, from, to) {
  if ( (from.container === to.container) && (from.index === to.index) ) return layout;
  const out = clone(layout);
  const a = out.cells[from.container] ??= [];
  const b = out.cells[to.container] ??= [];
  const moving = a[from.index] ?? null;
  const there = b[to.index] ?? null;
  while ( b.length <= to.index ) b.push(null);
  b[to.index] = moving;
  a[from.index] = there;
  return out;
}

/**
 * Auto-fill: each never-placed entry goes in the first free slot of its container, never moving what the player
 * placed. A placed entry is remembered (`known`): removed by hand, it does not come back.
 * @param {{ref: string, container: string}[]} entries
 * @returns {{layout: object, changed: boolean}}
 */
export function populate(layout, entries) {
  let out = layout;
  let changed = false;
  const known = new Set(layout.known);
  const placed = placedRefs(layout);
  for ( const { ref, container } of entries ) {
    if ( known.has(ref) || placed.has(ref) || !CONTAINERS.includes(container) ) continue;
    const list = out.cells[container] ?? [];
    const cap = capacity(out, container);
    let index = -1;
    for ( let i = 0; i < cap; i++ ) if ( !list[i] ) { index = i; break; }
    if ( index < 0 ) continue;                    // full: retried when there is room
    out = place(out, container, index, ref);
    out.known.push(ref);
    known.add(ref);
    placed.add(ref);
    changed = true;
  }
  return { layout: out, changed };
}

/**
 * Forgets references that no longer exist (an item deleted, an activity removed). A macro reference is judged only when
 * `macros` (the macros that exist) is given: a player's client sees only the macros it may, so it keeps them.
 */
export function cleanup(layout: Layout, valid: Set<string>, { macros = null }: { macros?: Set<string> | null } = {}) {
  let changed = false;
  const out = clone(layout);
  for ( const k of Object.keys(out.cells) ) {
    out.cells[k] = out.cells[k].map(ref => {
      const gone = ref?.startsWith("Macro.") ? (macros !== null && !macros.has(ref)) : (!!ref && !valid.has(ref));
      if ( gone ) { changed = true; return null; }
      return ref;
    });
  }
  const known = out.known.filter(ref => valid.has(ref));
  if ( known.length !== out.known.length ) changed = true;
  out.known = known;
  for ( const [k, list] of Object.entries(out.tabKnown ?? {}) as [string, string[]][] ) {
    const kept = list.filter(ref => valid.has(ref));
    if ( kept.length !== list.length ) { out.tabKnown[k] = kept; changed = true; }
  }
  // A weapon that leaves the sheet (dropped, thrown, put down) leaves its slot, remembered (`weapons.lost`) to put it back
  // when it returns (restoreLost). The oldest are forgotten beyond LOST_MAX.
  out.weapons.lost ??= [];
  out.weapons.sets.forEach((set, s) => {
    for ( let h = 0; h < 2; h++ ) {
      const ref = set[h];
      if ( !ref || valid.has(ref) ) continue;
      out.weapons.lost = [...out.weapons.lost.filter(l => l.ref !== ref), { ref, set: s, hand: h }].slice(-LOST_MAX);
      set[h] = null;
      changed = true;
    }
  });
  return { layout: out, changed };
}

/** Most weapon slots remembered (`weapons.lost`). */
export const LOST_MAX = 12;

/**
 * Weapons back on the sheet retake the slot they left, if it is free and they are not already in a set; the remembered
 * entry is cleared once the weapon is found. Found: its reference is valid again, or `matchOf(entry)` returns the
 * reference of the item back under another id (Darsh Loot recreates the item on the ground and again on pickup —
 * matched by name, type and source: adapter/weapon-return.mjs).
 * @param {Set<string>} valid
 * @param {(lost: {ref: string, set: number, hand: number}) => string|null} [matchOf]
 * @returns {{layout: object, changed: boolean, restored: Array<{ref: string, from: string, set: number, hand: number}>}}
 */
export function restoreLost(layout: Layout, valid: Set<string>, matchOf: ((lost: LostWeapon) => string | null) | null = null) {
  const lost = layout.weapons.lost ?? [];
  const found = new Map<LostWeapon, string>();
  for ( const l of lost ) {
    const ref = valid.has(l.ref) ? l.ref : (matchOf?.(l) ?? null);
    if ( ref && ![...found.values()].includes(ref) ) found.set(l, ref);
  }
  if ( !found.size ) return { layout, changed: false, restored: [] };
  const out = clone(layout);
  const restored: { ref: string, from: string, set: number, hand: number }[] = [];
  for ( const [l, ref] of found ) {
    const placed = out.weapons.sets.some(set => set.includes(ref));
    if ( !placed && !out.weapons.sets[l.set][l.hand] ) {
      out.weapons.sets[l.set][l.hand] = ref;
      restored.push({ ref, from: l.ref, set: l.set, hand: l.hand });
    }
  }
  out.weapons.lost = lost.filter(l => !found.has(l));
  return { layout: out, changed: true, restored };
}

/** The held set's weapons (references). */
export const activeWeaponRefs = layout => (layout.weapons.sets[layout.weapons.active] ?? []).filter(Boolean);

/**
 * Migration to version 2: removes the given references from the auto-filled containers (default view, Common, Class,
 * Items tabs); Custom and the Passives tab keep everything. They stay known, so auto-fill does not put them back.
 * @param {Set<string>} refs
 */
export function withdrawRefs(layout, refs) {
  const out = clone(layout);
  const containers = [...CONTAINERS, ...["common", "class", "items"].map(tabContainer)];
  for ( const k of containers ) {
    out.cells[k] = (out.cells[k] ?? []).map(ref => (ref && refs.has(ref) ? null : ref));
  }
  out.v = VERSION;
  return out;
}

/** Drags the red bar between two neighbouring containers: one gains what the other loses (at least 1 column each). */
export function resize(layout, left, right, delta) {
  const a = layout.widths[left] + delta;
  const b = layout.widths[right] - delta;
  if ( a < 1 || b < 1 || !delta ) return layout;
  const out = clone(layout);
  out.widths[left] = a;
  out.widths[right] = b;
  return out;
}

export function setRows(layout, rows) {
  const n = clamp(rows, MIN_ROWS, MAX_ROWS);
  if ( n === layout.rows ) return layout;
  return { ...clone(layout), rows: n };
}

/** Weapon sets: N sets × (main hand, off hand). */
export function setWeapon(layout, set, hand, ref) {
  // A set or hand out of range (NaN: a button without `data-set`) leaves the layout unchanged.
  if ( !isWeaponSlot(set, hand) ) return layout;
  const out = withWeaponSets(layout, set + 1);
  // A weapon is in only one hand of one set at a time.
  for ( const s of out.weapons.sets ) for ( let h = 0; h < 2; h++ ) if ( ref && s[h] === ref ) s[h] = null;
  out.weapons.sets[set][hand] = ref;
  return out;
}

/** A valid weapon slot: integer set 0 to MAX_WEAPON_SETS - 1, hand 0 or 1. */
export const isWeaponSlot = (set, hand) => Number.isInteger(set) && (set >= 0) && (set < MAX_WEAPON_SETS) && [0, 1].includes(hand);

/** A copy of the layout with at least `count` weapon sets (at most MAX_WEAPON_SETS). */
export function withWeaponSets(layout, count) {
  const out = clone(layout);
  while ( out.weapons.sets.length < Math.min(count, MAX_WEAPON_SETS) ) out.weapons.sets.push([null, null]);
  return out;
}

export function setActiveWeapons(layout, set) {
  const n = clamp(set, 0, MAX_WEAPON_SETS - 1);
  const out = withWeaponSets(layout, n + 1);
  out.weapons.active = n;
  return out;
}

/**
 * The neighbouring weapon set in this client's rotation (`count` sets shown), wrapping. An active set beyond it (chosen on a
 * client that shows more) counts as the last.
 */
export function cycleWeaponSet(active, delta, count) {
  const n = Math.max(1, count);
  const a = Math.min(Math.max(active, 0), n - 1);
  return (((a + delta) % n) + n) % n;
}

/**
 * The column of small sets around the big slots: the next set above, the active one in the middle, the previous below;
 * with two sets, the other above and nothing below.
 * @returns {{next: number|null, current: number, prev: number|null}}
 */
export function weaponColumn(active, count) {
  const n = Math.max(1, count);
  const current = Math.min(Math.max(active, 0), n - 1);
  const next = (n > 1) ? cycleWeaponSet(current, 1, n) : null;
  const prev = (n > 2) ? cycleWeaponSet(current, -1, n) : null;
  return { next, current: active, prev };
}

/**
 * Puts a weapon in a set, main hand (left) first: dropped on the off hand while the main hand is empty, it goes left; a
 * two-handed weapon takes the main hand and empties the off hand; the off hand behind a two-handed weapon is refused
 * (`hand: null`, layout unchanged).
 * @param {(ref: string) => boolean} twoHanded
 * @returns {{layout: object, hand: 0|1|null}}
 */
export function placeWeapon(layout: Layout, set: number, hand: number, ref: string, twoHanded: (ref: string) => boolean = () => false) {
  if ( !isWeaponSlot(set, hand) ) return { layout, hand: null };
  const current = layout.weapons.sets[set] ?? [null, null];
  const main = (current[0] === ref) ? null : current[0];
  let h = hand;
  if ( twoHanded(ref) || !main ) h = 0;
  else if ( (h === 1) && twoHanded(main) ) return { layout, hand: null };
  const out = setWeapon(layout, set, h, ref);
  if ( (h === 0) && twoHanded(ref) ) out.weapons.sets[set][1] = null;
  return { layout: out, hand: h };
}


/**
 * First fill of the weapon sets: equipped weapons in set 1, the first remaining ranged weapon in set 2.
 * Does nothing if a set is already filled.
 * @param {{ref: string, equipped: boolean, ranged: boolean}[]} weapons
 */
export function seedWeapons(layout, weapons) {
  if ( layout.weapons.sets.flat().some(Boolean) || !weapons.length ) return { layout, changed: false };
  const out = clone(layout);
  const equipped = weapons.filter(w => w.equipped).slice(0, 2);
  equipped.forEach((w, i) => { out.weapons.sets[0][i] = w.ref; });
  const ranged = weapons.find(w => w.ranged && !equipped.includes(w));
  if ( ranged ) out.weapons.sets[1][0] = ranged.ref;
  return { layout: out, changed: true };
}

/**
 * Stable key for a form (Wild Shape, polymorph): a hash of the items the form brings that the original actor lacks.
 * dnd5e copies the source creature's items with their ids (documents/actor/actor.mjs, `transformInto`:
 * `items: sourceData.items`), so the same form gives the same key on every transformation, whereas the transformed
 * actor itself is recreated each time.
 * @param {string[]} shapedIds     Item ids of the transformed actor (excluding items added each time).
 * @param {string[]} originalIds   Item ids of the original actor.
 * @returns {string|null}          null if the form brings no items.
 */
export function formKey(shapedIds, originalIds) {
  const own = new Set(originalIds);
  const ids = [...new Set(shapedIds)].filter(id => !own.has(id)).sort();
  if ( !ids.length ) return null;
  let h = 5381;
  for ( const ch of ids.join(",") ) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return `f${h.toString(36)}`;
}

function clone(layout: Layout): Layout {
  return typeof structuredClone === "function" ? structuredClone(layout) : JSON.parse(JSON.stringify(layout));
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}
