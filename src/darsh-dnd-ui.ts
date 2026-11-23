/**
 * Darsh UI DnD5 — point d'entrée. Lire SPEC.md à la racine du dépôt.
 *
 * Couches (tests/layers.test.mjs) : core/ (pur) ← adapter/ (dnd5e, moteur) ← apps/ (composants,
 * applications) ← runtime/ (hooks) ← ce fichier. L'interface lit l'état et lance les activités par
 * `activity.use()` ; elle ne décide aucune règle.
 */
import { MODULE_ID, log, setHudChosen } from "./shared.js";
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
import { PortraitPreview } from "./apps/preview.js";
import { registerTheme, startTheme } from "./runtime/theme.js";
import { hudSettings, HUD_CREDIT } from "./runtime/settings-window.js";
import { registerRollWindow } from "./runtime/roll-window.js";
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
  registerRollWindow();   // §54 : la fenêtre de jet à la BG3 quand le MJ demande un jet (moteur ≥ 0.262.0)

  game.modules.get(MODULE_ID).api = {
    /** État vu par le module (le moteur est lu à la demande : il pose son api à son propre init). */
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
    /** Ouvre l'aperçu des portraits des tokens contrôlés. */
    preview() {
      preview ??= new PortraitPreview();
      return preview.render({ force: true });
    },
    routes: listRoutes,
    /** Thèmes de couleurs (SPEC §45) : l'éditeur, et le thème en vigueur `{ id, colors }`. */
    theme: {
      open: () => new ThemeEditor().render({ force: true }),
      current: () => currentTheme()
    }
  };
  // Pour le connecteur MCP (`call-module-api`, verrou « Outils de test ») : vérifier les thèmes sans relancer le monde.
  game.modules.get(MODULE_ID).api.mcp = {
    /** Le thème en vigueur et les couleurs calculées d'éléments du HUD présents à l'écran. */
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
    /** Choisir un thème : pour soi (`choice`) ou pour la table (`world`). Rend l'ancien. */
    async themeSet({ choice, world }: { choice?: string, world?: string } = {}) {
      const before = { choice: game.settings.get(MODULE_ID, "theme"), world: game.settings.get(MODULE_ID, "themeWorld") };
      if ( choice !== undefined ) await game.settings.set(MODULE_ID, "theme", choice);
      if ( world !== undefined ) await game.settings.set(MODULE_ID, "themeWorld", world);
      return before;
    },
    /**
     * Le CSS du module tel qu'il est sur le disque, ajouté à chaud (le cœur V14 n'agrège le CSS des modules qu'au lancement du
     * monde : foundry-core-notes/v14-migration.md). Pour un test seulement ; `remove: true` le retire.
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
     * §65 : un clic sur une case de la Barre de `tokenId` (pris en main), comme à la souris (`bar.use`) : `ref` = « Item.<id> » ou
     * « Item.<id>.Activity.<id> », `targetIds` désignés d'abord. N'attend pas la suite (fenêtres, carte) → `{ started }`.
     */
    async barUse({ tokenId, ref, slot=null, targetIds=null }: { tokenId: string, ref: string, slot?: string | null, targetIds?: string[] | null }) {
      const token = canvas.tokens.get(tokenId);
      if ( !token ) throw new Error(`token ${tokenId} not drawn`);
      if ( !token.controlled || (canvas.tokens.controlled.length !== 1) ) {
        token.control({ releaseOthers: true });
        await new Promise(resolve => setTimeout(resolve, 600));
      }
      if ( Array.isArray(targetIds) ) {   // les cibles désignées, comme à la table avant le clic
        for ( const t of Array.from(game.user.targets) ) t.setTarget(false, { releaseOthers: false });
        for ( const id of targetIds ) canvas.tokens.get(id)?.setTarget(true, { releaseOthers: false });
      }
      const bar = getBar();
      if ( !bar?.element || bar.element.hidden ) throw new Error("bar hidden");
      return { started: bar.use(ref, { slot }) };
    },
    /**
     * §52 : les jeux d'armes de la Barre de `tokenId` (pris en main), après un geste éventuel joué comme à la souris par des
     * évènements de glisser-déposer sur les vrais éléments : `drop: { itemId, set, hand, from: "sheet"|"grid" }` (depuis une fiche, ou
     * depuis une case de la grille), `remove: { set, hand }` (glissé hors de la Barre), `cycle: ±1` (flèches). Rend les emplacements
     * dessinés (grands, colonne des petits jeux), la disposition et les armes équipées.
     */
    async weapons({ tokenId, drop=null, remove=null, cycle=0, sets=null, config=null }: {
      tokenId: string, cycle?: number, sets?: number | null,
      drop?: { itemId: string, set: number, hand: number, from?: "sheet" | "grid" } | null,
      remove?: { set: number, hand: number } | null,
      config?: { hold?: number, set?: number, hand?: number, itemId?: string | null } | null
    }) {
      const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
      // Le réglage client `weaponSets` de ce client (rendu dans `setsBefore` pour être remis).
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
      // §52 : la fenêtre de l'engrenage — `{ set, hand, itemId }` glisse l'objet de la réserve sur l'emplacement (itemId null : glisse
      // l'emplacement sur la réserve, qui le vide), `{ hold: set }` prend un jeu.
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
  applyScale();   // la racine d'abord : les composants se dessinent à la bonne taille
  applyFade();
  startFrieze();
  startParty();
  startBar();
  // midi's HUD registry: "DAS HUD" in the Turn HUD choices
  // midi's Turn HUD: shown (bar, strip, party) only while the player has DAS HUD chosen; its settings in midi's window
  const redrawAll = () => { getBar()?.scheduleRender(); getFrieze()?.scheduleRender?.(); getParty()?.scheduleRender?.(); };
  midi()?.hud.register("midi-hud", {
    label: "DAS HUD", settings: hudSettings(), credit: HUD_CREDIT,
    show: () => { setHudChosen(true); redrawAll(); },
    hide: () => { setHudChosen(false); redrawAll(); }
  });
  startDisplay();
  applyScale();   // puis chaque composant, à sa propre taille
  route("controlToken", "preview", () => {
    if ( preview?.rendered ) preview.render();
  });
  log.info(`ready (combat engine ${engineActive() ? "active" : "missing or on standby"})`);
});
