/**
 * Portrait shared by the bar (round), the party and the strip (vertical cards): image, red veil for
 * lost HP, HP as numbers, death saves, flash when HP changes.
 *
 * A plain DOM component (not an application): each area creates its own and places them where it wants.
 * Live instances are tracked so they refresh when their actor changes (runtime/portraits).
 * Stable classes for theming: .ddu-frame, .ddu-frame--portrait, etc.
 */
import { veilFor, changeOf } from "../core/health.js";
import { healthOf, deathSavesOf, isDead, portraitImage, healthPolicyFor, sideOf } from "../adapter/actor.js";
import { wardsOf, climbOf } from "../adapter/engine.js";
import { setStill } from "../adapter/media.js";
import { climbBadge } from "../core/climb.js";
import { loc, setting } from "../shared.js";

const live = new Set<Portrait>();

export interface PortraitOptions {
  actor?: Actor.Implementation | null;
  token?: TokenDocument.Implementation | null;
  shape?: "round" | "card";
  showSide?: boolean;
  policy?: string | null;
  label?: string | null;
  img?: string | null;
}

export class Portrait {
  token: TokenDocument.Implementation | null;
  actor: Actor.Implementation | null;
  shape: "round" | "card";
  showSide: boolean;
  policy: string | null;
  label: string | null;
  img: string | null;
  element: HTMLElement;
  health: ReturnType<typeof healthOf>;

  /**
   * @param {object} options
   * @param {Actor} [options.actor]
   * @param {TokenDocument} [options.token]   Takes precedence: an unlinked token has its own actor.
   * @param {"round"|"card"} [options.shape]
   * @param {boolean} [options.showSide]      Frame coloured by disposition (strip).
   * @param {string} [options.policy]         Forced HP policy ("exact"...); else by permissions.
   * @param {string} [options.label]          Name for the image (e.g. "???" for a creature with a hidden
   *                                          name); else the token's or actor's.
   * @param {string} [options.img]            Image shown when there is neither token nor actor: an engine
   *                                          initiative event (a trap, a lair action), which is not a creature.
   */
  constructor({ actor, token, shape = "card", showSide = false, policy = null, label = null, img = null }: PortraitOptions = {}) {
    this.token = token ?? null;
    this.actor = token?.actor ?? actor ?? null;
    this.shape = shape;
    this.showSide = showSide;
    this.policy = policy;
    this.label = label;
    this.img = img;
    this.element = this.#build();
    this.health = null;
    this.refresh({ flash: false });
    live.add(this);
  }

  /** The actor actually shown (for areas that filter updates). */
  get subject() {
    return this.token?.actor ?? this.actor;
  }

