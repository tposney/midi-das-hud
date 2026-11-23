/**
 * Canvas: softened path drawing, smoothed token movement, camera following its token.
 *
 * Nothing is patched: uses core's extension points, the token ruler class (`CONFIG.Token.rulerClass`,
 * a subclass of the system's) and each movement action's default animation options
 * (`CONFIG.Token.movement.actions[*].getAnimationOptions`, client/game.mjs:825). Purely visual and
 * local to each client: no document is written, so the engine (which reads `_source`) sees nothing.
 */
import { setting } from "../shared.js";
import { pathStyleOf, DOT_SIZE } from "../core/path-style.js";
import { segmentPlan } from "../core/motion.js";
import { settled, smoothDamp2D, viewAhead } from "../core/camera.js";

/* -------------------------------------------- */
/*  Path drawing                                */
/* -------------------------------------------- */

const TEXTURE_SIZE = 128;
let softTexture: PIXI.Texture | null = null;
let dotTexture: PIXI.Texture | null = null;

/**
 * White patch with blurred edges, then tinted with the cell's colour (dnd5e's green / yellow / red).
 * One small texture for the whole session: drawing costs what core's does, one polygon per cell.
 */
function cellTexture() {
  if ( softTexture?.valid ) return softTexture;
  const c = document.createElement("canvas");
  c.width = c.height = TEXTURE_SIZE;
  const ctx = c.getContext("2d")!;
  ctx.filter = "blur(6px)";
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.roundRect(9, 9, TEXTURE_SIZE - 18, TEXTURE_SIZE - 18, 24);
  ctx.fill();
  softTexture = PIXI.Texture.from(c);
  return softTexture;
}

/**
 * A small white dot at the cell's centre, a third of its height (`DOT_SIZE`), edge barely softened. Tinted like the
 * patch; the texture covers the whole cell, transparent outside the dot.
 */
function dotCellTexture() {
  if ( dotTexture?.valid ) return dotTexture;
  const c = document.createElement("canvas");
  c.width = c.height = TEXTURE_SIZE;
  const ctx = c.getContext("2d")!;
  ctx.filter = "blur(1px)";
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(TEXTURE_SIZE / 2, TEXTURE_SIZE / 2, (TEXTURE_SIZE * DOT_SIZE) / 2, 0, 2 * Math.PI);
  ctx.fill();
  dotTexture = PIXI.Texture.from(c);
  return dotTexture;
}

/**
 * Restyles the cell style the system's ruler returns (colour by speed, dnd5e
 * module/canvas/ruler.mjs:74): same colour, blurred patch (`soft`) or small dot (`dots`) instead of the flat fill (`flat`).
 */
function soften(style, offset) {
  const kind = pathStyleOf(setting("softPath"));
  if ( (kind === "flat") || !(style.alpha > 0) || (style.texture && (style.texture !== PIXI.Texture.WHITE)) ) {
    return style;
  }
  const vertices = canvas.grid!.getVertices(offset);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for ( const { x, y } of vertices ) {
    if ( x < minX ) minX = x;
    if ( x > maxX ) maxX = x;
    if ( y < minY ) minY = y;
    if ( y > maxY ) maxY = y;
  }
  const s = TEXTURE_SIZE;
  return {
    ...style,
    // A small dot shows less than a full cell: more opaque.
    alpha: (kind === "dots") ? Math.min(1, style.alpha * 1.6) : style.alpha * 0.85,
    texture: (kind === "dots") ? dotCellTexture() : cellTexture(),
    matrix: new PIXI.Matrix((maxX - minX) / s, 0, 0, (maxY - minY) / s, minX, minY)
  };
}

