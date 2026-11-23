import type { Layout } from "../core/layout.js";
/**
 * Where an actor's bar layout lives (per-form layout).
 *
 * A transformed actor (Wild Shape, Polymorph) is a **new actor on every transformation**,
 * copying the original actor's flags (dnd5e 6, documents/actor/actor.mjs:2846-3106: `flags: o.flags`,
 * `flags.dnd5e.originalActor`, `isPolymorphed`). So its layout is stored **on the original actor**,
 * under a key for the form (`flags["midi-das-hud"].forms.<key>`): the next transformation into the same
 * form finds it again, and the druid keeps their own. The layout copied onto the transformed actor
 * (the druid's) is ignored.
 */
import { formKey } from "../core/layout.js";
import { MODULE_ID } from "../shared.js";

/**
 * @returns {{host: Actor, key: string|null, form: string|null}}
 *   host: the actor holding the layout; key: the form key (null: ordinary actor).
 */
export function layoutHost(actor): LayoutHost {
  if ( !actor?.isPolymorphed ) return { host: actor, key: null, form: null };
  const original = game.actors.get(actor.getFlag("dnd5e", "originalActor"));
  if ( !original ) return { host: actor, key: null, form: null };
  // Items created anew (new ids) on every transformation — the key changed each time:
  // the "Revert form" action, the engine's basic actions (Dash, Dodge…), and the "Temporary
  // Class" dnd5e creates for an NPC form. Classes describe the character, not the form.
  // Left out of the fingerprint: it keeps only items from the source creature (ids preserved).
  const posted = i => foundry.utils.getProperty(i ?? {}, "flags.dnd5e-combat.revertForm") || foundry.utils.getProperty(i ?? {}, "flags.dnd5e-combat.basicAction")
    || ["class", "subclass"].includes(i.type);
  const ids = actor.items.filter(i => !posted(i)).map(i => i.id);
  const key = formKey(ids, original.items.map(i => i.id));
  return key ? { host: original, key, form: actor.name } : { host: actor, key: null, form: null };
}

/** Where an actor's layout is kept: on its host (a polymorphed creature's original), under its form's key */
export type LayoutHost = { host: Actor.Implementation | null, key: string | null, form: string | null };

export function readLayout({ host, key }: LayoutHost): Layout | undefined {
  return key ? host?.getFlag(MODULE_ID, "forms")?.[key] : host?.getFlag(MODULE_ID, "layout");
}

/**
 * A deleted macro leaves the bars it was on (the active GM, who sees every macro): its cells emptied in every world actor's
 * layout and form layouts. An unlinked token's own layout is cleaned when a GM next shows its bar.
 */
export async function forgetMacro(macroId: string) {
  const ref = `Macro.${macroId}`;
  const without = (layout: Layout | undefined): Layout | null => {
    if ( !layout?.cells ) return null;
    let hit = false;
    const cells = Object.fromEntries(Object.entries(layout.cells).map(([key, list]) =>
      [key, list.map(r => { if ( r !== ref ) return r; hit = true; return null; })]));
    return hit ? { ...layout, cells } : null;
  };
  for ( const actor of game.actors ) {
    const layout = without(actor.getFlag(MODULE_ID, "layout"));
    if ( layout ) await actor.setFlag(MODULE_ID, "layout", layout);
    for ( const [key, form] of Object.entries(actor.getFlag(MODULE_ID, "forms") ?? {}) ) {
      const cleaned = without(form);
      if ( cleaned ) await actor.setFlag(MODULE_ID, "forms", { [key]: cleaned });
    }
  }
}

export function writeLayout({ host, key }: LayoutHost, layout) {
  if ( !host ) return;
  // setFlag merges: the other forms' layouts stay
  return key ? host.setFlag(MODULE_ID, "forms", { [key]: layout }) : host.setFlag(MODULE_ID, "layout", layout);
}
