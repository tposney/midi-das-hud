import type { Bar } from "./bar.js";
/**
 * The weapon sets configuration window, opened by the gear under the bar's arrows. All sets of the shown actor, one per
 * row: main hand (left) and off hand (right) as icons, filled by drag and drop — from the pool at the bottom of the window
 * (the actor's weapons, shields, light sources), from another slot, from the sheet or the bar; a slot dropped on the pool
 * is emptied. "Take" puts the set in hand, the bin empties it; at the top, the number of sets this computer shows (client
 * setting `weaponSets`). Everything goes through the bar (`setWeaponSlot`, `selectWeaponSet`): same rules as drag and drop
 * on the bar — main hand first, two-handed weapons, equipping the set in hand.
 */
import { MODULE_ID, loc } from "../shared.js";
import { resolveRef, isTwoHanded, weaponSetCandidates } from "../adapter/items.js";
import { carriedLightOf } from "../adapter/engine.js";

const { ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const ID = "ddu-weapon-sets";

export class WeaponSetsConfig extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: ID,
    classes: ["ddu-weapon-sets-window"],
    window: { title: "DDU.Bar.WeaponConfig", resizable: true, icon: "fa-solid fa-gear" },
    position: { width: 420, height: "auto" as const }
  };

  /**
   * The open window, redrawn when the sets changed on the bar (a drop, the F key) — not on every bar draw;
   * closed if the bar shows another actor.
   */
  static refresh(bar) {
    const open = foundry.applications.instances.get(ID);
    if ( !(open instanceof WeaponSetsConfig) || !open.rendered ) return;
    if ( (open.bar !== bar) || (open.actor !== bar.actor) ) return open.close();
    if ( open.key !== open.#keyOf() ) open.render();
  }

  declare bar: Bar;
  declare actor: Actor.Implementation | null;
  /** What the window shows (sets, count, items): redrawn when it changes */
  declare key: string | undefined;

  constructor(bar: Bar, options = {}) {
    super(options);
    this.bar = bar;
    this.actor = bar.actor;
  }

  get title() {
    return loc("WeaponSets.Title", { name: this.actor?.name ?? "" });
  }

  /** What the window shows: the sets, their count, the actor's items. */
  #keyOf() {
    return JSON.stringify([this.bar.layout?.weapons?.sets, this.bar.layout?.weapons?.active, this.bar.weaponSetCount, this.actor?.items?.size]);
  }

  async _renderHTML() {
    const bar = this.bar;
    this.key = this.#keyOf();
    const { sets, active } = bar.layout!.weapons;
    const count = bar.weaponSetCount;
    const editable = bar.canArrange;
    const placed = new Set(sets.flat().filter(Boolean));
    const tile = (set, hand) => {
      const ref = sets[set]?.[hand] ?? null;
      const item = resolveRef(this.actor, ref)?.item;
      const main = resolveRef(this.actor, sets[set]?.[0])?.item;
      const blocked = (hand === 1) && !item && isTwoHanded(main);
      const tip = item ? item.name : blocked ? loc("Bar.TwoHandedOff", { name: main.name }) : loc(hand ? "WeaponSets.Off" : "WeaponSets.Main");
      const ghost = blocked ? main : null;
      return `<div class="ddu-weapon-sets__slot${blocked ? " ddu-blocked" : ""}${ghost ? " ddu-ghost" : ""}" data-set="${set}" data-hand="${hand}"
        ${item && editable ? 'draggable="true"' : ""} data-tooltip="${esc(tip)}">
        ${(item ?? ghost) ? `<img src="${esc((item ?? ghost).img)}" alt="" draggable="false">` : ""}</div>`;
    };
    const rows = Array.from({ length: count }, (_, s) => `
      <div class="ddu-weapon-sets__row${s === active ? " ddu-active" : ""}">
        <span class="ddu-weapon-sets__set">${esc(loc("WeaponSets.Set"))} ${s + 1}</span>
        <div class="ddu-weapon-sets__hands">${tile(s, 0)}${tile(s, 1)}</div>
        ${(s === active) ? `<strong class="ddu-weapon-sets__held">${esc(loc("WeaponSets.Held"))}</strong>`
          : `<button type="button" data-action="hold" data-set="${s}" ${bar.canEdit ? "" : "disabled"}>${esc(loc("WeaponSets.Hold"))}</button>`}
        <button type="button" class="ddu-weapon-sets__clear" data-action="clear" data-set="${s}" ${editable ? "" : "disabled"}
          data-tooltip="${esc(loc("WeaponSets.Clear"))}"><i class="fa-solid fa-trash"></i></button>
      </div>`).join("");
    const pool = weaponSetCandidates(this.actor, i => !!carriedLightOf(i)).map(i => `
      <div class="ddu-weapon-sets__item${placed.has(`Item.${i.id}`) ? " ddu-placed" : ""}" data-item="${i.id}" ${editable ? 'draggable="true"' : ""}
        data-tooltip="${esc(i.name)}"><img src="${esc(i.img)}" alt="" draggable="false"></div>`).join("");
    const counts = [2, 3, 4, 5, 6].map(n => `<option value="${n}" ${(n === Number(game.settings.get(MODULE_ID, "weaponSets"))) ? "selected" : ""}>${n}</option>`).join("");
    const root = document.createElement("div");
    root.className = "ddu-weapon-sets";
    root.innerHTML = `
      <label class="ddu-weapon-sets__count">${esc(loc("WeaponSets.Count"))} <select data-part="count">${counts}</select></label>
      <div class="ddu-weapon-sets__rows">${rows}</div>
      <div class="ddu-weapon-sets__pool" data-part="pool">
        <span class="ddu-weapon-sets__pool-label">${esc(loc("WeaponSets.Pool"))}</span>
        <div class="ddu-weapon-sets__items">${pool || `<em>${esc(loc("WeaponSets.None"))}</em>`}</div>
      </div>
      <p class="ddu-weapon-sets__hint">${esc(loc(editable ? "WeaponSets.Hint" : "WeaponSets.Locked"))}</p>`;
    return root;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    const el = this.element;
    el.querySelector<HTMLElement>("[data-part=count]")?.addEventListener("change", async ev => {
      await game.settings.set(MODULE_ID, "weaponSets", Number((ev.currentTarget as HTMLInputElement).value));
      this.render();
    });
    // Content buttons only: the window header's (close, controls) also carry a `data-action`, without
    // `data-set` — a click on the close cross emptied set NaN. The header isn't redrawn: adding a listener there on
    // every draw stacked them.
    for ( const button of el.querySelectorAll<HTMLElement>(".ddu-weapon-sets button[data-action][data-set]") ) {
      button.addEventListener("click", async ev => {
        const button = ev.currentTarget as HTMLElement;
        const set = Number(button.dataset.set);
        if ( button.dataset.action === "hold" ) await this.bar.selectWeaponSet(set);
        else {
          await this.bar.setWeaponSlot(set, 1, null);
          await this.bar.setWeaponSlot(set, 0, null);
        }
        this.render();
      });
    }
  }

  /** Drag and drop handlers, set once on the window (its content is replaced on every draw, the window isn't). */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    const el = this.element;
    // Drag: from the pool or a slot — an item's Foundry drag data (a sheet understands it too), plus the source slot
    // for a slot.
    el.addEventListener("dragstart", ev => {
      const from = (ev.target as HTMLElement).closest?.<HTMLElement>(".ddu-weapon-sets__slot[draggable], .ddu-weapon-sets__item[draggable]");
      if ( !from ) return;
      const slot = from.classList.contains("ddu-weapon-sets__slot") ? { set: Number(from.dataset.set), hand: Number(from.dataset.hand) } : null;
      const item = slot ? resolveRef(this.actor, this.bar.layout!.weapons.sets[slot.set]?.[slot.hand])?.item : this.actor?.items.get(from.dataset.item ?? "");
      if ( !item ) return;
      if ( !ev.dataTransfer ) return;
      ev.dataTransfer.effectAllowed = "move";
      ev.dataTransfer.setData("text/plain", JSON.stringify({ type: "Item", uuid: item.uuid, dduWeaponSlot: slot }));
    });
    const targetOf = ev => (ev.target as HTMLElement).closest?.<HTMLElement>(".ddu-weapon-sets__slot:not(.ddu-blocked), [data-part=pool]");
    el.addEventListener("dragover", ev => {
      const target = targetOf(ev);
      if ( !target || !this.bar.canArrange ) return;
      ev.preventDefault();
      for ( const x of el.querySelectorAll<HTMLElement>(".ddu-drop") ) x.classList.remove("ddu-drop");
      target.classList.add("ddu-drop");
    });
    el.addEventListener("dragleave", ev => (ev.target as HTMLElement).closest?.<HTMLElement>(".ddu-drop")?.classList.remove("ddu-drop"));
    el.addEventListener("drop", ev => this.#onDrop(ev));
  }

  async #onDrop(ev) {
    const target = (ev.target as HTMLElement).closest?.<HTMLElement>(".ddu-weapon-sets__slot:not(.ddu-blocked), [data-part=pool]");
    for ( const x of this.element.querySelectorAll<HTMLElement>(".ddu-drop") ) x.classList.remove("ddu-drop");
    if ( !target || !this.bar.canArrange ) return;
    ev.preventDefault();
    ev.stopPropagation();
    // A cell dragged from the bar: dropped here, it isn't "dropped outside the bar" (which would remove it from the grid).
    this.bar.dropped = true;
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(ev) as
      { uuid?: string, dduWeaponSlot?: { set: number, hand: number } | null } | null;
    const from = data?.dduWeaponSlot ?? null;
    if ( target.dataset.part === "pool" ) {
      if ( from ) await this.bar.setWeaponSlot(from.set, from.hand, null);
      return this.render();
    }
    const doc = data?.uuid ? await fromUuid(data.uuid) : null;
    const item = (doc instanceof Item) ? doc : (doc as { item?: Item.Implementation } | null)?.item;
    if ( !item || (item.parent !== this.actor) ) return ui.notifications.warn(loc("Bar.NotOwnedItem"));
    await this.bar.setWeaponSlot(Number(target.dataset.set), Number(target.dataset.hand), `Item.${item.id}`);
    this.render();
  }
}