/** At `setup`: the system set its ruler class in its `init` (dnd5e.mjs:86). */
export function installRuler() {
  const Base = CONFIG.Token.rulerClass;
  if ( !Base ) return;
  CONFIG.Token.rulerClass = class DarshTokenRuler extends Base {
    /**
     * Out of combat, no path or ruler: path, dashes and labels follow this visibility
     * (client/canvas/placeables/tokens/ruler.mjs:181). The Ruler measuring tool is a different class.
     * @override — client/canvas/placeables/tokens/base-ruler.mjs:79
     */
    get isVisible() {
      return super.isVisible && (setting("rulerOutOfCombat") || inCombat());
    }

    /** @override — client/canvas/placeables/tokens/ruler.mjs:767 */
    _getGridHighlightStyle(waypoint, offset) {
      return soften(super._getGridHighlightStyle(waypoint, offset), offset);
    }
  };
}

/**
 * A started combat with at least one combatant on the viewed scene. A started but empty combat, or one with no
 * scene and no combatant here, doesn't count: the combat tracker shows nothing of it (case found in `dnd-6`).
 */
function inCombat() {
  const id = canvas.scene?.id;
  return game.combats.some(c => c.started && c.combatants.some(cb => (cb.sceneId ?? cb.token?.parent?.id) === id));
}

/** Redraws the displayed rulers (setting change, combat start or end). */
export function refreshRulers() {
  if ( !canvas.ready ) return;
  for ( const token of canvas.tokens.placeables ) token.renderFlags.set({ refreshRuler: true, refreshState: true });
}

/* -------------------------------------------- */
/*  Token movement                              */
/* -------------------------------------------- */

/** Duration of acceleration and braking (ms). */
const RAMP = 260;

/** Plan per movement: key = the operation's `document.movement` object (frozen, one per update). */
const plans = new WeakMap();

/**
 * Duration of a segment at constant speed, as core computes it
 * (client/canvas/placeables/token.mjs:2232, `#getMovementAnimationDuration`).
 */
function linearDuration(from, to, speed) {
  const size = canvas.dimensions!.size;
  const dz = ((from.elevation ?? 0) - (to.elevation ?? 0)) * canvas.dimensions!.distancePixels;
  const dist = Math.hypot(from.x - to.x, from.y - to.y, dz) / size;
  const resize = Math.hypot((from.width ?? 0) - (to.width ?? 0), (from.height ?? 0) - (to.height ?? 0),
    (from.depth ?? 0) - (to.depth ?? 0)) * 0.5;
  return Math.max(dist, resize) / speed * 1000;
}

/**
 * The segments as core animates them: each waypoint passed, except non-explicit intermediate ones
 * (client/canvas/placeables/token.mjs:3698). The stops added for regions listening to animate in/out
 * are not reproduced: in that case, no smoothing.
 */
function buildPlan(document, movement, original) {
  const object = document.object;
  if ( !object ) return null;
  const animated = document.parent?.regions?.some(r => !r.hidden && r.behaviors.some(b => !b.disabled
    && (b.hasEvent(CONST.REGION_EVENTS.TOKEN_ANIMATE_IN) || b.hasEvent(CONST.REGION_EVENTS.TOKEN_ANIMATE_OUT))));
  if ( animated ) return null;
  const forced = movement.updateOptions?.animation?.movementSpeed;
  const lengths: number[] = [];
  let from = movement.origin;
  for ( const waypoint of movement.passed.waypoints ) {
    if ( waypoint.intermediate && !waypoint.explicit ) continue;
    const base = original[waypoint.action]?.(document) ?? {};
    if ( base.duration !== undefined ) return null;   // action without animation (teleport…)
    let speed = (forced ?? base.movementSpeed ?? CONFIG.Token.movement.defaultSpeed) * (base.speedMultiplier ?? 1);
    if ( waypoint.terrain instanceof foundry.data.TerrainData ) speed /= Math.min(waypoint.terrain.difficulty, 10);
    if ( !(speed > 0) || !Number.isFinite(speed) ) return null;
    lengths.push(linearDuration(from, waypoint, speed));
    from = waypoint;
  }
  if ( !lengths.length ) return null;
  // Continuing a movement still in progress: no new start from rest. More segments to come: no braking.
  const accel = !object.animationContexts?.has(object.movementAnimationName);
  const decel = movement.state !== "pending";
  return { steps: segmentPlan(lengths, RAMP, { accel, decel }), next: 0 };
}

