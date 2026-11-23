/**
 * Hook router: one Foundry listener per hook; features subscribe to it in
 * registration order. An error in one doesn't stop the next.
 */
import { log } from "../shared.js";

const routes = new Map();

/**
 * @param {string} hook     Foundry hook name.
 * @param {string} name     Feature name (logs, inspection).
 * @param {Function} fn
 */
export function route(hook, name, fn) {
  let list = routes.get(hook);
  if ( !list ) {
    list = [];
    routes.set(hook, list);
    Hooks.on(hook, (...args) => {
      for ( const r of list ) {
        try { r.fn(...args); }
        catch(err) { log.error(`${hook} → ${r.name}`, err); }
      }
    });
  }
  list.push({ name, fn });
}

/** Who listens to what, in order. */
export function listRoutes() {
  return Object.fromEntries([...routes].map(([hook, list]) => [hook, list.map(r => r.name)]));
}
