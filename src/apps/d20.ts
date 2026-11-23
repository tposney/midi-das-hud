import type { Bar } from "./bar.js";
/**
 * The d20 button's panel: ability checks, saving throws, skills, initiative and concentration, rolled through the actor's
 * dnd5e 6 API (rollAbilityCheck, rollSavingThrow, rollSkill, rollConcentration, rollInitiativeDialog), so midi handles them
 * as any roll. Labels come from CONFIG.DND5E (translated with the system). Shift+click: no dialog; Alt / Ctrl: advantage /
 * disadvantage (read by dnd5e).
 *
 * A frameless ApplicationV2 inside the bar's element (its CSS places it against the bar, and keeps the bar opaque while it is
 * open); the bar keeps it across its own redraws.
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

  bar: Bar;
  /** The d20 button it opens from (positioned against it) */
  anchor: HTMLElement | null = null;

  constructor(bar: Bar, options = {}) {
    super(options);
    this.bar = bar;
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
    const actor = this.bar.actor;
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
    // Skills grouped by ability
    const groups: Record<string, { id: string, s: { label: string }, data: { value?: number, passive?: number, total?: number, mod?: number } }[]> = {};
    for ( const [id, s] of Object.entries(skills) ) {
      // @ts-expect-error no dnd5e types
      const data = sys.skills?.[id];
      if ( !data ) continue;
      (groups[data.ability ?? s.ability] ??= []).push({ id, s, data });
    }
    const skillRows = Object.keys(abilities).filter(a => groups[a]).map(a => groups[a].map(({ id, s, data }) => {
      const prof = (data.value ?? 0) >= 2 ? " ddu-d20--expert" : (data.value ?? 0) >= 1 ? " ddu-d20--prof" : "";
      return `<li><button type="button" class="${prof}" data-action="d20Roll" data-roll="skill" data-key="${id}"
          data-tooltip="${esc(loc("D20.Passive", { value: data.passive ?? "" }))}">
          <span>${esc(game.i18n.localize(s.label))} <small>${esc(abilities[a]?.abbreviation ?? a)}</small></span>
          <b>${signed(data.total ?? data.mod ?? 0)}</b></button></li>`;
    }).join("")).join("");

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

  /** Inside the bar's element */
  async _insertElement(element: HTMLElement) {
    this.bar.element.append(element);
  }

  /** Above its button, aligned with it */
  async _onRender(context, options) {
    await super._onRender(context, options);
    if ( !this.anchor ) return;
    const a = this.anchor.getBoundingClientRect();
    const b = this.bar.element.getBoundingClientRect();
    this.element.style.left = `${Math.max(0, a.left - b.left)}px`;
    this.element.style.bottom = `${b.bottom - a.top + 8}px`;
  }

  static async #onRoll(this: D20Panel, event: PointerEvent, button: HTMLElement) {
    const actor = this.bar.actor;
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
