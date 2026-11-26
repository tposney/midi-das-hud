/*
 * midi's hands (midi-next M27 stage 4): with midi-next present the bar's weapon sets are midi's, so its hub, Argon and
 * this bar show the same sets. The bar reads them in place of its own (left stored, for use without midi); a set
 * switched to is midi's switch (midi equips and charges its cost in combat); a slot filled or emptied is saved to them.
 */
import { midi, type HandsView } from "./midi-api.js";

const handsApi = () => midi()?.hands;

/** Whether the weapon sets are midi's */
export const usesMidiHands = () => !!handsApi();

/** midi's sets as the bar's (`Item.<id>` references), or null without midi's hands */
export function weaponsFromMidi(actor: Actor.Implementation | null | undefined): { sets: (string | null)[][], active: number } | null {
  const api = handsApi();
  if (!api || !actor) return null;
  const hands = api.get(actor);
  return { sets: hands.sets.map(set => set.map(id => id ? `Item.${id}` : null)), active: hands.active };
}

/** The bar's sets saved as midi's (the set in hand and thrown weapons kept) */
export async function saveToMidi(actor: Actor.Implementation, sets: (string | null)[][]): Promise<void> {
  const api = handsApi();
  if (!api) return;
  const now = api.get(actor);
  const idOf = (ref: string | null | undefined) => ref ? ref.split(".")[1] ?? null : null;
  const hands: HandsView = { ...now, sets: sets.map(set => [idOf(set?.[0]), idOf(set?.[1])]) };
  await api.save(actor, hands);
}

/** Switch to a set through midi; false (and the reason shown) when refused */
export async function switchWithMidi(token: TokenDocument.Implementation | null | undefined, index: number): Promise<boolean> {
  const api = handsApi();
  if (!api || !token) return false;
  const result = await api.switch(token, index);
  if (!result.done && result.reason) ui.notifications?.warn(result.reason);
  return result.done;
}
