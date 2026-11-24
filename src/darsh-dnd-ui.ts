/**
 * Darsh UI DnD5 entry point.
 *
 * Layers (tests/layers.test.mjs): core/ (pure) <- adapter/ (dnd5e, engine) <- apps/ (components,
 * applications) <- runtime/ (hooks) <- this file. The interface reads state and starts activities with
 * `activity.use()`; it decides no rules.
 */
import { MODULE_ID, log, setHudChosen, type HudRole } from "./shared.js";
import { registerSettings, registerFriezeSettings, registerPartySettings, registerBarSettings,
  registerCanvasSettings } from "./settings.js";
import { refreshRulers } from "./apps/canvas.js";
import { registerBar, startBar, getBar } from "./runtime/bar.js";
import { applyScale, applyFade, startDisplay, migrateScale } from "./runtime/display.js";
import { registerKeys } from "./runtime/keys.js";
import { registerPortraits } from "./runtime/portraits.js";
import { registerFrieze, startFrieze, getFrieze } from "./runtime/frieze.js";
import { registerParty, startParty, getParty } from "./runtime/party.js";
import { registerCanvas, setupCanvas } from "./runtime/canvas.js";
import { route, listRoutes } from "./runtime/router.js";
import { engineActive, engineReason } from "./adapter/engine.js";
import { midi } from "./adapter/midi-api.js";
import { Portrait } from "./apps/portrait.js";
import { applySideColours } from "./adapter/actor.js";
import { PortraitPreview } from "./apps/preview.js";
import { registerTheme, startTheme } from "./runtime/theme.js";
import { hudSettings, HUD_CREDIT } from "./runtime/settings-window.js";
import { ThemeEditor } from "./apps/theme-editor.js";
import { currentTheme } from "./adapter/theme.js";

let preview: PortraitPreview | null = null;

