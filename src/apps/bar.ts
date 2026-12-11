/**
 * The bar: a BG3-style bottom HUD.
 *
 *   [d20] (portrait) [weapons] | filters above | container grid + red bars | [lock + −] (End turn)
 *                              | tabs below    |
 *
 * DOM component in #ui-bottom. Every action goes through the system: `activity.use()` / `item.use()`
 * (where the engine hooks in), `combat.nextTurn()`, `actor.shortRest()`… The layout (cells, widths, rows,
 * weapon sets) is an actor flag, changed by drag and drop.
 */
import { saveToMidi, switchWithMidi, usesMidiHands, weaponsFromMidi } from "../adapter/midi-hands.js";
import { Portrait } from "./portrait.js";
import { pipHtml, extraPips } from "./pip.js";
import { D20Panel } from "./d20.js";
import { shortTooltip, fullTooltip } from "./tooltip.js";
import {
  CONTAINERS, TABS, tabContainer, isMove, normalize, columnsOf, place, remove, move, populate, populateTab, retab, cleanup, withdrawRefs, VERSION,
  resize, setRows, setWeapon, setActiveWeapons, seedWeapons, restoreLost, placeWeapon, cycleWeaponSet, weaponColumn, activeWeaponRefs
} from "../core/layout.js";
import type { Layout } from "../core/layout.js";
import { roman, matchesFilter } from "../core/cells.js";
import { rememberedTab, rememberTab } from "../core/bar-tab.js";
import {
  refOf, resolveRef, validRefs, existingMacros, inactiveRefs, autoEntries, tabRefs, classLabel, slotsOf, hasCantrips, classResources,
  cellView, weaponsOf, equipWeaponSet, enchantmentsOf, tabOf, offhandMode, isTwoHanded
} from "../adapter/items.js";
import { iconEffectsOf, adjustHP } from "../adapter/actor.js";
import { planOf } from "../core/hp-adjust.js";
import { layoutHost, readLayout, writeLayout, type LayoutHost } from "../adapter/forms.js";
import { matcherFor, equipActive } from "../adapter/weapon-return.js";
import { viewedCombat, nameFor } from "../adapter/combat.js";
import { combatantOf, currentActor } from "../adapter/party.js";
import { budgetOf, movementOf, multiattackOf, lightOf, carriedLightOf, toggleLight, sneakingOf, toggleSneak, climbOf, climbEntriesOf, issuesOf, weaponIssuesOf, nonLethalOf, setNonLethalOf, ammoOf, setAmmoOf, withoutDasAvailable, useWithoutDas, correctionAvailable, openCorrection, useFromBar, hudSwitcher } from "../adapter/engine.js";
import { climbButtonShown, ringTooltip } from "../core/climb.js";
import { WeaponSetsConfig } from "./weapon-sets.js";
import { MODULE_ID, loc, setting, hudChosen } from "../shared.js";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/** Keys for the Custom tab's first 12 cells (BG3: 1 – 0, -, =). */
export const CUSTOM_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "="];

/** Weapon set rotation animation length (same as the CSS, `ddu-weapons-spin`). */
const WEAPON_SPIN_MS = 280;

/** What a render works from: the combat, the shown actor's combatant and turn, budget, slots, multiattack */
type BarContext = {
  combat: ReturnType<typeof viewedCombat>, combatant: ReturnType<typeof combatantOf>, inCombat: boolean, myTurn: boolean,
  budget: ReturnType<typeof budgetOf>, slots: ReturnType<typeof slotsOf>, multi: ReturnType<typeof multiattackOf>
};
/** A drag in progress: a grid cell or a weapon slot */
type BarDrag = { kind: "cell" | "weapon", container?: string, index?: number, set?: number, hand?: number, ref?: string };

/**
 * The bar: a frameless ApplicationV2 (like core's Hotbar) at the top of #ui-bottom. Rendering builds its content
 * (_renderHTML); its own pointer, drag and key listeners are attached once (_onFirstRender).
 */
/** The bar's render options: keepLayout keeps the layout in memory (a gesture's write is on its way) */
interface BarRenderOptions extends foundry.applications.api.ApplicationV2.RenderOptions {
  keepLayout?: boolean;
}