/**
 * At `init`, after the system's (dnd5e sets its actions in its `init`, dnd5e.mjs:278): core freezes
 * these objects before `setup` (client/game.mjs:812, `#initializeMovementActions`).
 *
 * Wraps each movement action's default animation options. Core asks for them once per segment, in
 * path order (client/canvas/placeables/token.mjs:2124): adds the segment's duration and easing.
 * Options the caller gives explicitly take precedence.
 */
export function installMotion() {
  const original = {};
  for ( const [action, config] of Object.entries(CONFIG.Token.movement.actions) ) {
    // No function yet: the one core would set (client/game.mjs:825), from the declared multiplier.
    const { speedMultiplier = 1 } = config as { speedMultiplier?: number };
    const base = config.getAnimationOptions ?? (() => ({ speedMultiplier }));
    if ( typeof base !== "function" ) continue;
    original[action] = base;
    config.getAnimationOptions = function(document, ...rest) {
      const options = base.call(this, document, ...rest);
      try {
        if ( !setting("smoothMovement") || (options?.duration !== undefined) || !canvas.ready ) return options;
        const movement = document?.movement;
        if ( !movement?.passed?.waypoints?.length || ((movement.state as string) === "planned") ) return options;
        let plan = plans.get(movement);
        if ( plan === undefined ) {
          plan = buildPlan(document, movement, original);
          plans.set(movement, plan);
        }
        const step = plan?.steps[plan.next++];
        if ( !step ) return options;
        return { ...options, duration: step.duration, easing: step.easing };
      } catch(err) {
        console.error("midi-das-hud | smooth movement", err);
        return options;
      }
    };
  }
}

/* -------------------------------------------- */
/*  Camera                                      */
/* -------------------------------------------- */

/** Camera response time (s): it starts and brakes smoothly. */
const CAMERA_SMOOTH_TIME = 0.45;
/** Maximum camera speed, in cells per second: far from the token, it takes as long as it needs. */
const CAMERA_MAX_CELLS_PER_SECOND = 9;
/** Distance (world px) between the view and the last position set beyond which the player is taken to have moved the view. */
const CAMERA_USER_PAN = 2;

/** The current follow: one at a time, reused when the token moves again (velocity kept, no jolt). */
type Point = { x: number, y: number };
/** The camera following a moving token: its goal, hold or follow, the view's position and velocity */
type Follow = { document: TokenDocument.Implementation, goal: Point, mode: "hold" | "follow", position: Point, velocity: Point, lastMove: number, tick: () => void };
let follow: Follow | null = null;

function stopFollow() {
  if ( !follow ) return;
  canvas.app?.ticker?.remove(follow.tick);
  follow = null;
}

/** A movement's goal: the last waypoint still to travel (an engine walk goes cell by cell), else its destination. */
function goalOf(document, movement) {
  const last = movement.pending?.waypoints?.at(-1) ?? movement.destination;
  return document.getCenterPoint(last);
}

/**
 * Every frame. Two modes:
 * - `follow`: the view moves to the token's DISPLAYED centre (its animated position, not its destination) by a damped
 *   spring with capped speed (core/camera.mjs);
 * - `hold`: the view is nearer the goal than the token: it waits (braking if it was moving) while the token comes to it;
 *   once the token is at least as near the goal, it follows (moving forward with it, never back).
 * Following stops when done, when the player moves the view, or when the token disappears.
 */