Hooks.once("init", () => {
  registerSettings(applyScale, applyFade);
  registerFriezeSettings(() => getFrieze()?.scheduleRender());
  registerPartySettings(() => getParty()?.scheduleRender(), () => getParty()?.reattach());
  registerBarSettings(() => getBar()?.scheduleRender());
  registerPortraits();
  registerFrieze();
  registerParty();
  registerBar();
  registerKeys(getBar);
  registerCanvasSettings(refreshRulers);
  registerCanvas();
  registerTheme();

  game.modules.get(MODULE_ID).api = {
    /** State as the module sees it (the engine is read on demand: it sets its api in its own init). */
    get state() {
      return {
        engine: engineActive(), engineReason: engineReason(), frieze: !!getFrieze(), party: !!getParty(), bar: !!getBar()
      };
    },
    Portrait,
    get frieze() {
      return getFrieze();
    },
    get party() {
      return getParty();
    },
    get bar() {
      return getBar();
    },
    /** Opens the portrait preview of the controlled tokens. */
    preview() {
      preview ??= new PortraitPreview();
      return preview.render({ force: true });
    },
    routes: listRoutes,
    /** Colour themes: the editor, and the current theme `{ id, colors }`. */
    theme: {
      open: () => new ThemeEditor().render({ force: true }),
      current: () => currentTheme()
    }
  };
  // For the MCP connector (`call-module-api`, behind the "Test tools" lock): check themes without relaunching the world.
  game.modules.get(MODULE_ID).api.mcp = {
    /** The current theme and the computed colours of HUD elements on screen. */
    themeProbe() {
      const root = getComputedStyle(document.documentElement);
      const vars = Object.fromEntries(["bg", "gold", "text", "grid", "well", "panel-top", "action"].map(k => [k, root.getPropertyValue(`--ddu-${k}`).trim()]));
      const look = (selector, props) => {
        const el = document.querySelector<HTMLElement>(selector);
        if ( !el ) return null;
        const cs = getComputedStyle(el);
        return Object.fromEntries(props.map(p => [p, cs.getPropertyValue(p)]));
      };
      return {
        theme: currentTheme(), vars,
        elements: {
          party: look(".ddu-party .ddu-portrait", ["border-top-color", "background-color"]),
          partyName: look(".ddu-party .ddu-portrait__name, .ddu-party__name", ["color"]),
          barGrid: look(".ddu-bar__grid", ["background-color"]),
          cell: look(".ddu-cell", ["background-color", "border-top-color"]),
          frieze: look(".ddu-frieze .ddu-portrait", ["border-top-color"])
        }
      };
    },
    /** Set a theme: for oneself (`choice`) or for the table (`world`). Returns the previous one. */
    async themeSet({ choice, world }: { choice?: string, world?: string } = {}) {
      const before = { choice: game.settings.get(MODULE_ID, "theme"), world: game.settings.get(MODULE_ID, "themeWorld") };
      if ( choice !== undefined ) await game.settings.set(MODULE_ID, "theme", choice);
      if ( world !== undefined ) await game.settings.set(MODULE_ID, "themeWorld", world);
      return before;
    },
    /**
     * Injects the module's CSS as it is on disk (V14 core bundles module CSS only at world launch:
     * foundry-core-notes/v14-migration.md). For testing only; `remove: true` removes it.
     */
    async freshStyles({ remove=false }={}) {
      document.getElementById("ddu-fresh-css")?.remove();
      if ( remove ) return { removed: true };
      const text = await (await fetch(`modules/${MODULE_ID}/styles/darsh-dnd-ui.css?t=${Date.now()}`)).text();
      const style = document.createElement("style");
      style.id = "ddu-fresh-css";
      style.textContent = text;
      document.head.append(style);
      return { injected: text.length };
    },
    /**
     * Clicks a cell of `tokenId`'s bar (the token is controlled first), as with the mouse (`bar.use`): `ref` = "Item.<id>" or
     * "Item.<id>.Activity.<id>", `targetIds` targeted first. Doesn't wait for what follows (dialogs, card) -> `{ started }`.
     */
    async barUse({ tokenId, ref, slot=null, targetIds=null }: { tokenId: string, ref: string, slot?: string | null, targetIds?: string[] | null }) {
      const token = canvas.tokens.get(tokenId);
      if ( !token ) throw new Error(`token ${tokenId} not drawn`);
      if ( !token.controlled || (canvas.tokens.controlled.length !== 1) ) {
        token.control({ releaseOthers: true });
        await new Promise(resolve => setTimeout(resolve, 600));
      }
      if ( Array.isArray(targetIds) ) {   // target them, as at the table before the click
        for ( const t of Array.from(game.user.targets) ) t.setTarget(false, { releaseOthers: false });
        for ( const id of targetIds ) canvas.tokens.get(id)?.setTarget(true, { releaseOthers: false });
      }
      const bar = getBar();
      if ( !bar?.element || bar.element.hidden ) throw new Error("bar hidden");
      return { started: bar.use(ref, { slot }) };
    },
    /**
     * The weapon sets of `tokenId`'s bar (the token is controlled first), after an optional gesture played as with the mouse via
     * drag-and-drop events on the real elements: `drop: { itemId, set, hand, from: "sheet"|"grid" }` (from a sheet, or from a
     * grid cell), `remove: { set, hand }` (dragged off the bar), `cycle: ±1` (arrows). Returns the drawn slots (large ones,
     * column of small sets), the layout and the equipped weapons.
     */
    async weapons({ tokenId, drop=null, remove=null, cycle=0, sets=null, config=null }: {
      tokenId: string, cycle?: number, sets?: number | null,
      drop?: { itemId: string, set: number, hand: number, from?: "sheet" | "grid" } | null,
      remove?: { set: number, hand: number } | null,
      config?: { hold?: number, set?: number, hand?: number, itemId?: string | null } | null
    }) {
      const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
      // This client's `weaponSets` client setting (returned in `setsBefore` so it can be restored).
      const setsBefore = game.settings.get(MODULE_ID, "weaponSets");
      if ( (sets !== null) && (sets !== setsBefore) ) { await game.settings.set(MODULE_ID, "weaponSets", sets); await pause(300); }
      const token = canvas.tokens.get(tokenId);
      if ( !token ) throw new Error(`token ${tokenId} not drawn`);
      if ( !token.controlled || (canvas.tokens.controlled.length !== 1) ) { token.control({ releaseOthers: true }); await pause(400); }
      const bar = getBar();
      const el = bar?.element;
      if ( !el || el.hidden ) throw new Error("bar hidden");
      const slotEl = (set, hand) => el.querySelector<HTMLElement>(`.ddu-weapon--big[data-weapon-set="${set}"][data-weapon-hand="${hand}"]`)
        ?? el.querySelector<HTMLElement>(`.ddu-weapon[data-weapon-set="${set}"][data-weapon-hand="${hand}"]`);
      const fire = (target, type, dataTransfer, extra={}) => target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, ...extra }));
      if ( drop ) {
        const target = slotEl(drop.set, drop.hand);
        if ( !target ) throw new Error(`no slot ${drop.set}/${drop.hand} on screen`);
        const dt = new DataTransfer();
        if ( drop.from === "grid" ) {
          const cell = el.querySelector<HTMLElement>(`.ddu-cell[data-ref^="Item.${drop.itemId}"]`);
          if ( !cell ) throw new Error(`no grid cell for item ${drop.itemId}`);
          fire(cell, "dragstart", dt);
          fire(target, "dragover", dt);
          fire(target, "drop", dt);
          fire(cell, "dragend", dt);
        } else {
          dt.setData("text/plain", JSON.stringify({ type: "Item", uuid: token.actor?.items.get(drop.itemId)?.uuid }));
          fire(target, "dragover", dt);
          fire(target, "drop", dt);
        }
      }
      if ( remove ) {
        const source = slotEl(remove.set, remove.hand);
        const dt = new DataTransfer();
        fire(source, "dragstart", dt);
        fire(source, "dragend", dt, { clientX: 1, clientY: 1 });
      }
      if ( cycle ) bar.cycleWeapons(cycle);
      // The gear window: `{ set, hand, itemId }` drags the item from the pool onto the slot (itemId null: drags the slot onto the
      // pool, emptying it), `{ hold: set }` holds a set.
      let window: { rows: { img: string | null, blocked: boolean }[][], held: number, pool: number } | null = null;
      if ( config ) {
        el.querySelector<HTMLElement>('[data-action="weaponConfig"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        await pause(800);
        const app = foundry.applications.instances.get("ddu-weapon-sets");
        if ( !app?.element ) throw new Error("weapon sets window not open");
        const root = app.element;
        if ( config.hold !== undefined ) root.querySelector<HTMLElement>(`button[data-action="hold"][data-set="${config.hold}"]`)?.click();
        else {
          const tile = root.querySelector<HTMLElement>(`.ddu-weapon-sets__slot[data-set="${config.set}"][data-hand="${config.hand}"]`);
          const source = config.itemId ? root.querySelector<HTMLElement>(`.ddu-weapon-sets__item[data-item="${config.itemId}"]`) : tile;
          const target = config.itemId ? tile : root.querySelector<HTMLElement>("[data-part=pool]");
          if ( !source || !target ) throw new Error(`window: no ${source ? "target" : "source"} for ${JSON.stringify(config)}`);
          const dt = new DataTransfer();
          fire(source, "dragstart", dt);
          fire(target, "dragover", dt);
          fire(target, "drop", dt);
          fire(source, "dragend", dt);
        }
        await pause(1500);
        const rows = [...root.querySelectorAll<HTMLElement>(".ddu-weapon-sets__row")];
        window = {
          rows: rows.map(r => [...r.querySelectorAll<HTMLElement>(".ddu-weapon-sets__slot")].map(t => ({ img: t.querySelector<HTMLElement>("img")?.getAttribute("src") ?? null,
            blocked: t.classList.contains("ddu-blocked") }))),
          held: rows.findIndex(r => r.classList.contains("ddu-active")),
          pool: root.querySelectorAll<HTMLElement>(".ddu-weapon-sets__item").length
        };
        await app.close();
      }
      if ( drop || remove || cycle ) await pause(1500);
      const slot = s => s && { set: Number(s.dataset.weaponSet), hand: Number(s.dataset.weaponHand),
        classes: [...s.classList].filter(c => c.startsWith("ddu-weapon--")), tip: s.dataset.tooltip, action: s.dataset.action ?? null };
      return {
        setsBefore, window,
        big: [...el.querySelectorAll<HTMLElement>(".ddu-weapons__active .ddu-weapon")].map(slot),
        column: Object.fromEntries(["next", "prev"].map(r => {
          const s = el.querySelector<HTMLElement>(`.ddu-weapons__set--${r}`);
          return [r, (s?.dataset.weaponSet === undefined) ? null : Number(s.dataset.weaponSet)];
        })),
        arrows: el.querySelectorAll<HTMLElement>(".ddu-weapons__arrow").length,
        weapons: bar.layout?.weapons,
        // @ts-expect-error no dnd5e types
        equipped: token.actor.items.filter(i => (i.type as string) === "weapon").map(i => ({ id: i.id, name: i.name, equipped: !!i.system.equipped }))
      };
    }
  };
});

