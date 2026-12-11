/**
 * The party: column of character portraits at the side.
 * Fixed-position DOM component (see #place).
 *
 * Per member: card portrait (veil, HP), crown on the controlled character, crossed swords if in combat,
 * effects column on the right (concentration first), raised hand, inspiration, player-colour border.
 * Their companions and summons follow, smaller. Portraits are kept between renders.
 */
import { Portrait } from "./portrait.js";
import { pipHtml, extraPips } from "./pip.js";

/** Token's protected hover handlers (core's own canvas hover), called to highlight a portrait's token */
type Hoverable = { _onHoverIn(event: Event, options?: object): void, _onHoverOut(event: Event): void, _canHover(user: User, event: Event): boolean };
import { markAwaited } from "./awaiting.js";
import { D20Panel } from "./d20.js";
import { orderMembers, moveMember, effectColumn } from "../core/party.js";
import {
  partyActors, companionsOf, ownerColor, currentActor, tokenOnScene, combatantOf, effectsOf, hasInspiration
} from "../adapter/party.js";
import { viewedCombat } from "../adapter/combat.js";
import { budgetOf, setHeroicOf, tokenMenuOf } from "../adapter/engine.js";
import { MODULE_ID, loc, setting, hudChosen } from "../shared.js";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/** The party column: a frameless ApplicationV2 in #interface, placed by #place after each render */
/** The smallest the party's portraits shrink to fit its room, before it scrolls */
const MIN_FIT = 0.5;

