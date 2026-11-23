/**
 * Pure display rules for the bar's cells (tested by Vitest): filters, slots for upcasting, and reasons a cell
 * is greyed out that come from the cell itself. No game rule is decided here: turn, action budget and statuses
 * are judged by the engine (adapter/engine.mjs `issuesOf`), and a greyed cell stays clickable.
 */

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];

export function roman(n) {
  return ROMAN[n] ?? String(n);
}

/**
 * Does the cell pass the chosen filter?
 * @param {{cost?: string, spellLevel?: number|null}} cell
 * @param {null|"action"|"bonus"|"reaction"|"cantrip"|{level: number}} filter
 *   A level shows spells of that level and below (as BG3), cantrips included.
 */
export function matchesFilter(cell, filter) {
  if ( !filter ) return true;
  if ( typeof filter === "object" ) {
    return Number.isInteger(cell.spellLevel) && cell.spellLevel <= filter.level;
  }
  if ( filter === "cantrip" ) return cell.spellLevel === 0;
  return cell.cost === filter;
}

/**
 * Slots usable to cast a spell of this level (upcasting included), lowest first.
 * @param {{key: string, level: number, value: number, max: number}[]} slots
 */
export function upcastOptions(slots, level) {
  return slots.filter(s => s.level >= level && s.value > 0 && s.max > 0)
    .sort((a, b) => (a.level - b.level) || (a.key === "pact" ? 1 : -1));
}

/**
 * The cell's own reasons for being greyed out (DDU.Reason.* translation keys). Turn reasons (not its turn,
 * action spent, Incapacitated...) come from the engine, already translated.
 * @param {object} c
 * @param {{value: number, max: number}|null} [c.uses]
 * @param {number|null} [c.quantity]
 * @param {number|null} [c.spellLevel]
 * @param {boolean} [c.needsSlot]
 * @param {boolean} [c.unprepared]
 * @param {object[]} [c.slots]           The actor's spell slots.
 * @returns {string[]}
 */
export function reasonsFor(c) {
  const out: string[] = [];
  if ( c.uses && c.uses.max > 0 && c.uses.value <= 0 ) out.push("NoUses");
  if ( (c.quantity !== null) && (c.quantity !== undefined) && (c.quantity <= 0) ) out.push("NoQuantity");
  if ( c.unprepared ) out.push("Unprepared");
  if ( c.needsSlot && (c.spellLevel > 0) && !upcastOptions(c.slots ?? [], c.spellLevel).length ) out.push("NoSlot");
  return out;
}
