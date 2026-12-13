/** What the panel opens from: the bar (its actor), or the party portraits (the actor it is opened for) */
export interface D20Host { actor?: Actor.Implementation | null; element: HTMLElement }
/**
 * The d20 button's panel: ability checks, saving throws, skills, initiative and concentration, rolled through the actor's
 * dnd5e 6 API (rollAbilityCheck, rollSavingThrow, rollSkill, rollConcentration, rollInitiativeDialog), so midi handles them
 * as any roll. Labels come from CONFIG.DND5E (translated with the system). Shift+click: no dialog; Alt / Ctrl: advantage /
 * disadvantage (read by dnd5e).
 *
 * A frameless ApplicationV2 inside its host's element: the bar's (above its d20 button; the bar keeps it across its own
 * redraws) or the party's (beside the hovered portrait, for that character).
 */
import { loc } from "../shared.js";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const signed = n => (n >= 0 ? `+${n}` : String(n));

export class D20Panel extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "ddu-d20",
    classes: ["ddu-d20", "ddu-frame", "ddu-frame--panel"],
    window: { frame: false, positioned: false },
    actions: { d20Roll: D20Panel.#onRoll }
  };

  host: D20Host;
  /** What it opens from (positioned against it): the d20 button, or a portrait */
  anchor: HTMLElement | null = null;
  /** Above the anchor (the bar), or beside it on the side away from the screen's edge (the party) */
  placement: "above" | "beside";
  /** The character it is open for, when not its host's */
  for: Actor.Implementation | null = null;

  /** The pointer entering and leaving the panel (the party keeps it open while the pointer is on it or its portrait) */
  hover: { enter(): void, leave(event: PointerEvent): void } | undefined;

  constructor(host: D20Host, options: { placement?: "above" | "beside", id?: string, hover?: D20Panel["hover"] } = {}) {
    super(options.id ? { id: options.id } : {});
    this.host = host;
    this.placement = options.placement ?? "above";
    this.hover = options.hover;
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    if ( !this.hover ) return;
    this.element.addEventListener("pointerenter", () => this.hover?.enter());
    this.element.addEventListener("pointerleave", event => this.hover?.leave(event));
  }

  get actor(): Actor.Implementation | null | undefined { return this.for ?? this.host.actor; }

  /** Open for this character beside this element (the party's portraits) */
  openFor(actor: Actor.Implementation, anchor: HTMLElement) {
    if ( this.rendered && this.for === actor && this.anchor === anchor ) return;
    this.for = actor;
    this.anchor = anchor;
    void this.render({ force: true });
  }

  /** Open from this button, or close if open */
  toggle(anchor: HTMLElement) {
    if ( this.rendered ) return void this.close();
    this.anchor = anchor;
    void this.render({ force: true });
  }

  close(options = {}) {
    return super.close({ animate: false, ...options });
  }

  async _renderHTML() {
    const actor = this.actor;
    if ( !actor ) return [];
    const abilities = CONFIG.DND5E.abilities;
    const skills = CONFIG.DND5E.skills;
    const sys = actor.system;
    const abilityRows = Object.entries(abilities).map(([id, a]) => {
      // @ts-expect-error no dnd5e types
      const data = sys.abilities?.[id];
      if ( !data ) return "";
      return `<li><button type="button" data-action="d20Roll" data-roll="check" data-key="${id}">
          <span>${esc(game.i18n.localize(a.label))}</span><b>${signed(data.mod ?? 0)}</b></button></li>`;
    }).join("");
    const saveRows = Object.entries(abilities).map(([id, a]) => {
      // @ts-expect-error no dnd5e types
      const data = sys.abilities?.[id];
      if ( !data ) return "";
      const prof = data.proficient ? " ddu-d20--prof" : "";
      return `<li><button type="button" class="${prof}" data-action="d20Roll" data-roll="save" data-key="${id}">
          <span>${esc(game.i18n.localize(a.label))}</span><b>${signed(data.save?.value ?? data.save ?? data.mod ?? 0)}</b></button></li>`;
    }).join("");
    // Skills by name, as a sheet lists them (each with the ability it is rolled with)
    const listed: { id: string, label: string, ability: string, data: { value?: number, passive?: number, total?: number, mod?: number } }[] = [];
    for ( const [id, s] of Object.entries(skills) ) {
      // @ts-expect-error no dnd5e types
      const data = sys.skills?.[id];
      if ( data ) listed.push({ id, label: game.i18n.localize(s.label), ability: data.ability ?? s.ability, data });
    }
    listed.sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));
    const skillRows = listed.map(({ id, label, ability, data }) => {
      const prof = (data.value ?? 0) >= 2 ? " ddu-d20--expert" : (data.value ?? 0) >= 1 ? " ddu-d20--prof" : "";
      return `<li><button type="button" class="${prof}" data-action="d20Roll" data-roll="skill" data-key="${id}"
          data-tooltip="${esc(loc("D20.Passive", { value: data.passive ?? "" }))}">
          <span>${esc(label)} <small>${esc(abilities[ability]?.abbreviation ?? ability)}</small></span>
          <b>${signed(data.total ?? data.mod ?? 0)}</b></button></li>`;
    }).join("");

    // @ts-expect-error no dnd5e types
    const ac = sys.attributes?.ac?.value;
    // @ts-expect-error no dnd5e types
    const dc = sys.attributes?.spell?.dc;
    // @ts-expect-error no dnd5e types
    const concentration = !!sys.attributes?.concentration;
    const template = document.createElement("template");
    template.innerHTML = `<header>${esc(actor.name)}
        ${ac ? `<span>${esc(loc("Bar.AC"))} ${ac}</span>` : ""}${dc ? `<span>${esc(loc("D20.SpellDC"))} ${dc}</span>` : ""}</header>
      <div class="ddu-d20__cols">
        <section><h4>${esc(loc("D20.Checks"))}</h4><ul>${abilityRows}</ul>
          <h4>${esc(loc("D20.Other"))}</h4><ul>
            <li><button type="button" data-action="d20Roll" data-roll="initiative"><span>${esc(loc("D20.Initiative"))}</span></button></li>
            ${concentration ? `<li><button type="button" data-action="d20Roll" data-roll="concentration">
              <span>${esc(loc("D20.Concentration"))}</span></button></li>` : ""}
          </ul></section>
        <section><h4>${esc(loc("D20.Saves"))}</h4><ul>${saveRows}</ul></section>
        <section class="ddu-d20__skills"><h4>${esc(loc("D20.Skills"))}</h4><ul>${skillRows}</ul></section>
      </div>`;
    return [...template.content.childNodes];
  }

  _replaceHTML(result: Node[], content: HTMLElement) {
    content.replaceChildren(...result);
  }

  /** Inside its host's element */
  async _insertElement(element: HTMLElement) {
    this.host.element.append(element);
  }

  /** Above its button and aligned with it (the bar), or beside the portrait, kept on screen (the party) */
  async _onRender(context, options) {
    await super._onRender(context, options);
    if ( !this.anchor ) return;
    const a = this.anchor.getBoundingClientRect();
    const b = this.host.element.getBoundingClientRect();
    const style = this.element.style;
    if ( this.placement === "above" ) {
      style.left = `${Math.max(0, a.left - b.left)}px`;
      style.bottom = `${b.bottom - a.top + 8}px`;
      return;
    }
    // Against the screen (fixed), so a scrolling host doesn't clip it
    this.element.classList.add("ddu-d20--beside");
    const panel = this.element.getBoundingClientRect();
    const toRight = a.left + a.width / 2 < window.innerWidth / 2;
    const x = toRight ? a.right + 8 : a.left - 8 - panel.width;
    const y = Math.min(Math.max(8, a.top), window.innerHeight - panel.height - 8);
    style.left = `${Math.round(Math.max(8, x))}px`;
    style.top = `${Math.round(y)}px`;
    style.bottom = "auto";
  }

  static async #onRoll(this: D20Panel, event: PointerEvent, button: HTMLElement) {
    const actor = this.actor;
    if ( !actor?.isOwner ) return;
    const key = button.dataset.key;
    const dialog = { configure: !event.shiftKey };
    switch ( button.dataset.roll ) {
      // @ts-expect-error no dnd5e types
      case "check": return actor.rollAbilityCheck({ ability: key, event }, dialog);
      // @ts-expect-error no dnd5e types
      case "save": return actor.rollSavingThrow({ ability: key, event }, dialog);
      // @ts-expect-error no dnd5e types
      case "skill": return actor.rollSkill({ skill: key, event }, dialog);
      // @ts-expect-error no dnd5e types
      case "concentration": return actor.rollConcentration({ event }, dialog);
      // @ts-expect-error no dnd5e types
      case "initiative": return actor.rollInitiativeDialog({ event });
    }
  }
}
