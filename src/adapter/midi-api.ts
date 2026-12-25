/*
 * The part of midi-qol's public API (globalThis.MidiQOL, midi-next 14.20; docs/surface.json) this module uses. Kept to
 * what is read, so a change on midi's side shows up here (tests/midi-contract.test.ts checks the paths exist).
 */

export interface WindowView { used: number, max: number, exhausted: boolean, counters: Record<string, number | boolean> }
export interface KindView { id: string, label: string, img?: string, core: boolean, tracked?: boolean }
export interface MovementView { spent: number, speed: number, dashes: number, allowed: number, remaining: number, action: string, units: string }
export interface OfferView { id: string, label: string, icon?: string, img?: string, hint?: string, reason?: string }
export interface IssueView { id: string, label: string, kind?: string, policy?: string }
export interface CellView {
  uuid: string, itemUuid: string, name: string, activation: string, type: string,
  cost: { action: number, bonus: number, reaction: number },
  issues: IssueView[], usable: boolean, reason?: string, ritual?: boolean, concentration?: boolean
}
export interface TurnModelView {
  actorUuid: string, tokenUuid?: string, inCombat: boolean, isTurn: boolean,
  economy: { windows: Record<"action" | "bonus" | "reaction", WindowView & { tracked: boolean }>, attacksLeft: number, movement?: MovementView,
    /** midi's open Multiattack (M21b): activities allowed next and used */
    multiattack?: { attacksLeft: number | null, made: number, complete: boolean, allowed: string[], used: string[] } },
  activities: CellView[],
  genericActions: { self: OfferView[], target: OfferView[], targetUuid?: string },
  pending: number
}
/** midi's hands (M27): each set's main and off hand (item ids), the set in hand, weapons thrown and not picked up */
export interface HandsView { sets: [string | null, string | null][], active: number, thrown?: string[] }
export interface RequestViewLite { id: string, pending: boolean, spec: { kind: string, userId?: string, actorUuid?: string } }

type Ref = TokenDocument.Implementation | Actor.Implementation | string;

export interface MidiApi {
  economy: {
    ledger(ref: Ref): Record<"action" | "bonus" | "reaction", WindowView> & Record<string, WindowView>;
    /** The budget kinds (midi's three, then registered ones); given an actor, whether each is tracked for it */
    kinds(ref?: Ref): KindView[];
    movement(ref: Ref): MovementView | undefined;
  };
  turnModel: {
    get(ref: Ref): Promise<TurnModelView | undefined>;
    peek(ref: Ref): TurnModelView | undefined;
  };
  genericActions: {
    available(subject: Ref, target?: TokenDocument.Implementation): OfferView[];
    run(id: string, subject: Ref, target?: TokenDocument.Implementation, options?: object): Promise<{ done: boolean, reason?: string }>;
  };
  requests: { held(): RequestViewLite[] };
  /** Click to attack: an attack primed waits for a click on its target */
  attack: { enabled(): boolean, prime(activity: object, options?: { attackMode?: string }): boolean };
  hud: {
    register(id: string, provider: {
      role?: "combat" | "party" | "turnOrder", label: string, show(token: TokenDocument.Implementation | undefined): void | Promise<void>, hide?(): void | Promise<void>,
      settings?: { tabs: { id: string, label: string, icon?: string, keys: string[], roles?: ("combat" | "party" | "turnOrder")[], tools?: { label: string, hint?: string, icon?: string, button?: string, open(): void, gmOnly?: boolean }[] }[] },
      credit?: string
    }): () => void;
    switcher(anchor: HTMLElement): void;
  };
  tokenFor(ref: Ref): TokenDocument.Implementation | undefined;
  /** The name this user is shown for a token (midi's name rules: Hide NPC names, Anonymous) */
  getTokenPlayerName?(token: TokenDocument.Implementation, checkGM?: boolean): string | undefined;
  /** midi's hands (midi-next): the weapon sets midi's hub and Argon show */
  hands?: {
    get(actor: Actor.Implementation): HandsView;
    save(actor: Actor.Implementation, hands: HandsView): Promise<void>;
    switch(token: TokenDocument.Implementation, index: number): Promise<{ done: boolean, reason?: string }>;
  };
}

export function midi(): MidiApi | undefined {
  if (typeof game === "undefined" || !game.modules?.get("midi-qol")?.active) return undefined;
  return (globalThis as unknown as { MidiQOL?: MidiApi }).MidiQOL;
}