export class Bar extends foundry.applications.api.ApplicationV2<
  foundry.applications.api.ApplicationV2.RenderContext, foundry.applications.api.ApplicationV2.Configuration, BarRenderOptions> {
  static DEFAULT_OPTIONS = {
    id: "ddu-bar",
    tag: "section",
    classes: ["ddu-bar"],
    window: { frame: false, positioned: false }
  };

  declare actor: Actor.Implementation | null;
  declare portrait: Portrait | null;
  declare tab: string;
  declare filter: string | { level: number } | null;
  declare layout: Layout | null;
  declare drag: BarDrag | null;
  declare dropped: boolean;
  declare d20: D20Panel;
  declare menu: foundry.applications.ux.ContextMenu<false> | undefined;
  /** The actor that holds the layout (a polymorphed creature's original), with its form key */
  declare host: ReturnType<typeof layoutHost> | null;
  /** A layout write is on its way */
  declare pending: boolean;
  declare hpDraft: string | null | undefined;
  declare ctx: BarContext;
  declare gridRows: number | undefined;
  declare hoverCell: HTMLElement | null;
  declare popup: HTMLElement | null;
  declare popupRef: string | null | undefined;
  declare climbEntries: ReturnType<typeof climbEntriesOf> | undefined;
  declare weaponIssues: string | undefined;
  /** The weapon sets' turn animation in progress: its direction and start */
  declare weaponSpin: { dir: "next" | "prev" | "jump", at: number } | null | undefined;

  constructor(options = {}) {
    super(options);
    this.actor = null;
    this.portrait = null;
    this.tab = "default";
    this.filter = null;
    this.layout = null;
    this.drag = null;          // { kind: "cell"|"weapon", container, index, set, hand, ref }
    this.dropped = false;
    this.d20 = new D20Panel(this);
  }

  /** First in #ui-bottom, above core's hotbar */
  async _insertElement(element) {
    const host = document.getElementById("ui-bottom") ?? document.getElementById("interface") ?? document.body;
    host.prepend(element);
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.#listen();
    this.menu ??= this.#contextMenu();
  }

  scheduleRender = foundry.utils.debounce(() => this.render(), 40);

  /* -------------------------------------------- */
  /*  Data                                        */
  /* -------------------------------------------- */

  /** The shown actor: the controlled token (if owned, or GM), else the user's character. */
  #pickActor() {
    const actor = currentActor();
    if ( !actor ) return null;
    if ( !(game.user.isGM || actor.testUserPermission(game.user, "OBSERVER")) ) return null;
    if ( !["character", "npc"].includes(actor.type) ) return null;
    return actor;
  }

  /** Can act and rearrange: owner of the shown actor and of the one holding the layout. */
  get canEdit() {
    return !!this.actor?.isOwner && (this.host?.host?.isOwner ?? true);
  }

  get locked() {
    return !!this.layout?.locked || (!game.user.isGM && setting("barLockPlayers"));
  }

  /**
   * Can change the icon layout: not locked, not read-only. The lock freezes dragging, dropping, removing and the
   * red bars. Using cells, switching weapon sets and the row count stay free.
   */
  get canArrange() {
    return this.canEdit && !this.locked;
  }

  /**
   * Reads the layout, drops what no longer exists, places new entries; saves if needed. A transformed actor has
   * one per form, stored on the original actor (adapter/forms.mjs).
   */
  #loadLayout(actor) {
    let layout = normalize(readLayout(this.host!));
    let dirty = false;
    const c = cleanup(layout, validRefs(actor), { macros: existingMacros() });
    if ( c.changed ) { layout = c.layout; dirty = true; }
    // A returned weapon (picked up, under a new id) retakes the slot it left; equipped if its set is held
    // (adapter/weapon-return.mjs). The active GM also does this when the item arrives, even without the bar open.
    const back = restoreLost(layout, validRefs(actor), matcherFor(actor, layout));
    if ( back.changed ) {
      layout = back.layout;
      dirty = true;
      if ( this.canEdit && back.restored.length ) equipActive(actor, layout, back.restored);
    }
    if ( layout.v < VERSION ) { layout = withdrawRefs(layout, inactiveRefs(actor)); dirty = true; }
    const p = populate(layout, autoEntries(actor));
    if ( p.changed ) { layout = p.layout; dirty = true; }
    // An item whose classification changed tab moves there (populateTab then places it).
    const moved = retab(layout, ref => { const item = actor.items.get(ref.split(".")[1]); return item ? tabOf(item) : null; });
    if ( moved.changed ) { layout = moved.layout; dirty = true; }
    for ( const tab of TABS ) {
      const t = populateTab(layout, tab, tabRefs(actor, tab));
      if ( t.changed ) { layout = t.layout; dirty = true; }
    }
    const w = seedWeapons(layout, weaponsOf(actor));
    if ( w.changed ) { layout = w.layout; dirty = true; }
    // With midi-next: the weapon sets are midi's hands (before any write: the layout written is the one kept, or the
    // bar waits for its write for ever and stops re-reading)
    const hands = weaponsFromMidi(actor);
    if ( hands ) layout = { ...layout, weapons: { ...layout.weapons, sets: hands.sets, active: hands.active } };
    if ( dirty && this.canEdit ) this.#save(layout);
    return layout;
  }

  /**
   * Debounced layout write. Until it has gone out and come back, the local layout is authoritative: otherwise an
   * earlier write's `updateActor` would re-read an older flag and undo the last gesture (lock, row and red bar
   * reverted).
   */
  #save(layout) {
    this.pending = true;
    this.#flush(this.host!, layout);
  }

  #flush = foundry.utils.debounce(async (host: LayoutHost, layout: Layout) => {
    try {
      await writeLayout(host, layout);
    } finally {
      if ( this.layout === layout ) this.pending = false;
    }
  }, 250);

  /** Changes the layout: shown at once, written debounced. */
  #update(layout) {
    if ( !this.canEdit || layout === this.layout ) return;
    this.layout = layout;
    this.#save(layout);
    this.render({ keepLayout: true });
  }

  #context() {
    const actor = this.actor;
    const combat = viewedCombat();
    const combatant = combatantOf(actor, combat);
    const inCombat = !!(combat?.started && combatant);
    const myTurn = inCombat && combat.combatant?.id === combatant.id;
    return {
      combat, combatant, inCombat, myTurn,
      budget: inCombat ? budgetOf(combatant) : null,
      slots: slotsOf(actor),
      multi: inCombat ? multiattackOf(actor) : null
    };
  }

  /* -------------------------------------------- */
  /*  Rendering                                   */
  /* -------------------------------------------- */

  /** The content for the shown actor (none: hidden); `options.keepLayout` keeps the layout in memory */
  async _renderHTML(context, options) {
    let keepLayout = !!options.keepLayout;
    const actor = hudChosen("combat") ? this.#pickActor() : null;
    if ( actor !== this.actor ) {
      this.portrait?.destroy();
      this.portrait = null;
      this.filter = null;
      this.pending = false;
      this.d20.close();
      // Computed once per shown actor: an item picked up in beast form must not change the key.
      this.host = actor ? layoutHost(actor) : null;
      // The tab remembered for this character on this client (the filter resets).
      this.tab = this.#restoreTab();
    } else if ( this.pending ) keepLayout = true;   // a write is on its way: keep the last gesture
    // The HP popup survives a render of the same actor (its HP changes while typing): reopened afterwards, input kept.
    const hpDraft = (actor && (actor === this.actor) && (this.popupRef === "hp"))
      ? (this.popup?.querySelector<HTMLInputElement>(".ddu-bar__hpinput")?.value ?? "") : null;
    this.actor = actor;
    this.element.hidden = !actor;
    this.#closePopup();
    this.hpDraft = hpDraft;
    if ( !actor ) return [];
    if ( !keepLayout || !this.layout ) this.layout = this.#loadLayout(actor);
    const ctx = this.#context();
    this.ctx = ctx;

    // Collapsed, only the expand button remains. Actor and layout stay loaded so keys 1 – 0 and the gamepad
    // (`pages()`, `use()`) still work. Collapsed, `#views` is empty, so `refreshPosition` comes back through here.
    const collapsed = !!setting("barCollapsed");
    this.element.classList.toggle("ddu-bar--collapsed", collapsed);
    // On the turn of a character this user plays, the bar does not fade.
    this.element.classList.toggle("ddu-bar--turn", ctx.myTurn && this.canEdit);
    if ( collapsed ) {
      this.d20.close();
      this.#views = new Map();
      return [this.#collapseToggle()];
    }

    this.portrait ??= new Portrait({ actor, shape: "round", policy: "exact" });
    this.portrait.refresh({ flash: false });

    this.element.classList.toggle("ddu-bar--locked", this.locked);
    this.element.classList.toggle("ddu-bar--readonly", !this.canEdit);
    this.#views = new Map();
    // The Rest / End turn circle centres on the grid's height, which depends on the rows shown (CSS, `.ddu-bar__end`).
    this.element.style.setProperty("--ddu-grid-rows", String(this.gridRows ?? this.layout!.rows));
    return [this.#left(), this.#center(ctx), this.#rowControls(), this.#endButton(ctx)];
  }

  _replaceHTML(result, content) {
    content.replaceChildren(...result);
    // The d20 panel lives in the bar's element: kept open across the bar's redraws
    if ( this.d20?.rendered ) content.append(this.d20.element);
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    if ( this.hpDraft !== null && this.hpDraft !== undefined ) this.#reopenHPPopup(this.hpDraft);
    this.hpDraft = null;
    if ( this.actor && !setting("barCollapsed") ) WeaponSetsConfig.refresh(this);   // the weapon sets window follows the bar
    this.centre();
  }

  /**
   * Centred on the space left free at the bottom of the screen, never under the interface beside it: from the right of
   * what sits level with the bar on the left (the players list, the scene controls) to the right column (the sidebar,
   * or the chat input alone when the chat log is collapsed). Its width is kept to that space.
   */
  centre() {
    const el = this.element;
    if ( !el?.isConnected || el.hidden ) return;
    const margin = 16;
    el.style.left = "0px";
    el.style.maxWidth = "";
    const box = el.getBoundingClientRect();
    const level = (r: DOMRect) => r.width > 0 && r.bottom > box.top && r.top < box.bottom;
    let left = 0;
    for ( const id of ["players", "scene-controls"] ) {
      const r = document.getElementById(id)?.getBoundingClientRect();
      if ( r && level(r) ) left = Math.max(left, r.right);
    }
    const right = document.getElementById("ui-right")?.getBoundingClientRect().left ?? window.innerWidth;
    const width = Math.max(0, right - left - 2 * margin);
    el.style.maxWidth = `${width}px`;
    const now = el.getBoundingClientRect();
    el.style.left = `${Math.round(left + margin + width / 2 - (now.left + now.width / 2))}px`;
  }

  /** Collapsed, only this button replaces the bar (to expand it). Expanded, it heads `#rowControls`. */
  #collapseToggle() {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ddu-bar__collapse";
    button.dataset.action = "collapse";
    button.dataset.tooltip = loc("Bar.Expand");
    button.innerHTML = `<i class="fa-solid fa-chevron-up"></i>`;
    return button;
  }

  /** Collapses or expands the bar (client setting). @returns {boolean} false if no bar is shown. */
  toggleCollapsed() {
    if ( !this.actor || this.element.hidden ) return false;
    game.settings.set(MODULE_ID, "barCollapsed", !setting("barCollapsed"));
    return true;
  }

  /** The last render's cells: `container:index` → { container, index, view } (`refreshPosition`). */
  #views = new Map();

  /**
   * After a move, only what depends on position is recomputed: the cells' greying reasons (the engine's `issues`: entering
   * a Silence, an antimagic field, a cloud that forbids acting), the movement ring and the End turn buttons (climb,
   * stealth). Cell cost, ritual, slots and uses don't change with a step: they are reused from the last render. A cell is
   * rewritten only if its reasons changed. A full render cost ~45 ms with three rows (~1/3 for these reasons). Full render
   * if the shown actor changed.
   */
  refreshPosition() {
    const actor = hudChosen("combat") ? this.#pickActor() : null;
    if ( !actor || (actor !== this.actor) || !this.#views.size ) return this.render({ keepLayout: true });
    const ctx = this.#context();
    this.ctx = ctx;
    for ( const [key, entry] of this.#views ) {
      const activity = entry.view.primary;
      if ( !activity ) continue;
      const issues = issuesOf(activity) ?? [];
      if ( JSON.stringify(issues) === JSON.stringify(entry.view.issues ?? []) ) continue;
      const view = { ...entry.view, issues };
      this.#views.set(key, { ...entry, view });
      const el = this.element.querySelector<HTMLElement>(`.ddu-cell[data-container="${entry.container}"][data-index="${entry.index}"]`);
      if ( el ) el.outerHTML = this.#cell(entry.container, entry.index, view);
    }
    this.element.classList.toggle("ddu-bar--turn", ctx.myTurn && this.canEdit);
    this.element.querySelector<HTMLElement>(".ddu-bar__end")?.replaceWith(this.#endButton(ctx));
    // The held weapons' reasons changed: redraw the weapon sets (not during a drag)
    const weaponIssues = JSON.stringify([0, 1].map(h => weaponIssuesOf(this.#weaponInHand(h))));
    if ( (weaponIssues !== this.weaponIssues) && !this.drag ) {
      this.weaponIssues = weaponIssues;
      this.element.querySelector<HTMLElement>(".ddu-bar__weapons")?.replaceWith(this.#weapons());
    }
  }

  #left() {
    const box = document.createElement("div");
    box.className = "ddu-bar__left";

    const d20 = document.createElement("button");
    d20.type = "button";
    d20.className = "ddu-bar__d20 ddu-frame ddu-frame--d20";
    d20.dataset.action = "d20";
    d20.dataset.tooltip = loc("Bar.Checks");
    d20.innerHTML = '<i class="fa-solid fa-dice-d20"></i>';

    const portraitBox = document.createElement("div");
    portraitBox.className = "ddu-bar__portrait";
    portraitBox.dataset.action = "portrait";
    portraitBox.append(this.portrait!.element);
    // @ts-expect-error no dnd5e types
    const ac = this.actor!.system.attributes?.ac?.value;
    // @ts-expect-error no dnd5e types
    const speed = this.actor!.system.attributes?.movement?.walk;
    portraitBox.dataset.tooltip = [this.actor!.name, this.host?.key ? loc("Bar.Form", { name: this.host.form }) : null,
      ac ? `${loc("Bar.AC")} ${ac}` : null,
      speed ? `${loc("Bar.Speed")} ${speed}` : null].filter(Boolean).join(" · ")
      // @ts-expect-error no dnd5e types
      + (this.actor!.isOwner && this.actor!.system.attributes?.hp ? `<br>${loc("Bar.HP.Hint")}` : "");

    const conc = this.#concentration();
    if ( conc ) portraitBox.append(conc);
    const light = document.createElement("div");
    light.className = "ddu-bar__light ddu-frame ddu-frame--light";
    portraitBox.append(light);
    this.#fillLight(light);
    if ( game.user.isGM ) portraitBox.append(...this.#gmButtons());

    box.append(d20, portraitBox, this.#weapons());
    return box;
  }

  /** GM buttons around the portrait: heal (HP to max) top left, kill (0 HP) bottom right. */
  #gmButtons() {
    return [["gmHeal", "heal", "fa-heart-pulse", "Bar.GMHeal"], ["gmKill", "kill", "fa-skull", "Bar.GMKill"]]
      .map(([action, kind, icon, key]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `ddu-bar__gm ddu-bar__gm--${kind} ddu-frame ddu-frame--gm`;
        button.dataset.action = action;
        button.dataset.tooltip = loc(key);
        button.setAttribute("aria-label", loc(key));
        button.innerHTML = `<i class="fa-solid ${icon}"></i>`;
        return button;
      });
  }

  /**
   * Writes HP by a plain update: the engine reacts to the HP change (its runtime/death.mjs: at 0, Dead or Unconscious
   * depending on the creature; above, it removes its Dead and Stable statuses), as the system does (`updateDowned`).
   * Effective max HP = max + temp max (dnd5e data/actor/templates/attributes.mjs:468).
   */
  #setHP(full) {
    // @ts-expect-error no dnd5e types
    const hp = this.actor?.system.attributes?.hp;
    if ( !game.user.isGM || !hp ) return;
    const value = full ? Math.max(0, hp.effectiveMax ?? hp.max ?? 0) : 0;
    if ( hp.value === value ) return;
    // @ts-expect-error no dnd5e types
    return this.actor!.update({ "system.attributes.hp.value": value });
  }

  /**
   * HP popup, opened by right-clicking the portrait's HP. A field ("7", "-7", "+5") and three buttons: Damage, Heal, Temp
   * HP. Enter applies (the sign decides; unsigned is damage), Escape closes. Actor owners only (GM for all, a player for
   * their character); the rules go through dnd5e (adapter/actor `adjustHP`).
   */
  #openHPPopup(anchor) {
    // @ts-expect-error no dnd5e types
    if ( !this.actor?.isOwner || !this.actor!.system.attributes?.hp ) return;
    if ( this.popup && (this.popupRef === "hp") ) return this.#closePopup();
    const button = (kind, icon) => `<button type="button" data-action="hpApply" data-kind="${kind}"
      data-tooltip="${esc(loc(`Bar.HP.${kind}Tip`))}"><i class="fa-solid ${icon}"></i> ${esc(loc(`Bar.HP.${kind}`))}</button>`;
    this.#openPopup(anchor, `<input type="text" class="ddu-bar__hpinput" inputmode="numeric" autocomplete="off"
      placeholder="${esc(loc("Bar.HP.Placeholder"))}" aria-label="${esc(loc("Bar.HP.Amount"))}">`
      + button("damage", "fa-burst") + button("heal", "fa-heart") + button("temp", "fa-shield-heart"), "ddu-bar__hppop");
    this.popupRef = "hp";
    const input = this.popup!.querySelector<HTMLInputElement>("input")!;
    // Enter and Escape are listened for on the field only (the bar never listens for these keys elsewhere).
    input.addEventListener("keydown", event => {
      if ( event.key === "Enter" ) {
        event.preventDefault();
        this.#applyHP(null);
      }
      else if ( event.key === "Escape" ) {
        event.preventDefault();
        event.stopPropagation();
        this.#closePopup();
      }
    });
    input.focus();
  }

  /** Reopens the HP popup after a render with the pending input (nothing if another popup opened meanwhile). */
  #reopenHPPopup(draft) {
    const anchor = this.element.querySelector<HTMLElement>(".ddu-bar__portrait .ddu-portrait__hp");
    if ( this.popup || !anchor || anchor.hidden ) return;
    this.#openHPPopup(anchor);
    // the popup #openHPPopup just opened (the check above narrowed this.popup to null)
    const input = (this.popup as HTMLElement | null)?.querySelector<HTMLInputElement>(".ddu-bar__hpinput");
    if ( input ) input.value = draft;
  }

  /** Applies the HP popup's input (`kind`: the button clicked, null for Enter). Invalid input shakes the field. */
  async #applyHP(kind) {
    const input = this.popup?.querySelector<HTMLInputElement>(".ddu-bar__hpinput");
    if ( !input ) return;
    const plan = planOf(input.value, kind);
    if ( !plan ) {
      input.classList.remove("ddu-bar__hpinput--bad");
      void input.offsetWidth;
      input.classList.add("ddu-bar__hpinput--bad");
      return input.focus();
    }
    const actor = this.actor;
    this.#closePopup();
    return adjustHP(actor, plan);
  }

  /** The bar actor's token on the scene: the controlled one if any, else the first. */
  #token() {
    const controlled = canvas.tokens?.controlled.find(t => t.actor === this.actor);
    return controlled ?? this.actor?.getActiveTokens?.(false, false)?.[0] ?? null;
  }

  /**
   * Light level indicator (sun, half moon, moon): computed and tooltipped by the engine (adapter/engine `lightOf`), shown
   * if the engine is present and its client "Light indicator" setting is on.
   */
  #fillLight(el) {
    const state = lightOf(this.#token());
    el.hidden = !(state?.enabled);
    if ( !state?.enabled ) return;
    if ( el.dataset.key !== state.key ) {
      el.dataset.key = state.key;
      el.innerHTML = `<i class="fa-solid ${state.icon}"></i>`;
    }
    el.dataset.tooltipHtml = state.tooltip;
    el.dataset.tooltipDirection = "UP";
    el.setAttribute("aria-label", state.name);
  }

  /** Recomputes only the light indicator (lighting changes often: no full redraw). */
  refreshLight = foundry.utils.debounce(() => {
    const el = this.element.querySelector<HTMLElement>(".ddu-bar__light");
    if ( el && this.actor ) this.#fillLight(el);
  }, 150);

  #concentration() {
    // @ts-expect-error no dnd5e types
    const effect = [...(this.actor!.concentration?.effects ?? [])][0];
    if ( !effect ) return null;
    const itemData = effect.getFlag?.("dnd5e", "item");
    const item = itemData?.id ? this.actor!.items.get(itemData.id) : null;
    const el = document.createElement("div");
    el.className = "ddu-bar__concentration ddu-frame ddu-frame--concentration";
    el.dataset.tooltip = loc("Bar.Concentration", { name: item?.name ?? effect.name });
    el.innerHTML = `<img src="${esc(item?.img ?? effect.img)}" alt="">`
      + (this.canEdit ? `<button type="button" data-action="endConcentration" aria-label="${esc(loc("Bar.EndConcentration"))}">`
        + '<i class="fa-solid fa-xmark"></i></button>' : "");
    return el;
  }

  #weapons() {
    const { sets, active } = this.layout!.weapons;
    const count = this.#weaponSetCount();
    const box = document.createElement("div");
    box.className = "ddu-bar__weapons";
    // The set-change rotation animation; a redraw while it plays (the equipping that follows) resumes it where it was
    // (negative delay) instead of cutting it.
    const spin = this.weaponSpin;
    const elapsed = spin ? Date.now() - spin.at : Infinity;
    if ( spin && (elapsed < WEAPON_SPIN_MS) ) {
      box.classList.add(`ddu-weapons--spin-${spin.dir}`);
      box.style.setProperty("--ddu-spin-delay", `-${elapsed}ms`);
    } else this.weaponSpin = null;
    // Behind a two-handed weapon the off hand is greyed and accepts nothing.
    const slot = (set, hand, big) => {
      const ref = sets[set]?.[hand] ?? null;
      const item = resolveRef(this.actor, ref)?.item;
      const mainItem = resolveRef(this.actor, sets[set]?.[0])?.item;
      const blocked = !item && (hand === 1) && isTwoHanded(mainItem);
      const ghost = blocked ? mainItem : null;
      const img = item?.img ?? ghost?.img;
      const enchant = enchantmentsOf(item);
      // midi's reasons it can't attack now (the action spent, a two-handed weapon with a shield): greyed, the reason shown
      const issues = (big && item) ? weaponIssuesOf(item) : [];
      const named = item ? (enchant.length ? `${item.name} — ${loc("Bar.Enchanted", { names: enchant.join(", ") })}` : item.name) : "";
      const tip = item ? (issues.length ? `${named} — ${issues.join("; ")}` : named)
        : blocked ? loc("Bar.TwoHandedOff", { name: mainItem.name })
        : loc(hand ? "Bar.OffHand" : "Bar.MainHand");
      const classes = ["ddu-weapon", big ? "ddu-weapon--big" : "ddu-weapon--small", ghost ? "ddu-weapon--ghost" : "",
        blocked ? "ddu-weapon--blocked" : "", issues.length ? "ddu-weapon--disabled" : ""].filter(Boolean).join(" ");
      return `<div class="${classes}"
        data-weapon-set="${set}" data-weapon-hand="${hand}" ${big && !blocked ? 'data-action="useWeapon"' : ""}
        ${item && this.canArrange ? 'draggable="true"' : ""} data-tooltip="${esc(tip)}">
        ${img ? `<img src="${esc(img)}" alt="" draggable="false">` : ""}${enchant.length ? '<span class="ddu-enchant"></span>' : ""}${big ? this.#ammoBadge(item, hand) : ""}</div>`;
    };
    // The non-lethal toggle (engine), at the corner of the held weapons, as in Baldur's Gate 3.
    const nonLethal = nonLethalOf(this.actor);
    const knock = (nonLethal === null) ? "" : `<button type="button" class="ddu-nonlethal${nonLethal ? " ddu-on" : ""}" data-action="nonLethal"
      ${this.canEdit ? "" : "disabled"} data-tooltip="${esc(loc(nonLethal ? "Bar.NonLethalOn" : "Bar.NonLethalOff"))}"><i class="fa-solid fa-hand-fist"></i></button>`;
    // The active set is the big slots; the next set small above, the previous small below (with two sets, nothing below);
    // the arrows on the right cycle: ▲ brings the set above, ▼ the one below. No frame around the whole.
    const column = weaponColumn(active, count);
    const small = (s, role) => (s === null) ? `<div class="ddu-weapons__set ddu-weapons__set--${role} ddu-weapons__set--empty"></div>`
      : `<div class="ddu-weapons__set ddu-weapons__set--${role}"
          data-action="switchWeapons" data-weapon-set="${s}" data-tooltip="${esc(loc("Bar.WeaponSet", { n: s + 1 }))}">
          ${slot(s, 0, false)}${slot(s, 1, false)}</div>`;
    const arrow = (action, icon, key) => `<button type="button" class="ddu-weapons__arrow" data-action="${action}"
      ${this.canEdit ? "" : "disabled"} data-tooltip="${esc(loc(key))}"><i class="fa-solid ${icon}"></i></button>`;
    box.innerHTML = `<div class="ddu-weapons__slots">${small(column.next, "next")}`
      + `<div class="ddu-weapons__active ddu-frame ddu-frame--weapons">${slot(active, 0, true)}${slot(active, 1, true)}${knock}</div>`
      + `${small(column.prev, "prev")}</div>`
      + `<div class="ddu-weapons__arrows">${arrow("nextWeapons", "fa-caret-up", "Bar.NextWeapons")}`
      + `${arrow("prevWeapons", "fa-caret-down", "Bar.PrevWeapons")}`
      + `<button type="button" class="ddu-weapons__config" data-action="weaponConfig"
          data-tooltip="${esc(loc("Bar.WeaponConfig"))}"><i class="fa-solid fa-gear"></i></button></div>`;
    return box;
  }

  /**
   * The round ammunition badge at the corner of a weapon that fires it (bow, crossbow, sling): the icon and count of the
   * ammunition the engine will fire, greyed at 0; a click picks among those the creature carries, and ammunition dragged
   * from the sheet can be dropped on it. Nothing without an engine that publishes `api.ammo`.
   */
  #ammoBadge(item, hand) {
    const ammo = item ? ammoOf(item) : null;
    if ( !ammo ) return "";
    const current = ammo.options.find(o => o.id === ammo.current) ?? null;
    const quantity = current?.quantity ?? 0;
    const tip = current ? loc("Bar.Ammo", { name: current.name, quantity }) : loc("Bar.AmmoNone");
    return `<button type="button" class="ddu-ammo${quantity ? "" : " ddu-ammo--empty"}" data-action="ammo" data-weapon-hand="${hand}"
      draggable="false" ${this.canEdit ? "" : "disabled"} data-tooltip="${esc(tip)}">
      ${current?.img ? `<img src="${esc(current.img)}" alt="" draggable="false">` : '<i class="fa-solid fa-bullseye"></i>'}
      <span class="ddu-ammo__qty">${quantity}</span></button>`;
  }

  /** The active set's weapon held in this hand. */
  #weaponInHand(hand) {
    const { sets, active } = this.layout!.weapons;
    return resolveRef(this.actor, sets[active]?.[Number(hand)])?.item ?? null;
  }

  /** The weapon's ammunition popup, above its badge. */
  #openAmmoMenu(button) {
    const item = this.#weaponInHand(button.dataset.weaponHand);
    const ammo = item ? ammoOf(item) : null;
    if ( !ammo ) return;
    if ( !ammo.options.length ) return ui.notifications.warn(loc("Bar.AmmoNone"));
    this.#openPopup(button, ammo.options.map(o => `<button type="button" data-action="ammoPick" data-ammo-id="${esc(o.id)}"
        class="${o.id === ammo.current ? "ddu-on" : ""}" ${o.quantity > 0 ? "" : "disabled"}>
        ${o.img ? `<img src="${esc(o.img)}" alt="" draggable="false">` : ""}<span>${esc(o.name)}</span>
        <span class="ddu-ammo__count">× ${o.quantity}</span></button>`).join(""), "ddu-bar__ammomenu");
    this.popupRef = button.dataset.weaponHand;
  }

  #center(ctx) {
    const box = document.createElement("div");
    box.className = "ddu-bar__center";
    const top = document.createElement("div");
    top.className = "ddu-bar__top";
    top.append(this.#filters(ctx), this.#effects());
    box.append(top, this.#grid(ctx), this.#tabs());
    return box;
  }

  #filters(ctx) {
    const box = document.createElement("div");
    box.className = "ddu-bar__filters ddu-frame ddu-frame--filters";
    const f = this.filter;
    const budget = ctx.budget;
    const pip = (kind, on?) => `<button type="button" class="ddu-filter${f === kind ? " ddu-filter--on" : ""}"
      data-action="filter" data-filter="${kind}" data-tooltip="${esc(loc(`Bar.Filter.${kind}`))}">
      ${pipHtml(kind, { spent: on === false })}</button>`;
    let html = pip("action", budget ? budget.action : undefined)
      + pip("bonus", budget ? budget.bonus : undefined)
      + pip("reaction", budget ? budget.reaction : undefined)
      + (budget?.extra?.length ? `<span class="ddu-budget">${extraPips(budget.extra)}</span>` : "");
    for ( const s of ctx.slots ) {
      const on = typeof f === "object" && f?.level === s.level && !s.pact;
      html += `<button type="button" class="ddu-filter ddu-filter--slot${on ? " ddu-filter--on" : ""}${s.pact ? " ddu-filter--pact" : ""}"
        data-action="filter" data-filter="level" data-level="${s.level}" data-slot="${s.key}"
        data-tooltip="${esc(loc(s.pact ? "Bar.Filter.pact" : "Bar.Filter.level", { level: s.level, value: s.value, max: s.max }))}">
        <span class="ddu-filter__level">${s.pact ? "P" : roman(s.level)}</span>
        <span class="ddu-slots">${Array.from({ length: s.max }, (_, i) =>
          `<span class="ddu-slot${i < s.value ? " ddu-slot--on" : ""}"></span>`).join("")}</span></button>`;
    }
    if ( hasCantrips(this.actor) ) html += pip("cantrip");
    for ( const r of classResources(this.actor).slice(0, 4) ) {
      const shown = Math.min(r.max, 10);
      html += `<div class="ddu-resource" data-tooltip="${esc(`${r.item.name} ${r.value}/${r.max}`)}">
        <img src="${esc(r.item.img)}" alt="">${r.max > 10 ? `<span class="ddu-resource__count">${r.value}</span>`
          : `<span class="ddu-slots">${Array.from({ length: shown }, (_, i) =>
            `<span class="ddu-slot ddu-slot--resource${i < r.value ? " ddu-slot--on" : ""}"></span>`).join("")}</span>`}</div>`;
    }
    box.innerHTML = html;
    return box;
  }

  #effects() {
    const box = document.createElement("div");
    box.className = "ddu-bar__effects ddu-frame ddu-frame--effects";
    const effects = iconEffectsOf(this.actor);
    const none = game.i18n.localize("COMMON.None");
    box.innerHTML = effects.slice(0, 8).map(e => {
      const d = e.duration?.label && e.duration.label !== none ? ` (${e.duration.label})` : "";
      return `<img class="ddu-bar__effect" src="${esc(e.img)}" alt="" data-effect-id="${e.id}"
        data-effect-parent="${esc(e.parent?.uuid ?? "")}"
        data-tooltip="${esc(`${e.name}${d}${this.canEdit ? ` — ${loc("Bar.RemoveEffect")}` : ""}`)}">`;
    }).join("") + (effects.length > 8 ? `<span class="ddu-bar__more">+${effects.length - 8}</span>` : "");
    box.hidden = !effects.length;
    return box;
  }

  #grid(ctx) {
    const grid = document.createElement("div");
    grid.className = "ddu-bar__grid";
    grid.style.setProperty("--ddu-rows", String(this.layout!.rows));
    this.gridRows = this.layout!.rows;
    if ( this.tab === "default" ) {
      CONTAINERS.forEach((c, i) => {
        if ( i > 0 ) {
          const sep = document.createElement("div");
          sep.className = "ddu-bar__separator";
          sep.dataset.left = CONTAINERS[i - 1];
          sep.dataset.right = c;
          sep.dataset.tooltip = loc("Bar.Separator");
          grid.append(sep);
        }
        grid.append(this.#container(c, this.layout!.cells[c], columnsOf(this.layout, c), ctx, this.layout!.rows));
      });
    } else {
      // Custom and the tabs: full width; a tab grows with its contents, always keeping a free cell at the end
      // to drop into.
      const key = this.tab === "custom" ? "custom" : tabContainer(this.tab);
      const refs = this.layout!.cells[key] ?? [];
      const cols = columnsOf(this.layout, key);
      let last = refs.length - 1;
      while ( last >= 0 && !refs[last] ) last--;
      const rows = Math.max(this.layout!.rows, Math.ceil((last + 2) / cols));
      grid.style.setProperty("--ddu-rows", String(Math.min(rows, 4)));
      this.gridRows = Math.min(rows, 4);
      grid.classList.toggle("ddu-bar__grid--scroll", rows > 4);
      grid.append(this.#container(key, refs, cols, ctx, rows));
    }
    return grid;
  }

  /**
   * @param {string} container   Container name ("common", "custom", "tab_class"…).
   * @param {(string|null)[]} refs
   * @param {number} cols
   */
  #container(container, refs, cols, ctx, rows) {
    // An integer row count, else the layout's (a caller once passed `true`: only one row shown).
    if ( !Number.isInteger(rows) || rows < 1 ) rows = this.layout!.rows;
    const box = document.createElement("div");
    box.className = "ddu-bar__container";
    box.dataset.container = container;
    box.style.setProperty("--ddu-cols", String(cols));
    const html: string[] = [];
    for ( let i = 0; i < cols * rows; i++ ) {
      const ref = refs[i] ?? null;
      const view = ref ? cellView(this.actor!, ref, ctx) : null;
      if ( view ) this.#views.set(`${container}:${i}`, { container, index: i, view });
      html.push(this.#cell(container, i, view));
    }
    box.innerHTML = html.join("");
    return box;
  }

  #cell(container, index, view) {
    const attrs = `data-container="${container}" data-index="${index}"`;
    if ( !view ) return `<div class="ddu-cell ddu-cell--empty" ${attrs}></div>`;
    const cls = ["ddu-cell"];
    if ( view.reasons.length || view.issues.length ) cls.push("ddu-cell--disabled");
    if ( view.multi ) cls.push(`ddu-cell--multi-${view.multi}`);
    if ( !matchesFilter(view, this.filter) ) cls.push("ddu-cell--dim");
    if ( view.cost === "bonus" || view.cost === "reaction" ) cls.push(`ddu-cell--${view.cost}`);
    if ( view.enchantments?.length ) cls.push("ddu-cell--enchanted");
    if ( view.light?.lit ) cls.push("ddu-cell--lit");
    const draggable = this.canArrange;
    const badges: string[] = [];
    if ( view.uses ) badges.push(`<span class="ddu-cell__uses">${view.uses.value}/${view.uses.max}</span>`);
    else if ( view.quantity !== null && view.quantity !== undefined && view.quantity !== 1 ) {
      badges.push(`<span class="ddu-cell__uses">${view.quantity}</span>`);
    }
    if ( view.spellLevel > 0 ) badges.push(`<span class="ddu-cell__level">${roman(view.spellLevel)}</span>`);
    if ( view.canUpcast ) badges.push('<span class="ddu-cell__upcast">+</span>');
    if ( view.concentration ) badges.push('<span class="ddu-cell__conc">C</span>');
    if ( view.enchantments?.length ) badges.push('<span class="ddu-enchant"></span>');
    if ( view.light?.lit ) badges.push('<span class="ddu-cell__flame"><i class="fa-solid fa-fire"></i></span>');
    const key = container === "custom" ? this.#keyLabel(index) : null;
    if ( key ) badges.push(`<span class="ddu-cell__key">${esc(key)}</span>`);
    return `<div class="${cls.join(" ")}" ${attrs} data-ref="${esc(view.ref)}" data-cost="${view.cost ?? ""}"
      data-level="${view.spellLevel ?? ""}" ${draggable ? 'draggable="true"' : ""}
      data-tooltip-html="${esc(shortTooltip(view))}" data-tooltip-direction="UP">
      <img src="${esc(view.img)}" alt="" draggable="false">${badges.join("")}</div>`;
  }

  /** Key shown on a Custom cell: the one actually bound in Foundry's controls. */
  #keyLabel(index) {
    if ( index >= CUSTOM_KEYS.length ) return null;
    const binding = game.keybindings.get(MODULE_ID, `customSlot${index + 1}`)?.[0];
    if ( !binding?.key ) return null;
    const key = binding.key.replace(/^Digit/, "").replace("Minus", "-").replace("Equal", "=").replace(/^Key/, "");
    const mods = (binding.modifiers ?? []).map(m => `${m}+`).join("");
    return `${mods}${key}`;
  }

  #tabs() {
    const box = document.createElement("div");
    box.className = "ddu-bar__tabs";
    const tab = (id, label) => `<button type="button" class="ddu-tab${this.tab === id ? " ddu-tab--active" : ""}"
      data-action="barTab" data-tab="${id}">${esc(label)}</button>`;
    const classes = classLabel(this.actor) || loc("Bar.Tab.class");
    box.innerHTML = `<button type="button" class="ddu-tab ddu-tab--default${this.tab === "default" ? " ddu-tab--active" : ""}"
        data-action="barTab" data-tab="default" data-tooltip="${esc(loc("Bar.Tab.default"))}"><i class="fa-solid fa-angles-right"></i></button>`
      + tab("common", loc("Bar.Tab.common")) + tab("class", classes) + tab("items", loc("Bar.Tab.items"))
      + tab("passives", loc("Bar.Tab.passives")) + tab("custom", loc("Bar.Tab.custom"));
    return box;
  }

  #rowControls() {
    const box = document.createElement("div");
    box.className = "ddu-bar__rows";
    const hidden = this.canEdit ? "" : " hidden";
    // Collapse the bar: always there, even read-only (a client setting, not the layout).
    box.innerHTML = `<button type="button" data-action="hudSwitch" data-tooltip="${esc(loc("Bar.HudSwitch"))}">
        <i class="fa-solid fa-table-cells"></i></button>
      <button type="button" data-action="collapse" data-tooltip="${esc(loc("Bar.Collapse"))}">
        <i class="fa-solid fa-chevron-down"></i></button>
      <button type="button" data-action="lock" class="${this.layout!.locked ? "ddu-on" : ""}"${hidden}
        data-tooltip="${esc(loc(this.layout!.locked ? "Bar.Unlock" : "Bar.Lock"))}">
        <i class="fa-solid ${this.layout!.locked ? "fa-lock" : "fa-lock-open"}"></i></button>
      <button type="button" data-action="addRow"${hidden} data-tooltip="${esc(loc("Bar.AddRow"))}"><i class="fa-solid fa-plus"></i></button>
      <button type="button" data-action="removeRow"${hidden} data-tooltip="${esc(loc("Bar.RemoveRow"))}"><i class="fa-solid fa-minus"></i></button>`;
    return box;
  }

  #endButton(ctx) {
    const box = document.createElement("div");
    box.className = "ddu-bar__end ddu-frame ddu-frame--end";
    if ( ctx.inCombat ) {
      const move = this.#movement(ctx);
      const r = 46;
      const c = 2 * Math.PI * r;
      const ring = move ? `<svg class="ddu-ring" viewBox="0 0 100 100" aria-hidden="true">
          <circle class="ddu-ring__track" cx="50" cy="50" r="${r}"></circle>
          <circle class="ddu-ring__left" cx="50" cy="50" r="${r}" stroke-dasharray="${c * move.ratio} ${c}"></circle>
        </svg>` : "";
      // Name as this client may see it ("???" for a creature with a hidden name).
      const current = ctx.combat.combatant;
      const label = ctx.myTurn ? loc("Bar.EndTurn") : loc("Bar.TurnOf", { name: current ? nameFor(current) : "" });
      box.innerHTML = `${ring}<button type="button" class="ddu-end${ctx.myTurn ? "" : " ddu-end--waiting"}"
        data-action="endTurn" ${ctx.myTurn && this.canEdit ? "" : "disabled"}
        data-tooltip="${esc(move ? this.#ringLabel(move) : label)}">
        <span>${esc(label)}</span></button>`;
    } else {
      // The engine's Stealth, out of combat: hide; while hidden, the vision cones of seen creatures are shown.
      const token = this.#sceneToken();
      const sneaking = sneakingOf(token);
      const sneak = (sneaking === null) ? "" : `<button type="button" class="ddu-sneak${sneaking ? " ddu-on" : ""}" data-action="sneak"
        ${this.canEdit ? "" : "disabled"} data-tooltip="${esc(loc(sneaking ? "Bar.SneakOff" : "Bar.SneakOn"))}"><i class="fa-solid fa-user-ninja"></i></button>`;
      // The engine's climbing: "Climb" opens the same entries as its menu (wall, ceiling, climb down, let go).
      const climbing = climbOf(token);
      const climb = (climbing && climbButtonShown(climbing)) ? `<button type="button" class="ddu-climb${climbing.climbing ? " ddu-on" : ""}"
        data-action="climb" ${this.canEdit ? "" : "disabled"} data-tooltip="${esc(loc(climbing.climbing ? "Bar.ClimbMenu" : "Bar.Climb"))}">
        <i class="fa-solid ${climbing.onCeiling ? "fa-spider" : "fa-mountain"}"></i></button>` : "";
      box.innerHTML = `<button type="button" class="ddu-end ddu-end--rest" data-action="rest"
        ${this.canEdit ? "" : "disabled"} data-tooltip="${esc(loc("Bar.Rest"))}">
        <i class="fa-solid fa-campground"></i><span>${esc(loc("Bar.Rest"))}</span></button>${sneak}${climb}`;
    }
    return box;
  }

  /** The bar actor's token on the viewed scene (controlled first). */
  #sceneToken() {
    const tokens = this.actor?.getActiveTokens?.(false, true)?.filter(t => t.parent === canvas?.scene) ?? [];
    return tokens.find(t => t.object?.controlled) ?? tokens[0] ?? null;
  }

  /** The ring's tooltip: remaining / allowed; while climbing, the cost per square. */
  #ringLabel(move) {
    const { key, data } = ringTooltip(move, canvas?.scene?.grid?.distance ?? 5);
    return loc(key, data);
  }

  /** Movement left this turn (ring), as the engine counts it; null without speed, token or engine. */
  #movement(ctx) {
    const move = movementOf(ctx.combatant?.token);
    return (move && (move.allowed > 0)) ? move : null;
  }

  /* -------------------------------------------- */
  /*  Gestures                                    */
  /* -------------------------------------------- */

  #listen() {
    const el = this.element;
    // Centred again as the screen or the right column (the sidebar collapsing, the chat input) changes width
    const recentre = foundry.utils.debounce(() => this.centre(), 50);
    window.addEventListener("resize", recentre);
    const right = document.getElementById("ui-right");
    if ( right ) new ResizeObserver(recentre).observe(right);
    el.addEventListener("click", event => this.#onClick(event));
    el.addEventListener("contextmenu", event => this.#onRightClick(event));
    el.addEventListener("pointerover", event => this.#previewCost(event, true), { passive: true });
    el.addEventListener("pointerout", event => this.#previewCost(event, false), { passive: true });
    el.addEventListener("pointerdown", event => this.#onSeparator(event));
    el.addEventListener("dragstart", event => this.#onDragStart(event));
    el.addEventListener("dragover", event => this.#onDragOver(event));
    el.addEventListener("dragleave", event => {
      if ( !el.contains(event.relatedTarget as Node | null) ) this.#clearDrop();
    });
    el.addEventListener("drop", event => this.#onDrop(event));
    el.addEventListener("dragend", event => this.#onDragEnd(event));
    // Clicking elsewhere closes an open popup (without preventing anything: the engine listens on the canvas).
    // Alt: full tooltip while held (Escape and Enter are never listened for).
    document.addEventListener("keydown", event => {
      if ( event.key === "Alt" && !event.repeat ) this.onAltKey(true);
    });
    document.addEventListener("keyup", event => {
      if ( event.key === "Alt" ) this.onAltKey(false);
    });
    document.addEventListener("pointerdown", event => {
      if ( this.popup && !this.popup.contains(event.target as Node | null) ) this.#closePopup();
      if ( this.d20.rendered && !this.d20.element.contains(event.target as Node | null)
        && !(event.target as HTMLElement).closest?.<HTMLElement>('[data-action="d20"]') ) this.d20.close();
    });
  }

  async #onClick(event) {
    if ( !this.actor ) return;
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-action], .ddu-cell");
    if ( !target ) return;
    const action = target.dataset.action;
    switch ( action ) {
      case "d20": return this.d20.toggle(target);
      case "portrait": return this.actor!.sheet?.render(true);
      case "collapse": return this.toggleCollapsed();
      case "gmHeal": return this.#setHP(true);
      case "gmKill": return this.#setHP(false);
      case "hpApply": return this.#applyHP(target.dataset.kind);
      // @ts-expect-error no dnd5e types
      case "endConcentration": return this.canEdit && this.actor!.endConcentration();
      case "filter": return this.#toggleFilter(target);
      case "hudSwitch": return hudSwitcher(target);
      case "barTab":
        this.tab = target.dataset.tab ?? "default";
        this.#saveTab();
        return this.render({ keepLayout: true });
      case "lock": return this.#update({ ...this.layout, locked: !this.layout!.locked });
      case "addRow": return this.#update(setRows(this.layout, this.layout!.rows + 1));
      case "removeRow": return this.#update(setRows(this.layout, this.layout!.rows - 1));
      case "endTurn": {
        const combat = viewedCombat();
        const mine = combatantOf(this.actor, combat);
        if ( mine && combat && (combat.combatant?.id === mine.id) && mine.isOwner ) return combat.nextTurn();
        return;
      }
      case "rest": return this.#openRestMenu(target);
      case "sneak": return toggleSneak(this.#sceneToken());
      case "nonLethal": {
        if ( !this.canEdit ) return;
        await setNonLethalOf(this.actor, !nonLethalOf(this.actor));
        return this.render({ keepLayout: true });
      }
      case "climb": return this.#openClimbMenu(target);
      case "ammo": {
        event.stopPropagation();
        if ( this.canEdit ) this.#openAmmoMenu(target);
        return;
      }
      case "ammoPick": {
        const item = this.#weaponInHand(this.popupRef);
        this.#closePopup();
        if ( item ) await setAmmoOf(item, target.dataset.ammoId ?? "");
        return;
      }
      case "climbEntry": {
        const entry = this.climbEntries?.[Number(target.dataset.index)];
        this.#closePopup();
        return entry?.run?.(event);
      }
      // @ts-expect-error no dnd5e types
      case "shortRest": this.#closePopup(); return this.actor!.shortRest();
      // @ts-expect-error no dnd5e types
      case "longRest": this.#closePopup(); return this.actor!.longRest();
      case "switchWeapons": return this.#switchWeapons(Number(target.dataset.weaponSet));
      case "prevWeapons": return this.cycleWeapons(-1);
      case "nextWeapons": return this.cycleWeapons(1);
      case "weaponConfig": return this.openWeaponConfig();
      case "useWeapon": {
        const { sets, active } = this.layout!.weapons;
        const ref = sets[active][Number(target.dataset.weaponHand)];
        const item = resolveRef(this.actor, ref)?.item;
        // Off hand: the Light weapon's attack with the other hand (dnd5e's "offhand" mode: no positive damage modifier;
        // the engine charges the Bonus action). A weapon without that mode is used normally.
        const offhand = (Number(target.dataset.weaponHand) === 1) ? offhandMode(item) : null;
        if ( !item ) return;
        // The weapon's attack (through midi: click to attack primes it), the off hand's mode passed to midi
        const attack = item.system.activities?.find(a => a.type === "attack");
        return useFromBar(attack ?? item, { event }, {}, {}, { attackMode: offhand ?? undefined });
      }
      case "upcast": return this.#useCell(this.popupRef, event, target.dataset.slot);
    }
    if ( target.classList.contains("ddu-cell") && target.dataset.ref ) return this.#onCellClick(target, event);
  }

  /** Tab memory key: the actor holding the layout (the druid for their wild shape). */
  #tabKey() {
    return this.host?.host?.id ?? this.actor?.id ?? null;
  }

  #restoreTab() {
    const key = this.#tabKey();
    const { tab, stale } = rememberedTab(setting("barTabs"), key, !!setting("barRememberTab"));
    if ( stale ) game.settings.set(MODULE_ID, "barTabs", rememberTab(setting("barTabs"), key, "default"));
    return tab;
  }

  #saveTab() {
    if ( !setting("barRememberTab") ) return;
    const key = this.#tabKey();
    const memory = setting("barTabs") ?? {};
    if ( !key || (memory[key] ?? "default") === this.tab ) return;
    game.settings.set(MODULE_ID, "barTabs", rememberTab(memory, key, this.tab));
  }

  #toggleFilter(button) {
    const kind = button.dataset.filter;
    const next = kind === "level" ? { level: Number(button.dataset.level) } : kind;
    const same = kind === "level"
      ? (typeof this.filter === "object" && this.filter?.level === next.level)
      : this.filter === kind;
    this.filter = same ? null : next;
    this.render({ keepLayout: true });
  }

  /**
   * Cell click: an upcastable spell opens the level popup (as in BG3), else it is used directly. A spell with a free cast left
   * is cast through dnd5e (`item.use`), where the engine picks it; Shift + click keeps the lowest slot.
   */
  #onCellClick(cell, event) {
    const ref = cell.dataset.ref;
    const view = cellView(this.actor, ref, this.ctx);
    if ( !view ) return;
    if ( view.freeCast && !event.shiftKey ) return this.#useCell(ref, event);
    if ( view.canUpcast && (view.upcast?.length ?? 0) > 1 && !event.shiftKey ) return this.#openUpcast(cell, view);
    return this.#useCell(ref, event, view.canUpcast ? view.upcast?.[0]?.key ?? null : null);
  }

  /**
   * Uses a cell through the system. With `slot`, dnd5e's dialog is skipped and the chosen slot passed as is
   * (`usageConfig.spell.slot`). The event's Alt / Ctrl are still read by the system and the engine
   * (advantage / disadvantage).
   */
  async #useCell(ref, event, slot: string | null = null) {
    this.#closePopup();
    const r = resolveRef(this.actor, ref);
    if ( !r ) return;
    if ( r.macro ) return r.macro.execute({ actor: this.actor ?? undefined });
    if ( !this.actor!.isOwner ) return;
    const activities = r.item.system.activities;
    // A light source with no activity to light it (the PHB Torch has only its attack): the cell lights or douses it through
    // the engine. With a "Light" activity (Lamp, Candle), that is used, so its action cost counts.
    if ( !r.activity && carriedLightOf(r.item) && !activities?.some(a => a.type === "utility") ) return toggleLight(r.item);
    let activity = r.activity ?? (activities?.size === 1 ? activities.contents[0] : null);
    // Level chosen in the popup: the activity that spends the slot (Hunter's Mark has three, only one consuming it),
    // otherwise dnd5e would open its activity choice and lose the level.
    if ( slot && !activity ) activity = activities?.find(a => a.requiresSpellSlot && a.consumption?.spellSlot) ?? null;
    // Through the engine: a spell refused only by an antimagic field offers "do it anyway" (adapter/engine.mjs).
    if ( slot && activity ) return useFromBar(activity, { event, spell: { slot } }, { configure: false });
    if ( activity ) return useFromBar(activity, { event });
    return useFromBar(r.item, { event });
  }

  /**
   * Right-click on an active effect removes it. On the portrait's HP: the HP popup. Cells and weapons have their own
   * menu (#contextMenu).
   */
  #onRightClick(event) {
    const hp = (event.target as HTMLElement).closest<HTMLElement>(".ddu-bar__portrait .ddu-portrait__hp");
    if ( hp ) {
      event.preventDefault();
      event.stopPropagation();
      return this.#openHPPopup(hp);
    }
    const effect = (event.target as HTMLElement).closest<HTMLElement>(".ddu-bar__effect");
    if ( !effect ) return;
    event.preventDefault();
    if ( !this.canEdit ) return;
    const parent = fromUuidSync(effect.dataset.effectParent ?? "", { strict: false });
    if ( !(parent instanceof Actor) && !(parent instanceof Item) ) return;
    return parent.effects.get(effect.dataset.effectId ?? "")?.delete();
  }

  /** Reference of the cell or weapon slot the menu targets. */
  #refOf(el) {
    if ( el?.classList.contains("ddu-weapon") ) {
      return this.layout!.weapons.sets[Number(el.dataset.weaponSet)]?.[Number(el.dataset.weaponHand)] ?? null;
    }
    return el?.dataset.ref ?? null;
  }

  /**
   * Right-click menu on a cell or weapon: Details (pinned full tooltip), Open sheet, Remove from bar (absent when the
   * bar is locked).
   */
  #contextMenu() {
    return new foundry.applications.ux.ContextMenu(this.element, ".ddu-cell[data-ref], .ddu-weapon", [
      {
        label: "DDU.Bar.Menu.Details", icon: '<i class="fa-solid fa-circle-info"></i>',
        visible: t => t.classList.contains("ddu-cell"),
        onClick: (_e, t) => this.#showFull(t, { locked: true })
      },
      {
        // Light / douse a carried light source, cell or weapon (a torch in a weapon set).
        label: "DDU.Bar.Menu.Light", icon: '<i class="fa-solid fa-fire"></i>',
        visible: t => {
          const item = resolveRef(this.actor, this.#refOf(t))?.item;
          return !!item?.isOwner && !!carriedLightOf(item);
        },
        onClick: (_e, t) => toggleLight(resolveRef(this.actor, this.#refOf(t))?.item)
      },
      {
        // This one use through dnd5e alone, without the engine: GM and players, on what they own.
        label: "DDU.Bar.Menu.WithoutDas", icon: '<i class="fa-solid fa-dice-d20"></i>',
        visible: t => {
          const r = resolveRef(this.actor, this.#refOf(t));
          return !!r?.item?.isOwner && !!r.item.system.activities?.size && withoutDasAvailable();
        },
        onClick: (event, t) => {
          const r = resolveRef(this.actor, this.#refOf(t));
          if ( r?.item ) useWithoutDas(r.activity ?? r.item, event);
        }
      },
      {
        // The GM's correction (engine): fix a mistake in damage, effects or concentration.
        label: "DDU.Bar.Menu.Correction", icon: '<i class="fa-solid fa-screwdriver-wrench"></i>',
        visible: t => {
          const r = resolveRef(this.actor, this.#refOf(t));
          return !!r?.item?.system.activities?.size && correctionAvailable();
        },
        onClick: (_e, t) => {
          const r = resolveRef(this.actor, this.#refOf(t));
          if ( r?.item ) openCorrection(r.activity ?? r.item);
        }
      },
      {
        label: "DDU.Bar.Menu.Sheet", icon: '<i class="fa-solid fa-book-open"></i>',
        visible: t => {
          const r = resolveRef(this.actor, this.#refOf(t));
          return !!(r?.macro ?? r?.item)?.testUserPermission?.(game.user, "OBSERVER");
        },
        onClick: (_e, t) => {
          const r = resolveRef(this.actor, this.#refOf(t));
          if ( r?.macro ) return r.macro.sheet?.render(true);
          const item = r?.item;
          if ( !item ) return;
          // The character's own item: dnd5e opens an item sheet in view (play) mode unless told otherwise; whoever can
          // change it gets it editable, as from dnd5e's unlocked character sheet
          const edit = item.isOwner ? item.sheet.constructor.MODES?.EDIT : undefined;
          return item.sheet.render({ force: true, ...(edit !== undefined ? { mode: edit } : {}) });
        }
      },
      {
        label: "DDU.Bar.Menu.Remove", icon: '<i class="fa-solid fa-trash"></i>',
        visible: t => this.canEdit && !this.locked && !!this.#refOf(t),
        onClick: (_e, t) => {
          if ( this.locked ) return;
          if ( t.classList.contains("ddu-weapon") ) {
            return this.#updateWeapons(setWeapon(this.layout, Number(t.dataset.weaponSet), Number(t.dataset.weaponHand), null));
          }
          this.#update(remove(this.layout, t.dataset.container, Number(t.dataset.index)));
        }
      }
    ], { jQuery: false, fixed: true });
  }

  /** Hovering a cell lights the pips it would consume. */
  #previewCost(event, on) {
    const cell = (event.target as HTMLElement).closest?.<HTMLElement>(".ddu-cell[data-ref]");
    if ( !cell ) return;
    const related = (event.relatedTarget as HTMLElement | null)?.closest?.<HTMLElement>(".ddu-cell");
    if ( related === cell ) return;
    for ( const el of this.element.querySelectorAll<HTMLElement>(".ddu-filter--preview") ) el.classList.remove("ddu-filter--preview");
    this.hoverCell = on ? cell : null;
    if ( !on ) return;
    if ( setting("barFullTooltips") || event.altKey ) this.#showFull(cell, { now: event.altKey });
    const cost = cell.dataset.cost;
    if ( ["action", "bonus", "reaction"].includes(cost ?? "") ) {
      this.element.querySelector<HTMLElement>(`.ddu-filter[data-filter="${cost}"]`)?.classList.add("ddu-filter--preview");
    }
    const level = Number(cell.dataset.level);
    if ( level > 0 ) {
      const view = cellView(this.actor, cell.dataset.ref, this.ctx);
      const slot = view?.freeCast ? null : view?.upcast?.[0]?.key;   // a free cast takes no slot
      if ( slot ) this.element.querySelector<HTMLElement>(`.ddu-filter[data-slot="${slot}"]`)?.classList.add("ddu-filter--preview");
    }
  }

  /* -------------------------------------------- */
  /*  Full tooltips, pinning, keyboard            */
  /* -------------------------------------------- */

  /**
   * Replaces a cell's short tooltip with the full one (enriched description).
   * @param {HTMLElement} cell
   * @param {object} [options]
   * @param {boolean} [options.now]      Show it at once (Alt), else after core's normal delay.
   * @param {boolean} [options.locked]   Pin it (pin key).
   */
  async #showFull(cell, { now = false, locked = false } = {}) {
    if ( this.popup ) return false;                // tooltips muted while a popup is open (#muteTooltips)
    const view = cellView(this.actor, cell.dataset.ref, this.ctx);
    if ( !view ) return false;
    cell.dataset.shortTooltip ??= cell.dataset.tooltipHtml;
    const html = await fullTooltip(view);
    if ( !cell.isConnected || this.popup ) return false;
    cell.dataset.tooltipHtml = html;
    if ( now || locked ) game.tooltip.activate(cell, { html, locked, direction: "UP" });
    return true;
  }

  /** Back to the short tooltip (Alt released). */
  #showShort(cell) {
    if ( !cell?.dataset.shortTooltip || setting("barFullTooltips") || this.popup ) return;
    cell.dataset.tooltipHtml = cell.dataset.shortTooltip;
    if ( game.tooltip.element === cell ) game.tooltip.activate(cell, { html: cell.dataset.shortTooltip, direction: "UP" });
  }

  /** Alt held over a cell: full tooltip (BG3's detailed tooltip key). */
  onAltKey(down) {
    const cell = this.hoverCell;
    if ( !cell?.isConnected ) return;
    if ( down ) this.#showFull(cell, { now: true });
    else this.#showShort(cell);
  }

  /** Pins the hovered cell's full tooltip. @returns {boolean} true if a cell was hovered. */
  pinHovered() {
    const cell = this.hoverCell;
    if ( !cell?.isConnected || this.element.hidden ) return false;
    this.#showFull(cell, { locked: true });
    return true;
  }

  /**
   * Shortcut for a Custom tab cell.
   * @returns {boolean} true if the cell existed (otherwise the key keeps its core role: macro).
   */
  useCustomSlot(index, event) {
    if ( !this.actor || this.element.hidden ) return false;
    const ref = this.layout?.cells.custom?.[index];
    if ( !ref || !resolveRef(this.actor, ref) ) return false;
    this.#useCell(ref, event);
    return true;
  }

  /** Shortcut for one of the engine's basic actions (`basicAction` key: dash, dodge…). */
  useBasicAction(key, event) {
    const item = this.actor?.items.find(i => foundry.utils.getProperty(i ?? {}, "flags.dnd5e-combat.basicAction") === key);
    if ( !item ) return false;
    this.#useCell(`Item.${item.id}`, event);
    return true;
  }

  /** Shortcut: switch to the other weapon set. */
  swapWeapons() {
    return this.cycleWeapons(1);
  }

  /** The next (`delta` 1) or previous (-1) weapon set in this client's rotation, wrapping. */
  cycleWeapons(delta) {
    if ( !this.actor || this.element.hidden || !this.canEdit ) return false;
    this.#switchWeapons(cycleWeaponSet(this.layout!.weapons.active, delta, this.#weaponSetCount()));
    return true;
  }

  /** This client's weapon sets (`weaponSets` setting), at least up to the active set (chosen on a client that shows more). */
  #weaponSetCount() {
    // midi's hands: as many sets as midi keeps
    if ( usesMidiHands() ) return Math.max(2, this.layout!.weapons.sets.length);
    return Math.max(Number(setting("weaponSets")) || 2, 2, this.layout!.weapons.active + 1);
  }

  /** Number of weapon sets this client shows (for the config window). */
  get weaponSetCount() {
    return this.layout ? this.#weaponSetCount() : 2;
  }

  /** The config window for all the shown actor's weapon sets. */
  openWeaponConfig() {
    if ( !this.actor ) return null;
    return new WeaponSetsConfig(this).render({ force: true });
  }

  /** Puts an item (`Item.<id>`) in a slot, or empties it (null), with the same rules as drag and drop. */
  async setWeaponSlot(set, hand, ref) {
    if ( !this.canArrange ) return;
    if ( ref ) return this.#placeWeapon(set, hand, ref);
    return this.#updateWeapons(setWeapon(this.layout, set, hand, null));
  }

  /** Takes up a weapon set. */
  selectWeaponSet(set) {
    return this.#switchWeapons(set);
  }

  /** Whether a weapon (reference) takes both hands. */
  #twoHanded = ref => isTwoHanded(resolveRef(this.actor, ref)?.item);

  /**
   * A new weapon layout: written, then the active set's items equipped, and those of other sets and those leaving the
   * active set (removed, replaced) unequipped.
   */
  async #updateWeapons(layout) {
    if ( !this.canEdit || (layout === this.layout) ) return;
    // midi's hands: a switch is midi's (its cost, its equipping); an edit is saved to them; the bar redraws from them
    if ( usesMidiHands() && this.actor ) {
      const before = this.layout!.weapons;
      if ( JSON.stringify(layout.weapons.sets) !== JSON.stringify(before.sets) ) await saveToMidi(this.actor, layout.weapons.sets);
      if ( layout.weapons.active !== before.active && !(await switchWithMidi(this.#token()?.document, layout.weapons.active)) ) this.weaponSpin = null;
      return;
    }
    const before = activeWeaponRefs(this.layout);
    this.#update(layout);
    const after = activeWeaponRefs(layout);
    await equipWeaponSet(this.actor, layout.weapons.sets, layout.weapons.active, { released: before.filter(r => !after.includes(r)) });
  }

  /**
   * Puts one of the actor's items in a weapon slot: main hand first, a two-handed weapon takes both; refused behind a
   * two-handed weapon.
   */
  #placeWeapon(set, hand, ref) {
    const item = resolveRef(this.actor, ref)?.item;
    const itemRef = item ? `Item.${item.id}` : ref;
    const { layout, hand: used } = placeWeapon(this.layout!, set, hand, itemRef, this.#twoHanded);
    if ( used === null ) {
      const main = resolveRef(this.actor, this.layout!.weapons.sets[set]?.[0])?.item;
      return ui.notifications.info(loc("Bar.OffHandBlocked", { name: main?.name ?? "" }));
    }
    return this.#updateWeapons(layout);
  }

  /**
   * The bar without a mouse, for other input (a gamepad action wheel): what the bar shows, page by page, without DOM.
   * Pages: the active weapon set, the default view (containers in order), Custom, then the tabs (not Passives: nothing
   * there is usable). An empty page is omitted. Each cell is what #cell draws: same greying, same reasons (localized),
   * same upcast levels.
   * @returns {{tab: string, label: string, cells: object[]}[]}
   */
  pages() {
    if ( !this.actor || this.element.hidden || !this.layout ) return [];
    const ctx = this.ctx ?? this.#context();
    const out: { tab: string, label: string, cells: object[] }[] = [];
    const cell = (ref, extra = {}) => {
      const view = ref ? cellView(this.actor!, ref, ctx) : null;
      if ( !view ) return null;
      return {
        ref: view.ref, name: view.name, img: view.img, cost: view.cost ?? null, spellLevel: view.spellLevel ?? null,
        uses: view.uses ? { value: view.uses.value, max: view.uses.max } : null, quantity: view.quantity ?? null,
        concentration: !!view.concentration, ritualCast: !!view.ritualCast, multi: view.multi ?? null,
        reasons: [...(view.reasons ?? []).map(r => loc(`Reason.${r}`)), ...(view.issues ?? [])],
        disabled: !!(view.reasons?.length || view.issues?.length),
        upcast: (view.canUpcast ? view.upcast ?? [] : []).map(s => ({ key: s.key, level: s.level, pact: !!s.pact, value: s.value, max: s.max })),
        ...extra
      };
    };
    const add = (tab, label, cells) => {
      const list = cells.filter(Boolean);
      if ( list.length ) out.push({ tab, label, cells: list });
    };
    const { sets, active } = this.layout!.weapons;
    add("weapons", loc("Bar.WeaponSet", { n: active + 1 }), [0, 1].map(hand => {
      const item = resolveRef(this.actor, sets[active][hand])?.item;
      if ( !item || (hand === 1 && !offhandMode(item)) ) return null;
      return cell(sets[active][hand], { hand });
    }));
    add("default", loc("Bar.Tab.default"), CONTAINERS.flatMap(c => this.layout!.cells[c] ?? []).map(ref => cell(ref)));
    add("custom", loc("Bar.Tab.custom"), (this.layout!.cells.custom ?? []).map(ref => cell(ref)));
    for ( const tab of ["common", "class", "items"] ) {
      const label = tab === "class" ? (classLabel(this.actor) || loc("Bar.Tab.class")) : loc(`Bar.Tab.${tab}`);
      add(tab, label, (this.layout!.cells[tabContainer(tab)] ?? []).map(ref => cell(ref)));
    }
    return out;
  }

  /**
   * Uses a cell as a click would (see pages()). `slot`: the chosen upcast level (an `upcast` key), without the popup.
   * `hand`: a weapon of the active set (1 = off hand, dnd5e's "offhand" attack). Greying doesn't block, as with the mouse:
   * the engine and the system decide.
   * @returns {boolean} false if the cell doesn't exist (any more) for the shown actor.
   */
  use(ref, { slot = null, hand = null, event = null }: { slot?: string | null, hand?: number | null, event?: Event | null } = {}) {
    if ( !this.actor || this.element.hidden || !ref ) return false;
    const r = resolveRef(this.actor, ref);
    if ( !r ) return false;
    if ( hand !== null ) {
      const offhand = (hand === 1) ? offhandMode(r.item) : null;
      if ( offhand ) r.item.use({ event, "dnd5e-combat": { attackMode: offhand } });
      else r.item.use({ event });
      return true;
    }
    this.#useCell(ref, event, slot);
    return true;
  }

  async #switchWeapons(set) {
    if ( !this.canEdit ) return;
    const layout = setActiveWeapons(this.layout, set);
    const from = this.layout!.weapons.active;
    if ( layout.weapons.active === from ) return;
    // The rotation is animated: the set above (next) moves down to the middle, the one below (previous) moves up.
    const count = this.#weaponSetCount();
    const dir = (cycleWeaponSet(from, 1, count) === layout.weapons.active) ? "next"
      : (cycleWeaponSet(from, -1, count) === layout.weapons.active) ? "prev" : "jump";
    this.weaponSpin = { dir, at: Date.now() };
    await this.#updateWeapons(layout);
  }

  /* -------------------------------------------- */
  /*  Red bars                                    */
  /* -------------------------------------------- */

  #onSeparator(event) {
    const sep = (event.target as HTMLElement).closest?.<HTMLElement>(".ddu-bar__separator");
    if ( !sep || !this.canArrange || event.button !== 0 ) return;
    event.preventDefault();
    const cellWidth = this.element.querySelector<HTMLElement>(".ddu-cell")?.getBoundingClientRect().width || 52;
    const startX = event.clientX;
    const start = this.layout;
    let applied = 0;
    this.pending = true;          // nothing re-reads the flag during the gesture
    const onMove = e => {
      const delta = Math.round((e.clientX - startX) / cellWidth);
      if ( delta === applied ) return;
      const next = resize(start, sep.dataset.left, sep.dataset.right, delta);
      if ( next === start ) return;
      applied = delta;
      this.layout = next;
      this.render({ keepLayout: true });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if ( this.layout !== start ) this.#save(this.layout);
      else this.pending = false;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  /* -------------------------------------------- */
  /*  Drag and drop                               */
  /* -------------------------------------------- */

  #onDragStart(event) {
    const cell = (event.target as HTMLElement).closest?.<HTMLElement>(".ddu-cell[data-ref]");
    const weapon = (event.target as HTMLElement).closest?.<HTMLElement>(".ddu-weapon");
    this.dropped = false;
    this.drag = null;
    if ( !this.canArrange ) return;
    if ( cell ) {
      this.drag = { kind: "cell", container: cell.dataset.container, index: Number(cell.dataset.index), ref: cell.dataset.ref };
    } else if ( weapon ) {
      const set = Number(weapon.dataset.weaponSet);
      const hand = Number(weapon.dataset.weaponHand);
      this.drag = { kind: "weapon", set, hand, ref: this.layout!.weapons.sets[set][hand] ?? undefined };
    } else return;
    // Foundry drag data: the document can also be dropped on a sheet or the macro bar.
    const r = resolveRef(this.actor, this.drag!.ref);
    const doc = r?.activity ?? r?.item ?? r?.macro;
    event.dataTransfer.effectAllowed = "copyMove";
    event.dataTransfer.setData("text/plain", JSON.stringify({ type: doc?.documentName ?? "Item", uuid: doc?.uuid }));
  }

  #dropTarget(event) {
    const ammo = (event.target as HTMLElement).closest?.<HTMLElement>(".ddu-ammo");
    if ( ammo ) return { kind: "ammo", el: ammo, hand: Number(ammo.dataset.weaponHand) };
    const cell = (event.target as HTMLElement).closest?.<HTMLElement>(".ddu-cell");
    if ( cell ) return { kind: "cell", el: cell, container: cell.dataset.container, index: Number(cell.dataset.index) };
    const weapon = (event.target as HTMLElement).closest?.<HTMLElement>(".ddu-weapon");
    if ( weapon ) {
      return { kind: "weapon", el: weapon, set: Number(weapon.dataset.weaponSet), hand: Number(weapon.dataset.weaponHand) };
    }
    return null;
  }

  #onDragOver(event) {
    const target = this.#dropTarget(event);
    if ( !target || !((target.kind === "ammo") ? this.canEdit : this.canArrange) ) return;
    event.preventDefault();
    this.#clearDrop();
    target.el.classList.add("ddu-drop");
  }

  #clearDrop() {
    for ( const el of this.element.querySelectorAll<HTMLElement>(".ddu-drop") ) el.classList.remove("ddu-drop");
  }

  async #onDrop(event) {
    const target = this.#dropTarget(event);
    this.#clearDrop();
    if ( target?.kind === "ammo" ) return this.#dropAmmo(event, target);
    if ( !target || !this.canArrange ) return;
    event.preventDefault();
    event.stopPropagation();
    this.dropped = true;

    // From the bar itself.
    const drag = this.drag;
    if ( drag ) {
      this.drag = null;
      if ( (target.kind === "weapon") && (await this.#ammoOnWeapon(target, resolveRef(this.actor, drag.ref)?.item)) ) return;
      if ( target.kind === "weapon" ) return this.#placeWeapon(target.set, target.hand, drag.ref);
      // Within the default view and within one container: move (or swap); from a tab to elsewhere: copy, the icon
      // stays in its tab (core/layout.mjs#isMove).
      if ( drag.kind === "cell" && isMove(drag.container, target.container) ) {
        return this.#update(move(this.layout, drag, target));
      }
      return this.#update(place(this.layout, target.container, target.index, drag.ref));
    }

    // From a sheet, a compendium, the macro bar.
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    const uuid = (data as { uuid?: string } | null)?.uuid;
    const doc = uuid ? await fromUuid(uuid) : null;
    if ( !doc ) return;
    if ( doc.documentName === "Macro" ) {
      if ( target.kind === "cell" ) this.#update(place(this.layout, target.container, target.index, `Macro.${doc.id}`));
      return;
    }
    const item = doc instanceof Item ? doc : (doc as { item?: Item.Implementation }).item;
    if ( !item || item.parent?.id !== this.actor!.id ) {
      return ui.notifications.warn(loc("Bar.NotOwnedItem"));
    }
    const ref = refOf(doc);
    if ( (target.kind === "weapon") && (await this.#ammoOnWeapon(target, item)) ) return;
    if ( target.kind === "weapon" ) return this.#placeWeapon(target.set, target.hand, `Item.${item.id}`);
    this.#update(place(this.layout, target.container, target.index, ref));
  }

  /**
   * Ammunition dropped on the weapon itself (the badge is small, players often aim at the weapon). It becomes the weapon's
   * ammunition if the weapon fires it, else it is refused; never ammunition in place of the weapon.
   * true: the drop is handled (equipped or refused).
   */
  async #ammoOnWeapon(target, item) {
    if ( (item?.type !== "consumable") || (item.system.type?.value !== "ammo") ) return false;
    const weapon = resolveRef(this.actor, this.layout!.weapons.sets[target.set]?.[target.hand])?.item ?? null;
    if ( !weapon || !ammoOf(weapon) ) {
      ui.notifications.warn(loc("Bar.AmmoNoWeapon", { ammo: item.name }));
      return true;
    }
    if ( !(await setAmmoOf(weapon, item.id)) ) ui.notifications.warn(loc("Bar.AmmoWrong", { ammo: item.name, weapon: weapon.name }));
    return true;
  }

  /** Ammunition from the sheet dropped on a weapon's badge becomes what it fires. */
  async #dropAmmo(event, target) {
    event.preventDefault();
    event.stopPropagation();
    this.dropped = true;
    this.drag = null;
    if ( !this.canEdit ) return;
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    const uuid = (data as { uuid?: string } | null)?.uuid;
    const doc = uuid ? await fromUuid(uuid) : null;
    const weapon = this.#weaponInHand(target.hand);
    if ( !doc || (doc.documentName !== "Item") || !weapon ) return;
    if ( doc.parent?.id !== this.actor!.id ) return ui.notifications.warn(loc("Bar.NotOwnedItem"));
    if ( !(await setAmmoOf(weapon, doc.id ?? "")) ) ui.notifications.warn(loc("Bar.AmmoWrong", { ammo: doc.name, weapon: weapon.name }));
  }

  /** Dropped outside the bar: the cell is removed (as in BG3), unless the bar is locked. */
  #onDragEnd(event) {
    const drag = this.drag;
    this.drag = null;
    this.#clearDrop();
    if ( !drag || this.dropped || !this.canEdit ) return;
    const inside = document.elementFromPoint(event.clientX, event.clientY)?.closest?.<HTMLElement>("#ddu-bar");
    if ( inside || this.locked ) return;
    if ( drag.kind === "weapon" ) return this.#updateWeapons(setWeapon(this.layout, drag.set, drag.hand, null));
    this.#update(remove(this.layout, drag.container, drag.index));
  }

  /* -------------------------------------------- */
  /*  Popups                                      */
  /* -------------------------------------------- */

  #openPopup(anchor, html, cls) {
    this.#closePopup();
    const pop = document.createElement("div");
    pop.className = `ddu-bar__popup ${cls}`;
    pop.innerHTML = html;
    this.element.append(pop);
    const a = anchor.getBoundingClientRect();
    const b = this.element.getBoundingClientRect();
    pop.style.left = `${a.left - b.left + (a.width / 2)}px`;
    pop.style.bottom = `${b.bottom - a.top + 6}px`;
    this.popup = pop;
    this.#muteTooltips(true);
    // Clicks in the popup go through #onClick (data-action): it is inside the bar.
  }

  #closePopup() {
    if ( this.popup ) this.#muteTooltips(false);
    this.popup?.remove();
    this.popup = null;
    this.popupRef = null;
  }

  /**
   * While a popup is open, the rest of the bar's tooltips are muted. Core's tooltip is a popover in the browser's top
   * layer (client/helpers/interaction/tooltip-manager.mjs:272, `showPopover`): no z-index beats it, and the clicked
   * cell's tooltip, opening upwards, covered the popup.
   */
  #muteTooltips(mute) {
    const keys = ["tooltip", "tooltipHtml", "tooltipText"];
    if ( mute ) {
      for ( const el of this.element.querySelectorAll<HTMLElement>("[data-tooltip], [data-tooltip-html], [data-tooltip-text]") ) {
        if ( this.popup?.contains(el) ) continue;
        const saved = Object.fromEntries(keys.filter(k => k in el.dataset).map(k => [k, el.dataset[k]]));
        keys.forEach(k => delete el.dataset[k]);
        el.dataset.dduMuted = JSON.stringify(saved);
      }
      if ( game.tooltip.element && !this.popup?.contains(game.tooltip.element) ) game.tooltip.deactivate();
      else game.tooltip.clearPending();
      return;
    }
    for ( const el of this.element.querySelectorAll<HTMLElement>("[data-ddu-muted]") ) {
      Object.assign(el.dataset, JSON.parse(el.dataset.dduMuted ?? "{}"));
      delete el.dataset.dduMuted;
    }
  }

  #openUpcast(cell, view) {
    this.#openPopup(cell, view.upcast.map(s => `<button type="button" data-action="upcast" data-slot="${s.key}"
      data-tooltip="${esc(loc(s.pact ? "Bar.Filter.pact" : "Bar.Filter.level", { level: s.level, value: s.value, max: s.max }))}">
      <span class="ddu-filter__level">${s.pact ? "P" : ""}${roman(s.level)}</span>
      <span class="ddu-slots">${Array.from({ length: s.max }, (_, i) =>
        `<span class="ddu-slot${i < s.value ? " ddu-slot--on" : ""}"></span>`).join("")}</span></button>`).join(""),
    "ddu-bar__upcast");
    this.popupRef = view.ref;
  }

  /** The engine's climbing entries, in a popup above the button (the "how many squares" window stays the engine's). */
  #openClimbMenu(button) {
    const entries = climbEntriesOf(this.#sceneToken());
    this.climbEntries = entries;
    if ( !entries.length ) return;
    this.#openPopup(button, entries.map((e, index) => `<button type="button" data-action="climbEntry" data-index="${index}">
        <i class="${esc(e.icon)}"></i> ${esc(e.label)}</button>`).join(""), "ddu-bar__climbmenu");
  }

  #openRestMenu(button) {
    this.#openPopup(button, `<button type="button" data-action="shortRest"><i class="fa-solid fa-hourglass-half"></i>
        ${esc(loc("Bar.ShortRest"))}</button>
      <button type="button" data-action="longRest"><i class="fa-solid fa-bed"></i> ${esc(loc("Bar.LongRest"))}</button>`,
    "ddu-bar__restmenu");
  }
}

function round(n) {
  return Math.round(n * 10) / 10;
}
