/*
 * The bar's only link to the rules engine: midi-qol (its turn model and services) in place of DAS's engine
 * (`dnd5e-combat`, the file this replaces). Same exports as DAS's adapter so the rest of the bar is unchanged:
 * budget, movement, a cell's cost and reasons, token menu, using from the bar, who is awaited. What midi has no
 * equivalent of yet answers empty (the bar hides it): carried lights, corrections, wards, ammunition
 * choice, climbing, non-lethal blows, group rolls.
 *
 * Reasons and cost come from midi's turn model, which is async: a cell reads the cached model (`peek`) and asks for a
 * fresh one when it has none; the bar redraws on `midi-qol.turnModelChanged` (runtime/bar.mjs).
 */
import { log } from "../shared.js";
import { midi, type CellView, type TurnModelView } from "./midi-api.js";

/** A dnd5e activity, as far as the bar reads one */
export type Activity = { uuid?: string, id?: string, name?: string, img?: string, type?: string, actor?: Actor.Implementation | null,
  item?: Item.Implementation, activation?: { type?: string }, use?(usage?: object, dialog?: object, message?: object): unknown };
/** A menu entry (token menu, climbing) */
export type Entry = { icon: string, label: string, run: (event?: Event) => void };

export function engineActive(): boolean {
  return !!midi();
}

export function engineReason(): string | null {
  return null;
}

/* What DAS's engine gave for features midi has no equivalent of yet (their shapes, for the bar): none */

/** A carried light source (torch, lantern): lit, fuel left */
export interface CarriedLight { uuid: string, name: string, lit: boolean, left: number | null, full: number | null, fuel: object | null }
/** The token's light level indicator */
export interface LightState { key: string, icon: string, name: string, tooltip: string, enabled: boolean }
/** A multiattack in progress: the attacks left and spent */
export interface MultiattackState { left: Set<string>, spent: Set<string> }
/** A weapon's ammunition: the choices, the one it fires, whether it asks */
export interface AmmoState { options: { id: string, name: string, img: string, quantity: number }[], current: string | null, ask?: boolean }
/** A token's climbing: on a wall or ceiling, height above the ground, speed */
export interface ClimbState { climbing: boolean, onCeiling?: boolean, height?: number, units?: string, speed?: number, [key: string]: unknown }

export const carriedLightOf = (_item: unknown): CarriedLight | null => null;
export type { CarriedLight as CarriedLightState };
export const toggleLight = (_item: unknown): CarriedLight | null => null;
export const lightOf = (_token: unknown): LightState | null => null;

/** The turn's budget: true while the action, bonus action or reaction is still to spend */
export function budgetOf(combatant: Combatant.Implementation | null | undefined) {
  const api = midi();
  const actor = combatant?.actor as Actor.Implementation | null | undefined;
  if (!api || !actor || !(game.user?.isGM || combatant?.isOwner)) return null;
  try {
    const ledger = api.economy.ledger(actor);
    // Budget kinds a module registered (legendary actions...), tracked for this creature: a pip each, with its icon
    const extra = api.economy.kinds(actor).filter(k => !k.core && k.tracked && (ledger[k.id]?.max ?? 0) > 0)
      .map(k => ({ id: k.id, label: k.label, img: k.img, left: !ledger[k.id].exhausted }));
    return { action: !ledger.action.exhausted, bonus: !ledger.bonus.exhausted, reaction: !ledger.reaction.exhausted,
      attacksLeft: Number(ledger.action.counters.attacksLeft ?? 0), attacksMade: Number(ledger.action.counters.attacks ?? 0), extra };
  } catch (err) { log.warn("midi: budget failed", err); return null; }
}

/** The turn's movement (midi's budget: Foundry's movement history against dnd5e's speed, Dashes, standing up, dragging) */
export function movementOf(token: TokenDocument.Implementation | null | undefined) {
  const m = token ? midi()?.economy.movement(token) : undefined;
  if (!m) return null;
  return { spent: m.spent, allowed: m.allowed, left: m.remaining, ratio: m.allowed > 0 ? Math.min(1, m.remaining / m.allowed) : 0, mode: m.action ?? null, multiplier: 1 };
}

