/**
 * Input of the bar's HP drawer. Pure: no Foundry API.
 *
 * The field accepts a number ("7") or a signed number ("-7": damage, "+5": healing). A sign overrides Enter's
 * default button; a clicked button (damage, healing, temp HP) overrides the sign.
 */

/** Reads the field: `{ value, sign }` (`sign` -1, +1, or 0 unsigned), or null if it isn't a positive integer. */
export function parseAmount(text) {
  const m = /^\s*([+-]?)\s*(\d+)\s*$/.exec(String(text ?? ""));
  if ( !m ) return null;
  const value = Number(m[2]);
  if ( !Number.isSafeInteger(value) || (value <= 0) ) return null;
  return { value, sign: m[1] === "-" ? -1 : (m[1] === "+" ? 1 : 0) };
}

/**
 * What to do: `{ kind: "damage" | "heal" | "temp", value }`, or null. `kind`: the clicked button; when absent
 * (Enter), the sign decides, and unsigned means damage.
 */
export function planOf(text, kind: string | null = null) {
  const amount = parseAmount(text);
  if ( !amount ) return null;
  const chosen = kind && ["damage", "heal", "temp"].includes(kind) ? kind : (amount.sign > 0 ? "heal" : "damage");
  return { kind: chosen, value: amount.value };
}
