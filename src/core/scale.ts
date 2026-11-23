/**
 * Interface scale: the "Interface size" setting multiplied, when auto-fit is on, by a factor derived
 * from the window size.
 *
 * The factor is 1 in a 1920 x 1080 window (the size the theme's dimensions are written for) and follows
 * the more constrained side: a wide but short window doesn't enlarge the interface.
 */

/** Reference window: where `--ddu-scale` is 1 with no setting. */
export const REFERENCE = Object.freeze({ width: 1920, height: 1080 });

/** Auto factor bounds: below, cells become unreadable; above, they eat the scene. */
export const AUTO_MIN = 0.6;
export const AUTO_MAX = 2;

/**
 * Auto factor for a given window.
 * @param {number} width    Window width (CSS px).
 * @param {number} height   Window height (CSS px).
 * @returns {number}        Between AUTO_MIN and AUTO_MAX; 1 if the size is unknown.
 */
export function autoFactor(width, height) {
  const w = Number(width);
  const h = Number(height);
  if ( !(w > 0) || !(h > 0) ) return 1;
  const factor = Math.min(w / REFERENCE.width, h / REFERENCE.height);
  return Math.min(AUTO_MAX, Math.max(AUTO_MIN, factor));
}

/**
 * Value of `--ddu-scale`.
 * @param {object} options
 * @param {number} [options.percent=100]   "Interface size" setting (%).
 * @param {boolean} [options.auto=false]   Fit to the window size.
 * @param {number} [options.width]
 * @param {number} [options.height]
 * @returns {number}                       Rounded to hundredths (no style rewrite for one pixel).
 */
export function scaleFor({ percent = 100, auto = false, width, height }: { percent?: number, auto?: boolean, width?: number, height?: number } = {}) {
  const manual = (Number(percent) || 100) / 100;
  const scale = manual * (auto ? autoFactor(width, height) : 1);
  return Math.round(scale * 100) / 100;
}

/**
 * Value of `--ddu-fade-opacity` for the "Opacity when not hovered" setting (%).
 * @param {number} percent   10 to 100; 100 = no fade.
 * @returns {number}         Between 0.1 and 1.
 */
export function fadeOpacity(percent) {
  const p = Number(percent);
  if ( !Number.isFinite(p) ) return 1;
  return Math.min(100, Math.max(10, p)) / 100;
}