/** A creature's cached turn model; asks for a fresh one when there is none (the bar redraws when it is ready) */
function model(actor: Actor.Implementation | null | undefined): TurnModelView | undefined {
  const api = midi();
  if (!api || !actor) return undefined;
  const token = api.tokenFor(actor);
  const ref = token ?? actor;
  const cached = api.turnModel.peek(ref);
  if (!cached) void api.turnModel.get(ref);
  return cached;
}

function cellOf(activity: Activity | null | undefined): CellView | undefined {
  if (!activity?.uuid) return undefined;
  return model(activity.actor ?? activity.item?.actor ?? null)?.activities.find(c => c.uuid === activity.uuid);
}

/** Why the activity can't be used now (midi's issues, worded) */
export function issuesOf(activity: Activity | null | undefined): string[] | null {
  const cell = cellOf(activity);
  return cell ? cell.issues.map(i => i.label) : null;
}

/** Why a weapon held in the bar's active set can't attack now: midi's reasons for its attack (none: it can) */
export function weaponIssuesOf(item: Item.Implementation | null | undefined): string[] {
  const attack = (item?.system as { activities?: { contents?: Activity[] } } | undefined)?.activities?.contents
    ?.find(a => (a as { type?: string }).type === "attack");
  return attack ? issuesOf(attack) ?? [] : [];
}

const KINDS = ["action", "bonus", "reaction"] as const;

/** A cell's reasons and the kind it costs (midi's cost: Cunning Action's Dash a bonus action...) */
export function cellStateOf(activity: Activity | null | undefined) {
  if (!activity) return { issues: null, cost: null };
  const cell = cellOf(activity);
  if (!cell) return { issues: null, cost: null };
  const cost = KINDS.find(k => cell.cost[k] > 0) ?? null;
  return { issues: cell.issues.map(i => i.label), cost, resources: false };
}

/** What the controlled token can do to this one: midi's generic actions on offer (those possible now) */
export function tokenMenuOf(token: TokenDocument.Implementation | null | undefined): Entry[] {
  const api = midi();
  const controlled = canvas?.tokens?.controlled ?? [];
  const subject = controlled.length === 1 ? controlled[0].document as TokenDocument.Implementation : undefined;
  if (!api || !token || !subject || subject === token || !subject.isOwner) return [];
  return api.genericActions.available(subject, token).filter(o => !o.reason).map(o => ({
    icon: o.icon ?? "fa-solid fa-hand", label: o.label,
    run: () => { void api.genericActions.run(o.id, subject, token).then(r => { if (!r.done && r.reason) ui.notifications?.warn(r.reason); }); }
  }));
}

export const withoutDasAvailable = () => false;
export const useWithoutDas = (_subject: unknown, _event?: unknown): unknown => null;

/** Use an item or activity from the bar: dnd5e's use, which midi runs (its workflow, the user's targets) */
export function useFromBar(subject: { use(usage?: object, dialog?: object, message?: object): unknown, type?: string },
  usage: { midiOptions?: { workflowOptions?: object }, [key: string]: unknown } = {}, dialog: object = {}, message: object = {}, { attackMode }: { attackMode?: string } = {}) {
  // midi's click to attack: an attack with no target chosen waits for a click on its target
  const api = midi();
  if ( api?.attack.enabled() && (subject.type === "attack") && !game.user?.targets.size && api.attack.prime(subject, { attackMode }) ) return;
  const withMode = attackMode
    ? { ...usage, midiOptions: { ...usage.midiOptions, workflowOptions: { ...usage.midiOptions?.workflowOptions, attackMode } } }
    : usage;
  return subject.use(withMode, dialog, message);
}

/** midi's Turn HUD switcher at the bar's button */
export function hudSwitcher(anchor: HTMLElement) {
  midi()?.hud.switcher(anchor);
}