export class Party extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "ddu-party",
    tag: "section",
    classes: ["ddu-party"],
    window: { frame: false, positioned: false }
  };

  declare portraits: Map<string, Portrait>;
  declare highlighted: Token.Implementation | null;
  declare dragId: string | null | undefined;
  declare menu: foundry.applications.ux.ContextMenu<false> | undefined;
  declare onResize: (() => void) | undefined;
  declare onScroll: (() => void) | undefined;
  /** The roll panel (checks, saves, skills) opened by hovering a portrait of a character this user owns */
  declare rolls: D20Panel;
  #rollsOpen: ReturnType<typeof setTimeout> | undefined;
  #rollsClose: ReturnType<typeof setTimeout> | undefined;

  constructor(options = {}) {
    super(options);
    /** @type {Map<string, Portrait>} key: "a:<actorId>" or "t:<tokenId>" */
    this.portraits = new Map();
    this.highlighted = null;
    this.dragId = null;
    this.rolls = new D20Panel({ element: document.getElementById("interface") ?? document.body }, {
      id: "ddu-party-d20", placement: "beside",
      hover: { enter: () => clearTimeout(this.#rollsClose), leave: event => this.#rollsLeft(event.relatedTarget) }
    });
  }

  /** Hovering a portrait: its roll panel after a moment, for a character this user owns (the GM: any) */
  #rollsHover(li: HTMLElement | null) {
    clearTimeout(this.#rollsOpen);
    if ( !li ) return;
    const actor = this.#resolve(li)?.actor;
    if ( !actor?.isOwner ) return;
    clearTimeout(this.#rollsClose);
    this.#rollsOpen = setTimeout(() => this.rolls.openFor(actor, li), this.rolls.rendered ? 0 : 300);
  }

  /** The pointer left a portrait or the panel: closed unless it went to the other */
  #rollsLeft(to: EventTarget | null) {
    clearTimeout(this.#rollsOpen);
    const el = to as HTMLElement | null;
    if ( el && (this.rolls.element?.contains(el) || el.closest?.(".ddu-party__member") === this.rolls.anchor) ) return;
    clearTimeout(this.#rollsClose);
    this.#rollsClose = setTimeout(() => { if ( this.rolls.rendered ) void this.rolls.close(); }, 250);
  }

  async _insertElement(element) {
    (document.getElementById("interface") ?? document.body).append(element);
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.#listen();
    this.menu ??= this.#contextMenu();
    this.onResize ??= foundry.utils.debounce(() => this.place(), 50);
    window.addEventListener("resize", this.onResize);
    this.onScroll ??= () => this.#arrows();
    this.element.addEventListener("scroll", this.onScroll, { passive: true });
  }

  /**
   * Fixed position, within the room it has. On the left (automatic): **against the screen edge**, between the last
   * scene control button and the players list, centred there when it is shorter; beside the controls (#ui-left's 2nd
   * column) only when that room can't hold its toggle and one member at the smallest size. "Always at the edge":
   * centred on the screen, over the controls. "Beside": in that column. On the right: against the sidebar. Too tall
   * for its room, it shrinks its portraits (down to MIN_FIT), then scrolls (#arrows).
   */
  #place() {
    const element = this.element;
    const style = element.style;
    const margin = 8;
    let left: string | null = null, top = margin, bottom = window.innerHeight - margin, edge = false;
    if ( element.classList.contains("ddu-party--right") ) {
      const sidebar = document.getElementById("sidebar")?.getBoundingClientRect();
      style.left = "";
      style.right = `${Math.round(sidebar ? window.innerWidth - sidebar.left + margin : 16)}px`;
    } else {
      style.right = "";
      // Actual bottom of the scene controls: the last displayed button, not the element (which stretches).
      let controlsBottom = 0;
      for ( const b of document.querySelectorAll<HTMLElement>("#scene-controls button") ) {
        const r = b.getBoundingClientRect();
        if ( r.height ) controlsBottom = Math.max(controlsBottom, r.bottom);
      }
      const players = document.getElementById("players")?.getBoundingClientRect();
      if ( players?.height ) bottom = players.top - margin;
      const placement = setting("partyPlacement");
      const below = { top: controlsBottom + margin, bottom };
      edge = placement === "edge" || (placement === "auto" && below.bottom - below.top >= this.#minimumHeight());
      if ( placement === "auto" && edge ) top = below.top;
      if ( placement === "edge" ) bottom = window.innerHeight - margin;
      const column = document.getElementById("ui-left-column-2")?.getBoundingClientRect();
      left = edge ? "0px" : `${Math.round(column?.left ?? 104)}px`;
    }
    if ( left !== null ) style.left = left;
    element.classList.toggle("ddu-party--edge", edge);
    // Fit: full size if it fits, else portraits shrunk to the room (twice: the toggle and padding don't shrink)
    const room = Math.max(0, bottom - top);
    style.maxHeight = `${Math.round(room)}px`;
    let fit = 1;
    style.setProperty("--ddu-party-fit", "1");
    for ( let pass = 0; pass < 2 && element.scrollHeight > room + 1 && fit > MIN_FIT; pass++ ) {
      fit = Math.max(MIN_FIT, fit * room / element.scrollHeight);
      style.setProperty("--ddu-party-fit", fit.toFixed(3));
    }
    element.classList.toggle("ddu-party--compact", fit < 0.8);
    const height = Math.min(element.scrollHeight, room);
    style.top = `${Math.round(Math.max(top, Math.min((window.innerHeight - height) / 2, bottom - height)))}px`;
    this.#arrows();
  }

  /** The least room the column takes at the edge: its toggle and one member at the smallest size */
  #minimumHeight() {
    const scale = Number(this.element.style.getPropertyValue("--ddu-scale")) || 1;
    return (24 + 20 + 4 + 96 * MIN_FIT + 4) * scale;
  }

  /** The scroll arrows: shown at an end with more beyond it */
  #arrows() {
    const element = this.element;
    const more = element.scrollHeight > element.clientHeight + 1;
    element.classList.toggle("ddu-party--more-above", more && element.scrollTop > 1);
    element.classList.toggle("ddu-party--more-below", more && element.scrollTop + element.clientHeight < element.scrollHeight - 1);
  }

  /** Scroll by about one member */
  #scrollBy(direction: 1 | -1) {
    const member = this.element.querySelector(".ddu-party__member")?.getBoundingClientRect().height ?? 80;
    this.element.scrollBy({ top: direction * member, behavior: "smooth" });
  }

  /** Side change: redrawn on the other side (#place) */
  reattach() {
    void this.render();
  }

  scheduleRender = foundry.utils.debounce(() => this.render(), 30);

  async _renderHTML() {
    this.element.classList.toggle("ddu-party--right", setting("partyPosition") === "right");
    const combat = viewedCombat();
    const show = hudChosen("party") && setting("partyPosition") !== "hidden"
      && !(setting("partyHideInCombat") && combat?.started);
    const actors = show ? partyActors({ mode: setting("partyMembers"), connectedOnly: setting("partyConnectedOnly") }) : [];
    this.element.hidden = !actors.length;

    const members = new Set(actors);
    const mine = game.user.character ?? null;
    const ordered = orderMembers(actors.map(a => ({ id: a.id ?? "", name: a.name, actor: a })),
      setting("partyOrder") ?? [], mine?.id ?? null);
    const current = currentActor();

    // Build the entry list (members, then their companions) before reusing the portraits.
    const entries: { key: string, actor: Actor.Implementation, token: TokenDocument.Implementation | null, companion: boolean, of?: Actor.Implementation }[] = [];
    for ( const { actor } of ordered ) {
      entries.push({ key: `a:${actor.id}`, actor, token: null, companion: false });
      if ( setting("partyCompanions") ) {
        for ( const token of companionsOf(actor, members) ) {
          if ( token.actor ) entries.push({ key: `t:${token.id}`, actor: token.actor, token, companion: true, of: actor });
        }
      }
    }
    const keep = new Set(entries.map(e => e.key));
    for ( const [key, p] of this.portraits ) {
      if ( !keep.has(key) ) { p.destroy(); this.portraits.delete(key); }
    }

    if ( !entries.length ) return [];
    // Button at the top of the column: collapse the party (only the button remains) or expand it. Client setting.
    const collapsed = !!setting("partyCollapsed");
    this.element.classList.toggle("ddu-party--collapsed", collapsed);
    const left = setting("partyPosition") !== "right";
    const icon = collapsed ? "fa-users" : (left ? "fa-chevron-left" : "fa-chevron-right");
    const toggle = document.createElement("template");
    toggle.innerHTML = `<button type="button" class="ddu-party__toggle" data-tooltip="${
      esc(loc(collapsed ? "Party.Show" : "Party.Hide"))}"><i class="fa-solid ${icon}"></i></button>`;
    if ( collapsed ) return [toggle.content.firstElementChild];
    const list = document.createElement("ol");
    list.className = "ddu-party__list";
    for ( const entry of entries ) list.append(this.#member(entry, combat, current));
    const arrow = (direction: "up" | "down") => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `ddu-party__scroll ddu-party__scroll--${direction}`;
      button.innerHTML = `<i class="fa-solid fa-chevron-${direction}"></i>`;
      button.addEventListener("click", event => { event.stopPropagation(); this.#scrollBy(direction === "up" ? -1 : 1); });
      return button;
    };
    return [toggle.content.firstElementChild, arrow("up"), list, arrow("down")];
  }

  _replaceHTML(result, content) {
    // Redrawn every turn: the scroll position stays
    const scrollTop = this.element?.scrollTop ?? 0;
    content.replaceChildren(...result);
    if ( this.element ) this.element.scrollTop = scrollTop;
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.markAwaited();
    this.#place();    // after drawing: placement depends on the column's height
  }

  /** The hourglass on the portrait of whoever the table is waiting for (from the engine), without redrawing the column. */
  markAwaited() {
    if ( this.element ) markAwaited(this.element, ".ddu-party__member", ".ddu-party__frame");
  }

  /** Re-place the column (scene controls changed, window resized). */
  place() {
    if ( this.element && !this.element.hidden ) this.#place();
  }

  /* -------------------------------------------- */

  #member({ key, actor, token, companion }, combat, current) {
    const li = document.createElement("li");
    li.className = "ddu-party__member";
    li.classList.toggle("ddu-party__member--companion", companion);
    li.dataset.key = key;
    li.dataset.actorId = actor.id;
    if ( token ) li.dataset.tokenId = token.id;
    // Drag: the GM reorders the party; a player places their character's token if it isn't on the scene yet.
    // Never a companion or summon: their token already exists, core would place a duplicate.
    if ( game.user.isGM && !companion ) li.draggable = true;
    else if ( actor.isOwner && !companion && !tokenOnScene(actor) ) li.draggable = true;

    const color = ownerColor(actor);
    if ( color ) li.style.setProperty("--ddu-player", String(color));

    // Combat: in combat (swords), their turn (gold border), already acted this round.
    const combatant = combatantOf(actor, combat);
    const index = combatant ? combat.turns.indexOf(combatant) : -1;
    li.classList.toggle("ddu-party__member--combat", !!combatant);
    li.classList.toggle("ddu-party__member--turn", !!combatant && combat.started && index === combat.turn);
    li.classList.toggle("ddu-party__member--played", !!combatant && combat.started && index < combat.turn);
    li.classList.toggle("ddu-party__member--current", !companion && current?.id === actor.id);

    let portrait = this.portraits.get(key);
    if ( portrait ) portrait.refresh();
    else {
      portrait = new Portrait({
        actor, token, shape: "card", policy: setting("partyHealthExact") ? "exact" : null
      });
      portrait.element.classList.add("ddu-portrait--party");
      this.portraits.set(key, portrait);
    }

    const frame = document.createElement("div");
    frame.className = "ddu-party__frame";
    frame.append(portrait.element);
    if ( !companion ) {
      frame.insertAdjacentHTML("beforeend", '<i class="ddu-party__crown fa-solid fa-crown"></i>'
        + '<i class="ddu-party__swords fa-solid fa-swords"></i>');
      if ( actor.getFlag(MODULE_ID, "away") ) {
        li.classList.add("ddu-party__member--away");
        frame.insertAdjacentHTML("beforeend",
          `<span class="ddu-party__away" data-tooltip="${esc(loc("Party.Away"))}">Zzz</span>`);
      }
      if ( actor.getFlag(MODULE_ID, "handRaised") ) {
        frame.insertAdjacentHTML("beforeend",
          `<i class="ddu-party__hand fa-solid fa-hand" data-tooltip="${esc(loc("Party.HandRaised"))}"></i>`);
      }
      // The GM sees each player character's star, dimmed without Inspiration; a click gives or removes it.
      const inspired = hasInspiration(actor);
      const gm = game.user.isGM && ((actor.type as string) === "character");
      if ( inspired || gm ) {
        const tip = gm ? loc(inspired ? "Party.InspirationRemove" : "Party.InspirationGive") : loc("Party.Inspiration");
        frame.insertAdjacentHTML("beforeend", `<i class="ddu-party__inspiration ${inspired ? "fa-solid" : "fa-regular ddu-party__inspiration--off"}`
          + `${gm ? " ddu-party__inspiration--gm" : ""} fa-star" data-tooltip="${esc(tip)}"></i>`);
      }
      const budget = combatant && combat.started ? budgetOf(combatant) : null;
      if ( budget ) {
        const pip = (on, kind) => pipHtml(kind, { spent: !on });
        frame.insertAdjacentHTML("beforeend", `<span class="ddu-party__budget">${pip(budget.action, "action")}`
          + `${pip(budget.bonus, "bonus")}${pip(budget.reaction, "reaction")}${extraPips(budget.extra)}</span>`);
      }
    }
    li.append(frame);

    // Effects column on the right: concentration first, 3 shown + "+n".
    const { shown, rest, more } = effectColumn(effectsOf(actor), companion ? 1 : 3);
    if ( shown.length ) {
      const col = document.createElement("div");
      col.className = "ddu-party__effects";
      const none = game.i18n.localize("COMMON.None");
      col.innerHTML = shown.map(e => {
        const tip = e.duration && e.duration !== none ? `${e.name} (${e.duration})` : e.name;
        return `<img class="ddu-party__effect${e.concentration ? " ddu-party__effect--concentration" : ""}" `
          + `src="${esc(e.img)}" alt="" data-tooltip="${esc(tip)}">`;
      }).join("") + (more ? `<span class="ddu-party__more" data-tooltip="${esc(
        rest.map(e => e.name).join(", "))}">+${more}</span>` : "");
      li.append(col);
    }

    li.dataset.tooltip = token?.name ?? actor.name;
    li.dataset.tooltipDirection = setting("partyPosition") === "right" ? "LEFT" : "RIGHT";
    return li;
  }

  /* -------------------------------------------- */
  /*  Gestures                                    */
  /* -------------------------------------------- */

  #resolve(target) {
    const li = (target as HTMLElement | null)?.closest?.<HTMLElement>(".ddu-party__member");
    if ( !li ) return null;
    const token = li.dataset.tokenId ? canvas.scene?.tokens.get(li.dataset.tokenId) : null;
    const actor = token?.actor ?? game.actors.get(li.dataset.actorId ?? "");
    // `tokenOnScene` already returns a TokenDocument (`getActiveTokens(false, true)`): reading its `.document` gave nothing,
    // so a character's portrait had no click selection, "Target" or "Ping".
    return actor ? { li, actor, token: token ?? tokenOnScene(actor) ?? null } : null;
  }

  #listen() {
    const el = this.element;
    el.addEventListener("click", event => {
      if ( (event.target as HTMLElement).closest?.<HTMLElement>(".ddu-party__toggle") ) {
        return game.settings.set(MODULE_ID, "partyCollapsed", !setting("partyCollapsed"));
      }
      const r = this.#resolve(event.target);
      if ( !r ) return;
      if ( (event.target as HTMLElement).closest?.<HTMLElement>(".ddu-party__inspiration--gm") ) return setHeroicOf(r.actor, !hasInspiration(r.actor));
      const placeable = r.token?.object;
      if ( !placeable || !placeable.visible ) return;
      if ( r.actor.isOwner ) placeable.control({ releaseOthers: !(event.ctrlKey || event.metaKey || event.shiftKey) });
      canvas.animatePan({ x: placeable.center.x, y: placeable.center.y });
    });
    el.addEventListener("dblclick", event => {
      const r = this.#resolve(event.target);
      if ( r?.actor.testUserPermission(game.user, "OBSERVER") ) r.actor.sheet?.render(true);
    });
    el.addEventListener("pointerover", event => this.#onHover(event, true), { passive: true });
    el.addEventListener("pointerout", event => this.#onHover(event, false), { passive: true });

    // Drag: onto the canvas, core places the actor's token (Actor data); within the column,
    // the GM reorders the party.
    el.addEventListener("dragstart", event => {
      const r = this.#resolve(event.target);
      if ( !r ) return;
      if ( !r.li.draggable ) return event.preventDefault();
      this.dragId = r.li.classList.contains("ddu-party__member--companion") ? null : r.actor.id;
      event.dataTransfer!.effectAllowed = "copyMove";
      event.dataTransfer!.setData("text/plain", JSON.stringify({ type: "Actor", uuid: r.actor.uuid }));
    });
    el.addEventListener("dragover", event => {
      if ( !this.dragId || !game.user.isGM ) return;
      const li = (event.target as HTMLElement).closest?.<HTMLElement>(".ddu-party__member:not(.ddu-party__member--companion)");
      if ( !li ) return;
      event.preventDefault();
      this.#clearDropMarks();
      li.classList.add(this.#dropSide(event, li) === "before" ? "ddu-drop--before" : "ddu-drop--after");
    });
    el.addEventListener("drop", event => this.#onDrop(event));
    el.addEventListener("dragend", () => {
      this.dragId = null;
      this.#clearDropMarks();
    });
  }

  #onHover(event, entering) {
    const li = (event.target as HTMLElement).closest?.<HTMLElement>(".ddu-party__member");
    const related = (event.relatedTarget as HTMLElement | null)?.closest?.<HTMLElement>(".ddu-party__member");
    if ( li && related === li ) return;
    if ( entering ) this.#rollsHover(li);
    else if ( li ) this.#rollsLeft(event.relatedTarget);
    (this.highlighted as Hoverable | null)?._onHoverOut?.(event);
    this.highlighted = null;
    if ( !entering || !li ) return;
    const placeable = this.#resolve(li)?.token?.object;
    if ( placeable?.visible && placeable._canHover(game.user, event) ) {
      placeable._onHoverIn(event, { hoverOutOthers: true });
      this.highlighted = placeable;
    }
  }

  /** Hovering a token on the canvas: highlight its portrait. */
  onTokenHover(token, hovered) {
    const actorId = token.actor?.id;
    for ( const li of this.element.querySelectorAll<HTMLElement>(".ddu-party__member") ) {
      const match = li.dataset.tokenId ? li.dataset.tokenId === token.id : li.dataset.actorId === actorId;
      if ( match ) li.classList.toggle("ddu-party__member--hover", hovered);
    }
  }

  #dropSide(event, li) {
    const box = li.getBoundingClientRect();
    return event.clientY < box.top + (box.height / 2) ? "before" : "after";
  }

  #clearDropMarks() {
    for ( const li of this.element.querySelectorAll<HTMLElement>(".ddu-drop--before, .ddu-drop--after") ) {
      li.classList.remove("ddu-drop--before", "ddu-drop--after");
    }
  }

  async #onDrop(event) {
    const id = this.dragId;
    this.dragId = null;
    const li = (event.target as HTMLElement).closest?.<HTMLElement>(".ddu-party__member:not(.ddu-party__member--companion)");
    const side = li ? this.#dropSide(event, li) : null;
    this.#clearDropMarks();
    if ( !id || !li || !game.user.isGM ) return;
    event.preventDefault();
    event.stopPropagation();
    const visible = [...this.element.querySelectorAll<HTMLElement>(".ddu-party__member:not(.ddu-party__member--companion)")]
      .map(x => x.dataset.actorId);
    const from = visible.indexOf(id);
    let to = visible.indexOf(li.dataset.actorId) + (side === "after" ? 1 : 0);
    if ( from < to ) to -= 1;
    await game.settings.set(MODULE_ID, "partyOrder", moveMember(visible, id, to));
  }

  #contextMenu() {
    const resolve = target => this.#resolve(target);
    const base = [
      {
        label: "DDU.Party.Menu.Sheet", icon: '<i class="fa-solid fa-user"></i>',
        visible: t => !!resolve(t)?.actor.testUserPermission(game.user, "OBSERVER"),
        onClick: (_e, t) => resolve(t)?.actor.sheet?.render(true)
      },
      {
        label: "DDU.Party.Menu.Target", icon: '<i class="fa-solid fa-bullseye"></i>',
        visible: t => !!resolve(t)?.token?.object?.visible,
        onClick: (_e, t) => {
          const placeable = resolve(t)?.token?.object;
          placeable?.setTarget(!placeable.isTargeted, { releaseOthers: false });
        }
      },
      {
        label: "DDU.Party.Menu.RaiseHand", icon: '<i class="fa-solid fa-hand"></i>',
        visible: t => {
          const r = resolve(t);
          return !!r?.actor.isOwner && !r.li.classList.contains("ddu-party__member--companion")
            && !r.actor.getFlag(MODULE_ID, "handRaised");
        },
        onClick: (_e, t) => resolve(t)?.actor.setFlag(MODULE_ID, "handRaised", true)
      },
      {
        label: "DDU.Party.Menu.LowerHand", icon: '<i class="fa-regular fa-hand"></i>',
        visible: t => {
          const r = resolve(t);
          return !!(r?.actor.isOwner || game.user.isGM) && !!r?.actor.getFlag(MODULE_ID, "handRaised");
        },
        onClick: (_e, t) => resolve(t)?.actor.unsetFlag(MODULE_ID, "handRaised")
      },
      {
        label: "DDU.Party.Menu.Away", icon: '<i class="fa-solid fa-bed"></i>',
        visible: t => {
          const r = resolve(t);
          return !!(r?.actor.isOwner || game.user.isGM) && !r?.li.classList.contains("ddu-party__member--companion")
            && !r?.actor.getFlag(MODULE_ID, "away");
        },
        onClick: (_e, t) => resolve(t)?.actor.setFlag(MODULE_ID, "away", true)
      },
      {
        label: "DDU.Party.Menu.Back", icon: '<i class="fa-solid fa-mug-hot"></i>',
        visible: t => {
          const r = resolve(t);
          return !!(r?.actor.isOwner || game.user.isGM) && !!r?.actor.getFlag(MODULE_ID, "away");
        },
        onClick: (_e, t) => resolve(t)?.actor.unsetFlag(MODULE_ID, "away")
      },
      {
        label: "DDU.Party.Menu.GiveHeroic", icon: '<i class="fa-solid fa-star"></i>',
        visible: t => { const a = resolve(t)?.actor; return game.user.isGM && ((a?.type as string) === "character") && !hasInspiration(a); },
        onClick: (_e, t) => setHeroicOf(resolve(t)?.actor, true)
      },
      {
        label: "DDU.Party.Menu.RemoveHeroic", icon: '<i class="fa-regular fa-star"></i>',
        visible: t => { const a = resolve(t)?.actor; return game.user.isGM && ((a?.type as string) === "character") && hasInspiration(a); },
        onClick: (_e, t) => setHeroicOf(resolve(t)?.actor, false)
      },
      {
        label: "DDU.Party.Menu.Ping", icon: '<i class="fa-solid fa-location-crosshairs"></i>',
        visible: t => !!resolve(t)?.token?.object?.visible,
        onClick: (_e, t) => {
          const placeable = resolve(t)?.token?.object;
          if ( placeable ) canvas.ping(placeable.center);
        }
      },
      {
        label: "DDU.Party.Menu.Whisper", icon: '<i class="fa-solid fa-comment-dots"></i>',
        visible: t => { const a = resolve(t)?.actor; return !!a && whisperTo(a).length > 0; },
        onClick: (_e, t) => { const a = resolve(t)?.actor; if ( a ) void whisper(a); }
      }
    ];
    const menu = new foundry.applications.ux.ContextMenu(this.element, ".ddu-party__member", base, { jQuery: false, fixed: true });
    // Below the portrait's entries, the engine's context menu entries for this token: what the controlled token can do
    // with it (follow, swap, observe…) without finding it on the map. Re-read on each opening: `onOpen` runs before the
    // menu renders (applications/ux/context-menu.mjs:599).
    menu.onOpen = target => {
      // The engine also offers the GM "Give / Remove Heroic Inspiration": the portrait's entries suffice.
      const own = new Set(["DND5ECOMBAT.Heroique.MenuDonner", "DND5ECOMBAT.Heroique.MenuRetirer"].map(k => game.i18n.localize(k)));
      const extra = tokenMenuOf(resolve(target)?.token).filter(entry => !own.has(entry.label)).map(entry => ({
        label: entry.label, icon: `<i class="${foundry.utils.escapeHTML(entry.icon ?? "")}"></i>`, group: "engine",
        onClick: event => entry.run(event)
      }));
      menu.menuItems = [...base, ...extra];
    };
    return menu;
  }
}

