/**
 * Who the table is waiting for: an hourglass on the party portrait and strip slot of the creature whose reaction,
 * choice or roll window is open. The engine publishes the list (`api.ui.awaiting()`) and says, for this client, what
 * it shows of it (`shown`): the UI shows only what the engine shows on the token ("token") — never a GM's secret
 * decision for a monster, and nothing when the player has hidden the hourglass on their client.
 *
 * Pure: no Foundry dependency.
 */

const lastId = uuid => (typeof uuid === "string" ? uuid.split(".").pop() : null);

/**
 * The awaited creatures, by token id and by actor id, with the names of who must respond.
 * @param {Array<{token?: string|null, actor?: string|null, userName?: string, shown?: string}>} list
 * @returns {{tokens: Map<string, string[]>, actors: Map<string, string[]>}}
 */
export function awaitedKeys(list) {
  const tokens = new Map();
  const actors = new Map();
  const add = (map, key, name) => {
    if ( !key ) return;
    const names = map.get(key) ?? [];
    if ( name && !names.includes(name) ) names.push(name);
    map.set(key, names);
  };
  for ( const entry of Array.isArray(list) ? list : [] ) {
    if ( entry?.shown !== "token" ) continue;
    add(tokens, lastId(entry.token), entry.userName ?? "");
    // An unlinked token's actor has the token's uuid: only a world actor (`Actor.<id>`) is recognised by its id.
    if ( typeof entry.actor === "string" && /^Actor\.[^.]+$/.test(entry.actor) ) add(actors, lastId(entry.actor), entry.userName ?? "");
  }
  return { tokens, actors };
}

/**
 * Is this creature awaited? Returns the names of who must respond (possibly empty), or null.
 * @param {{tokens: Map, actors: Map}} keys
 * @param {{tokenId?: string|null, actorId?: string|null}} ids
 * @returns {string[]|null}
 */
export function awaitedNames(keys, { tokenId=null, actorId=null }: { tokenId?: string | null, actorId?: string | null } = {}) {
  const names = (tokenId && keys?.tokens?.get(tokenId)) ?? (actorId && keys?.actors?.get(actorId)) ?? null;
  return names ? [...names] : null;
}