Hooks.once("setup", setupCanvas);

Hooks.once("ready", async () => {
  await migrateScale();
  startTheme();
  applySideColours();
  applyScale();   // the root first, so components draw at the right size
  applyFade();
  startFrieze();
  startParty();
  startBar();
  // midi's HUD registry, one provider per role (each can be chosen apart): the bar (combat), the party portraits, the
  // initiative strip (turn order); one settings object, so midi's window shows DAS HUD's tabs once
  const settings = hudSettings();
  const pieces: [HudRole, string, () => void][] = [
    ["combat", "DAS HUD", () => getBar()?.scheduleRender()],
    ["party", "DAS HUD: party portraits", () => getParty()?.scheduleRender?.()],
    ["turnOrder", "DAS HUD: initiative strip", () => getFrieze()?.scheduleRender?.()]
  ];
  for ( const [role, label, redraw] of pieces ) {
    midi()?.hud.register(`${MODULE_ID}.${role}`, {
      role, label, settings, credit: HUD_CREDIT,
      show: () => { setHudChosen(role, true); redraw(); },
      hide: () => { setHudChosen(role, false); redraw(); }
    });
  }
  startDisplay();
  applyScale();   // then each component, at its own size
  route("controlToken", "preview", () => {
    if ( preview?.rendered ) preview.render();
  });
  log.info(`ready (combat engine ${engineActive() ? "active" : "missing or on standby"})`);
});
