/**
 * How path squares are drawn (client setting `softPath`, apps/canvas.mjs). Pure.
 */

/** The choices: the system's flat fills, soft-edged tiles, small dots. */
export const PATH_STYLES = Object.freeze(["flat", "soft", "dots"]);

/** Diameter of a small dot, as a fraction of a square's height. */
export const DOT_SIZE = 1 / 3;

/**
 * The style read from the setting. `softPath` used to be a checkbox: true → soft tiles, false → flat fills;
 * a value saved then reads back as a boolean or as text ("true" / "false").
 * @param {unknown} value
 * @returns {"flat"|"soft"|"dots"}
 */
export function pathStyleOf(value) {
  if ( (value === true) || (value === "true") ) return "soft";
  if ( (value === false) || (value === "false") ) return "flat";
  return PATH_STYLES.includes(value) ? value : "soft";
}