/** The players a whisper to this character reaches: its owners other than this user (none without the whisper permission) */
function whisperTo(actor: Actor.Implementation): User.Implementation[] {
  if ( !game.user.can("MESSAGE_WHISPER") ) return [];
  return game.users.filter(user => !user.isGM && user !== game.user && actor.testUserPermission(user, "OWNER"));
}

/** Asks for a message and whispers it to the character's players */
async function whisper(actor: Actor.Implementation) {
  const users = whisperTo(actor);
  if ( !users.length ) return;
  const text = await foundry.applications.api.DialogV2.prompt<foundry.applications.api.DialogV2.PromptConfig>({
    window: { title: game.i18n.format("DDU.Party.WhisperTitle", { name: actor.name }) },
    content: `<textarea name="message" rows="4" autofocus placeholder="${esc(users.map(u => u.name).join(", "))}"></textarea>`,
    ok: { label: loc("Party.WhisperSend"), icon: "fa-solid fa-paper-plane",
      callback: (_event, button) => (button.form?.elements.namedItem("message") as HTMLTextAreaElement | null)?.value.trim() ?? "" },
    rejectClose: false
  });
  if ( typeof text !== "string" || !text ) return;
  await ChatMessage.create({ content: esc(text).replace(/\n/g, "<br>"), whisper: users.map(u => u.id!), author: game.user.id });
}