function followTick() {
  const f = follow;
  if ( !f ) return;
  const object = f.document.object;
  if ( !canvas.ready || !object || object.destroyed || (f.document.parent !== canvas.scene) ) return stopFollow();
  const pivot = canvas.stage!.pivot;
  if ( Math.hypot(pivot.x - f.position.x, pivot.y - f.position.y) > CAMERA_USER_PAN ) return stopFollow();
  const moving = (f.document.movement?.state === "pending") || (performance.now() - f.lastMove < 400);
  const center = object.center;
  // The token has caught up with the view (or stopped): follow it.
  if ( (f.mode === "hold") && (!moving || !viewAhead(f.position, center, f.goal)) ) f.mode = "follow";
  const target = (f.mode === "hold") ? f.position : center;
  const dt = Math.min(canvas.app!.ticker.deltaMS / 1000, 0.1);
  const maxSpeed = canvas.grid!.size * CAMERA_MAX_CELLS_PER_SECOND;
  const step = smoothDamp2D(f.position, target, f.velocity, CAMERA_SMOOTH_TIME, maxSpeed, dt);
  f.velocity = step.velocity;
  if ( Math.hypot(step.position.x - f.position.x, step.position.y - f.position.y) > 0.01 ) {
    canvas.pan({ x: step.position.x, y: step.position.y });
    // `pan` rounds and clamps the view: continue from what it actually set.
    f.position = { x: canvas.stage!.pivot.x, y: canvas.stage!.pivot.y };
  }
  if ( (f.mode === "follow") && !moving && settled(f.position, center, f.velocity, { distance: 2 }) ) stopFollow();
}

/**
 * Follows the moving token (see `followTick`).
 * Player: their own tokens, whoever moves them. GM: the token they control and move themselves.
 * @param {TokenDocument} document
 * @param {object} movement   The movement (`moveToken` hook).
 * @param {User} user         Who started it.
 */
export function followToken(document, movement, user) {
  if ( !setting("cameraFollow") || !canvas.ready || (document.parent !== canvas.scene) ) return;
  const object = document.object;
  if ( !object?.visible ) return;
  const mine = game.user.isGM ? (object.controlled && (user?.id === game.user.id)) : document.isOwner;
  if ( !mine ) return;
  if ( game.user.isGM && (canvas.tokens.controlled.length > 1) ) return;
  const pivot = { x: canvas.stage!.pivot.x, y: canvas.stage!.pivot.y };
  const goal = goalOf(document, movement);
  if ( follow && (follow.document === document) ) {
    follow.lastMove = performance.now();
    follow.position = pivot;
    // New goal (another click): choose the mode again from where the view and token are now.
    if ( (goal.x !== follow.goal.x) || (goal.y !== follow.goal.y) ) {
      follow.goal = goal;
      follow.mode = viewAhead(pivot, object.center, goal) ? "hold" : "follow";
    }
    return;
  }
  stopFollow();
  follow = { document, goal, mode: viewAhead(pivot, object.center, goal) ? "hold" : "follow",
    position: pivot, velocity: { x: 0, y: 0 }, lastMove: performance.now(), tick: followTick };
  canvas.app!.ticker.add(followTick);
}

/**
 * On the client starting the movement: core itself recentres the view with a quick pan on a controlled token moving
 * off screen (client/canvas/placeables/token.mjs:4027-4030, `panCanvas`). When our camera follows that token, this
 * turns that off with the provided option (`pan: false`, sent to other clients with the update).
 * @param {TokenDocument} document
 * @param {object} changes
 * @param {object} options    The update's options (modifiable here).
 */
export function quietCorePan(document, changes, options) {
  if ( !setting("cameraFollow") || !["x", "y"].some(k => k in changes) ) return;
  if ( options.pan !== undefined ) return;
  const object = document.object;
  if ( !object?.controlled ) return;
  if ( game.user.isGM && (canvas.tokens.controlled.length > 1) ) return;
  options.pan = false;
}

/** Stop following (scene change, canvas redrawn). */
export function stopCameraFollow() {
  stopFollow();
}