/** A spell cast as a ritual without a slot automatically (DAS's engine did, out of combat); midi doesn't: never */
export const ritualCastOf = (_activity: unknown) => false;

export const correctionAvailable = () => false;
export const openCorrection = (_subject: unknown): unknown => null;

/** GM: give or take a player character's Heroic Inspiration (dnd5e's field) */
export async function setHeroicOf(actor: Actor.Implementation | null | undefined, on: boolean) {
  if (!game.user?.isGM || (actor?.type as string) !== "character") return;
  return actor!.update({ "system.attributes.inspiration": !!on } as never);
}

export const movableZoneOf = (_activity: unknown) => false;
export const wardsOf = (_actor: unknown) => [] as { name: string, img: string, identifier: string, value: number, max: number }[];
/** midi's open Multiattack (M21b) by item: those with an activity allowed next ("left"), those used and done ("spent") */
export function multiattackOf(actor: Actor.Implementation | null | undefined): MultiattackState | null {
  const found = model(actor);
  const multi = found?.economy.multiattack;
  if (!found || !multi) return null;
  const itemOf = (uuid: string) => found.activities.find(c => c.uuid === uuid)?.itemUuid;
  const left = new Set(multi.allowed.map(itemOf).filter((u): u is string => !!u));
  const spent = new Set(multi.used.map(itemOf).filter((u): u is string => !!u && !left.has(u)));
  return { left, spent };
}
export const nonLethalOf = (_actor: unknown): boolean | null => null;
export const setNonLethalOf = (_actor: unknown, _on: boolean): boolean | null => null;
export const ammoOf = (_item: unknown): AmmoState | null => null;
export const setAmmoOf = async (_item: unknown, _ammoId: string) => false;

/** midi's status effects for a used bonus action and reaction: their icons draw those pips (the action has none) */
const ECONOMY_STATUS = { bonus: "bonusaction", reaction: "reaction" } as const;
export function economyIconOf(kind: "action" | "bonus" | "reaction"): string | null {
  const id = kind === "action" ? null : ECONOMY_STATUS[kind];
  return (id && CONFIG.statusEffects.find(s => s.id === id)?.img) || null;
}

/** Hidden: dnd5e's Hiding status (midi's Hide) */
export function sneakingOf(token: TokenDocument.Implementation | null | undefined): boolean | null {
  return token?.actor ? token.actor.statuses.has("hiding") : null;
}

export const climbOf = (_token: unknown): ClimbState | null => null;
export const climbEntriesOf = (_token: unknown) => [] as Entry[];

/** Hide (midi's generic action), or stop hiding */
export async function toggleSneak(token: TokenDocument.Implementation | null | undefined) {
  const api = midi();
  if (!api || !token?.actor) return null;
  if (token.actor.statuses.has("hiding")) {
    await token.actor.toggleStatusEffect("hiding", { active: false });
    return { hidden: false };
  }
  const result = await api.genericActions.run("midi-qol.hide", token);
  return { hidden: token.actor.statuses.has("hiding"), ...(result.reason ? { reason: result.reason } : {}) };
}

/** midi's request core announces a request started and settled */
export const AWAITING_HOOK = "midi-qol.requestSettled";
export const AWAITING_HOOKS = ["midi-qol.requestStarted", "midi-qol.requestSettled"];

/** Who the table waits on: midi's held requests */
export function awaitingOf(): { id: string, token: string | null, actor: string | null, userName: string, kind: string, shown: string }[] {
  const api = midi();
  if (!api) return [];
  return api.requests.held().filter(r => r.pending).map(r => {
    const user = r.spec.userId ? game.users?.get(r.spec.userId) : undefined;
    const actor = r.spec.actorUuid ? fromUuidSync(r.spec.actorUuid) as Actor.Implementation | null : null;
    return { id: r.id, token: actor ? midi()?.tokenFor(actor)?.uuid ?? null : null, actor: r.spec.actorUuid ?? null,
      userName: user?.name ?? "", kind: r.spec.kind, shown: `${user?.name ?? "?"}: ${actor?.name ?? r.spec.kind}` };
  });
}
