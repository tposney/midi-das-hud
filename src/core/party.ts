/**
 * Party order, pure (tested by Vitest). The GM's chosen order is a list of ids; members missing from
 * the list come after, by name; the viewing player's character goes first.
 */

/**
 * @param {{id: string, name: string}[]} members
 * @param {string[]} saved          Saved order (ids).
 * @param {string|null} firstId     Member to put first (the player's character), or null.
 * @returns {{id: string, name: string}[]}
 */
export function orderMembers<M extends { id: string, name: string }>(members: M[], saved: string[] = [], firstId: string | null = null): M[] {
  const rank = new Map(saved.map((id, i) => [id, i]));
  const sorted = [...members].sort((a, b) => {
    const ra = rank.get(a.id) ?? Infinity;
    const rb = rank.get(b.id) ?? Infinity;
    if ( ra !== rb ) return ra - rb;
    return a.name.localeCompare(b.name);
  });
  if ( !firstId ) return sorted;
  const i = sorted.findIndex(m => m.id === firstId);
  if ( i > 0 ) sorted.unshift(...sorted.splice(i, 1));
  return sorted;
}

/**
 * New saved order after moving a member.
 * @param {string[]} visible   Displayed order (ids), as the GM sees it.
 * @param {string} id          Member moved.
 * @param {number} toIndex     Its wanted place in the list without it.
 * @returns {string[]}
 */
export function moveMember(visible, id, toIndex) {
  const list = visible.filter(x => x !== id);
  if ( list.length === visible.length ) return [...visible];
  list.splice(Math.max(0, Math.min(toIndex, list.length)), 0, id);
  return list;
}

/**
 * Effect icons to show beside a portrait: concentration first, then the others;
 * beyond `max`, the rest is counted.
 * @param {{id: string, concentration?: boolean}[]} effects
 * @returns {{shown: object[], rest: object[], more: number}}
 */
export function effectColumn(effects, max = 3) {
  const sorted = [...effects].sort((a, b) => Number(!!b.concentration) - Number(!!a.concentration));
  const rest = sorted.slice(max);
  return { shown: sorted.slice(0, max), rest, more: rest.length };
}