  #build() {
    const el = document.createElement("div");
    el.className = `ddu-portrait ddu-portrait--${this.shape} ddu-frame ddu-frame--portrait`;
    el.innerHTML = `
      <div class="ddu-portrait__image"><img alt="" draggable="false"></div>
      <div class="ddu-portrait__veil"></div>
      <div class="ddu-portrait__flash"></div>
      <i class="ddu-portrait__skull fa-solid fa-skull"></i>
      <div class="ddu-portrait__hp"></div>
      <div class="ddu-portrait__ward" hidden></div>
      <div class="ddu-portrait__climb" hidden></div>
      <div class="ddu-portrait__death"></div>`;
    // Once the flash has played, remove its class: otherwise the browser replays it whenever the portrait is re-inserted
    // (the party redraws on every move in combat, flashing green or red).
    el.addEventListener("animationend", () => el.classList.remove("ddu-flash--damage", "ddu-flash--heal"));
    return el;
  }

  /** Re-reads the actor and updates the DOM. `flash`: animate an HP change. */
  refresh({ flash = true }: { flash?: boolean } = {}) {
    const actor = this.subject;
    const el = this.element;
    if ( !actor ) {
      // An initiative event (DAS · Loot & Trade's trap) has neither token nor actor: its image alone, no HP;
      // without an image, nothing (the portrait used to always hide, so its card was missing from the strip).
      el.hidden = !this.img;
      if ( this.img ) this.#renderEvent();
      return;
    }
    el.hidden = false;
    el.classList.remove("ddu-portrait--event");

    const img = el.querySelector<HTMLImageElement>(".ddu-portrait__image img")!;
    const src = portraitImage(actor, this.token, setting("portraitImage"));
    // Video token (JB2A): its still thumbnail, the actor's image meanwhile; never the video in the <img>.
    setStill(img, src, actor.img);
    img.alt = this.label ?? this.token?.name ?? actor.name;

    if ( this.showSide ) el.dataset.side = sideOf(this.token ?? actor.prototypeToken);

    const health = healthOf(actor);
    const view = health
      ? veilFor(health, this.policy ?? healthPolicyFor(actor, setting("enemyHealth")))
      : { tier: "unhurt", veil: 0, numbers: false, label: false };
    const dead = isDead(actor);
    el.dataset.tier = dead ? "dead" : view.tier;
    el.style.setProperty("--ddu-veil", String(dead ? 1 : view.veil));

    const hp = el.querySelector<HTMLElement>(".ddu-portrait__hp")!;
    // Tiers mode: the tier in words instead of numbers ("Wounded", "Down", "Dead").
    const label = health && !view.numbers && (view.label || dead) ? loc(`Portrait.Tier.${dead ? "dead" : view.tier}`) : null;
    hp.hidden = !(health && (view.numbers || label));
    hp.classList.toggle("ddu-portrait__hp--tier", !!label);
    if ( label ) {
      hp.textContent = label;
      hp.classList.remove("ddu-portrait__hp--temp");
    }
    else if ( health && view.numbers ) {
      // Temp HP shown inline after: a tooltip never opened (the number ignores the mouse).
      hp.textContent = `${health.value}/${health.max}`;
      if ( health.temp > 0 ) {
        const temp = document.createElement("span");
        temp.className = "ddu-portrait__temp";
        temp.textContent = ` +${health.temp}`;
        hp.append(temp);
      }
      hp.classList.toggle("ddu-portrait__hp--temp", health.temp > 0);
    }

    // Arcane Ward (engine pool): a bubble with its points, where HP shows as numbers.
    const ward = el.querySelector<HTMLElement>(".ddu-portrait__ward")!;
    const wards = (health && view.numbers && !dead) ? wardsOf(actor) : [];
    ward.hidden = !wards.length;
    if ( wards.length ) {
      ward.textContent = String(wards.reduce((n, w) => n + w.value, 0));
      ward.dataset.tooltip = wards.map(w => loc("Portrait.Ward", { name: w.name, value: w.value, max: w.max })).join(" · ");
      ward.classList.toggle("ddu-portrait__ward--empty", wards.every(w => w.value <= 0));
    }

    this.#renderClimb(actor);
    this.#renderDeath(deathSavesOf(actor));

    if ( flash && health ) {
      const change = changeOf(this.health, health);
      if ( change ) this.#flash(change);
    }
    this.health = health;
  }

  /**
   * On a wall or ceiling (engine climbing), a bottom-left badge with the height above the ground. Uses the portrait's
   * token, else the actor's on the viewed scene (the bar and the party show an actor).
   */
  #renderClimb(actor) {
    const el = this.element.querySelector<HTMLElement>(".ddu-portrait__climb")!;
    const token = this.token ?? actor.getActiveTokens?.(false, true)?.find(t => t.parent === canvas?.scene) ?? null;
    const badge = climbBadge(token ? climbOf(token) : null);
    el.hidden = !badge;
    if ( !badge ) return;
    el.dataset.kind = badge.kind;
    el.innerHTML = `<i class="fa-solid ${badge.icon}"></i>`;
    el.dataset.tooltip = loc(badge.key, { height: badge.height, units: badge.units });
  }

  /** An initiative event: its image and name, none of a creature's parts (HP, veil, death, ward, climbing). */
  #renderEvent() {
    const el = this.element;
    el.classList.add("ddu-portrait--event");
    const img = el.querySelector<HTMLImageElement>(".ddu-portrait__image img")!;
    setStill(img, this.img ?? "", null);
    img.alt = this.label ?? "";
    if ( this.showSide ) el.dataset.side = "neutral";   // neither ally nor enemy: the theme's neutral frame
    el.dataset.tier = "unhurt";
    el.style.setProperty("--ddu-veil", "0");
    for ( const part of el.querySelectorAll<HTMLElement>(".ddu-portrait__hp, .ddu-portrait__ward, .ddu-portrait__climb, .ddu-portrait__death") ) part.hidden = true;
    this.health = null;
  }

  #renderDeath(saves) {
    const box = this.element.querySelector<HTMLElement>(".ddu-portrait__death")!;
    box.hidden = !saves;
    if ( !saves ) return;
    const pips = (n, kind) => Array.from({ length: 3 }, (_, i) =>
      `<span class="ddu-pip ddu-pip--${kind}${i < n ? " ddu-pip--on" : ""}"></span>`).join("");
    box.innerHTML = `<span class="ddu-death ddu-death--success">${pips(saves.success, "success")}</span>`
      + `<span class="ddu-death ddu-death--failure">${pips(saves.failure, "failure")}</span>`;
  }

  #flash(kind) {
    const el = this.element;
    el.classList.remove("ddu-flash--damage", "ddu-flash--heal");
    void el.offsetWidth; // restart the animation
    el.classList.add(`ddu-flash--${kind}`);
  }

  destroy() {
    live.delete(this);
    this.element.remove();
  }

  /** Refreshes an actor's portraits (or all). Called by hooks (runtime/portraits). */
  static refreshFor(actor, options?: { flash?: boolean }) {
    for ( const p of live ) {
      if ( !p.element.isConnected ) { live.delete(p); continue; }
      if ( !actor || p.subject === actor || p.subject?.id === actor.id ) p.refresh(options);
    }
  }

  /** Refreshes a token's portraits (image, name, disposition). */
  static refreshToken(tokenDoc) {
    for ( const p of live ) {
      if ( p.token === tokenDoc || (p.token?.id === tokenDoc.id) ) p.refresh({ flash: false });
    }
  }
}
