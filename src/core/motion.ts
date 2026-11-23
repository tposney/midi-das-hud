/**
 * Eased token movement: one speed profile for the whole path.
 *
 * V14 core animates a move segment by segment, each at constant speed
 * (client/canvas/placeables/token.mjs:4215, one chained animation per path point). A curve applied
 * to each segment would make the token brake at every square, so one curve is computed for the whole
 * path, and each segment gets its duration and its piece of the curve.
 *
 * "Smoothed trapezoid" profile: speed rises from 0 to normal speed over `ramp` ms (half-cosine),
 * holds normal speed, then falls the same way. The token keeps its usual cruising speed; the whole
 * path takes only `(rise + fall) / 2` ms longer.
 */

/** Distance covered (in ms at normal speed) at time `t` of a ramp lasting `a`. */
function rampDistance(t, a) {
  if ( a <= 0 ) return 0;
  return (t / 2) - ((a / (2 * Math.PI)) * Math.sin(Math.PI * t / a));
}

/**
 * @param {number} linear     Path duration at constant speed (ms).
 * @param {number} ramp       Wanted rise and fall duration (ms).
 * @param {{accel?: boolean, decel?: boolean}} [options]  No rise: the token is already moving
 *                            (continuing a move); no fall: another segment follows.
 * @returns {{duration: number, at: (t: number) => number, inverse: (u: number) => number}}
 *   `at(t)`: distance covered (in ms at normal speed) at real time `t`; `inverse`: its inverse.
 */
export function profile(linear, ramp, { accel = true, decel = true } = {}) {
  let a1 = accel ? Math.max(ramp, 0) : 0;
  let a2 = decel ? Math.max(ramp, 0) : 0;
  // Path too short to reach normal speed: shorten both ramps together.
  if ( (a1 + a2) / 2 > linear ) {
    const k = (a1 + a2) > 0 ? (2 * linear) / (a1 + a2) : 0;
    a1 *= k;
    a2 *= k;
  }
  const duration = linear + ((a1 + a2) / 2);
  const at = t => {
    if ( t <= 0 ) return 0;
    if ( t >= duration ) return linear;
    if ( t < a1 ) return rampDistance(t, a1);
    if ( t <= duration - a2 ) return (a1 / 2) + (t - a1);
    return linear - rampDistance(duration - t, a2);
  };
  const inverse = u => {
    if ( u <= 0 ) return 0;
    if ( u >= linear ) return duration;
    let lo = 0;
    let hi = duration;
    for ( let n = 0; n < 40; n++ ) {
      const mid = (lo + hi) / 2;
      if ( at(mid) < u ) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  return { duration, at, inverse };
}

/**
 * Splits a profile over a path's segments.
 * @param {number[]} lengths   Each segment's duration at constant speed (ms).
 * @param {number} ramp        Rise and fall duration (ms).
 * @param {{accel?: boolean, decel?: boolean}} [options]
 * @returns {{duration: number, easing: (pt: number) => number}[]}  Per segment: its real duration and
 *   the function converting the fraction of time elapsed to the fraction of segment covered.
 */
export function segmentPlan(lengths, ramp, options) {
  const linear = lengths.reduce((s, l) => s + l, 0);
  const p = profile(linear, ramp, options);
  const plan: { duration: number, easing: (pt: number) => number }[] = [];
  let u0 = 0;
  let t0 = 0;
  for ( const length of lengths ) {
    const u1 = u0 + length;
    const t1 = p.inverse(u1);
    const span = t1 - t0;
    const start = t0;
    const from = u0;
    plan.push({
      duration: span,
      easing: (length > 0) && (span > 0)
        ? pt => Math.min(Math.max((p.at(start + (pt * span)) - from) / length, 0), 1)
        : pt => pt
    });
    u0 = u1;
    t0 = t1;
  }
  return plan;
}
