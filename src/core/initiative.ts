/**
 * Turn order, pure (tested by Vitest). The strip keeps no order of its own: it rewrites initiative values
 * and lets core re-sort (Combat#setupTurns, descending, ties broken by id).
 */

/** Tie-break step when two neighbours have the same value. */
export const STEP = 0.1;

const round1 = n => Math.round(n * 10) / 10;
const rolled = v => typeof v === "number" && Number.isFinite(v);

/**
 * Value to give a combatant placed between two neighbours.
 * @param {number|null} above   Initiative of the one acting just before (null: it will be first).
 * @param {number|null} below   Initiative of the one acting just after (null: it will be last).
 * @returns {number|null}       null when there is no reference (nobody has initiative).
 */
export function valueBetween(above, below) {
  const a = rolled(above) ? above : null;
  const b = rolled(below) ? below : null;
  if ( a === null && b === null ) return null;
  if ( a === null ) return Math.floor(b) + 1;
  if ( b === null ) return Math.ceil(a) - 1;
  if ( a <= b ) return a; // no room: match the previous one, reorder pushes the rest down
  const mid = Math.floor((a + b) / 2);
  if ( mid > b && mid < a ) return mid;       // an integer fits between them
  const half = round1((a + b) / 2);
  if ( half > b && half < a ) return half;    // else one decimal
  return (a + b) / 2;
}

/**
 * Moves a combatant in the turn order.
 * @param {{id: string, initiative: number|null}[]} order   Current order (that of combat.turns).
 * @param {string} id                                       Combatant moved.
 * @param {number} toIndex                                  Its wanted place in the new order.
 * @returns {{id: string, initiative: number}[]}            Minimal updates (empty: nothing to do).
 */
export function reorder(order, id, toIndex) {
  const from = order.findIndex(c => c.id === id);
  if ( from < 0 ) return [];
  const list = order.map(c => ({ ...c }));
  const [moved] = list.splice(from, 1);
  const to = Math.max(0, Math.min(toIndex, list.length));
  if ( to === from ) return [];
  list.splice(to, 0, moved);

  const value = valueBetween(list[to - 1]?.initiative ?? null, nextRolled(list, to + 1));
  if ( value === null ) return [];
  const updates = new Map();
  if ( value !== moved.initiative ) updates.set(moved.id, value);
  moved.initiative = value;

  // Those after must stay strictly below (core would break a tie by id).
  for ( let i = to + 1; i < list.length; i++ ) {
    const c = list[i];
    if ( !rolled(c.initiative) ) break;
    const prev = list[i - 1].initiative;
    if ( c.initiative < prev ) break;
    c.initiative = round1(prev - STEP);
    updates.set(c.id, c.initiative);
  }
  return [...updates].map(([cid, initiative]) => ({ id: cid, initiative }));
}

function nextRolled(list, index) {
  const v = list[index]?.initiative;
  return rolled(v) ? v : null;
}

/**
 * Has it already acted this round? (combat started, placed before the active combatant).
 * @param {number} index        Its place in combat.turns.
 * @param {number|null} turn    combat.turn.
 * @param {boolean} started     combat.started.
 */
export function hasPlayed(index, turn, started) {
  return !!started && turn !== null && index < turn;
}
