/**
 * A headless arena that runs the game's own step.
 *
 * The shared flight step, the server's `CombatSystem`, `ShipRuntime` and NPC
 * pilots, wired in the order `SystemRoom.step` wires them: flight, fire,
 * beams, point defense, shield recovery, then the combat step. Nothing here
 * writes a rule of its own. What is this tool's is the controller standing in
 * for a person on the captain's hull, and the two things the room decides
 * that the arena has to decide too — who a pilot will engage and how far
 * from its station — which are copied from the room and named for what they
 * copy, so a change there is a change to make here.
 *
 * It measures fights. It does not prove anything about the netcode, the
 * room's bookkeeping or what a person would do; a figure from it is a figure
 * about the simulation.
 */

import {
  ShipState,
  SystemState,
  clamp,
  content,
  isAimedAt,
  leadPoint,
  shortestArc,
  stepFlight,
  stepTiming,
  turnToward,
  type FlightCommand,
} from '@marque/shared';
import { CombatSystem, type ImpactEvent } from '@marque/server/src/rooms/combat.ts';
import { ShipRuntime } from '@marque/server/src/rooms/ShipRuntime.ts';
import {
  freighterPilot,
  patrolPilot,
  unletteredPilot,
  type NpcPilot,
  type NpcRole,
} from '@marque/server/src/rooms/npc.ts';

export type Cmd = FlightCommand & {
  firePrimary: boolean;
  fireSecondary: boolean;
  target?: string;
};
export type Controller = (self: ShipState, runtime: ShipRuntime, arena: Arena) => Cmd;

export interface Tally {
  shotsFired: number;
  hits: number;
  damageTaken: number;
  hullDamageTaken: number;
  /** Seconds, or -1 if it never happened. */
  firstHitTakenAt: number;
  diedAt: number;
  /** Units from the shooter when the first hit landed, or -1. */
  firstHitRange: number;
}

/** Hands off everything. */
export const IDLE: Cmd = { turn: 0, thrust: 0, brake: false, firePrimary: false, fireSecondary: false };

export class Arena {
  readonly state = new SystemState();
  readonly runtimes = new Map<string, ShipRuntime>();
  readonly pilots = new Map<string, NpcPilot>();
  readonly controllers = new Map<string, Controller>();
  readonly stations = new Map<string, { x: number; y: number }>();
  readonly tally = new Map<string, Tally>();
  readonly timing = stepTiming();
  readonly combat: CombatSystem;
  /** The room's clock, in milliseconds. */
  nowMs = 1;
  private tick = 0;
  /** Whether hunters keep to their own ground, as they do in a room. Off for a duel. */
  leashed = false;

  constructor(seed: string) {
    const { tuning } = content();
    this.combat = new CombatSystem(
      {
        state: this.state,
        tuning,
        runtimeOf: (id) => this.runtimes.get(id),
        now: () => this.nowMs,
        onWrittenOff: (id) => this.writeOff(id),
        onImpact: (event) => this.onImpact(event),
      },
      seed,
    );
  }

  add(
    id: string,
    blueprintId: string,
    x: number,
    y: number,
    angle: number,
    options: {
      role?: NpcRole;
      controller?: Controller;
      station?: { x: number; y: number };
    } = {},
  ): void {
    const { blueprints, modules, tuning } = content();
    const blueprint = blueprints.get(blueprintId);
    if (!blueprint) throw new Error(`arena: no draught called "${blueprintId}"`);

    const runtime = new ShipRuntime(blueprint, modules, tuning, undefined, 24);
    const ship = new ShipState();
    ship.x = x;
    ship.y = y;
    ship.angle = angle;
    ship.callsign = id;
    ship.blueprint = blueprintId;
    ship.hostile = options.role === 'unlettered';
    ship.patrol = options.role === 'patrol';
    ship.freighter = options.role === 'freighter';
    ship.shield = runtime.shieldCapacity;
    for (const hp of runtime.hp) ship.moduleHp.push(Math.round(hp));

    this.runtimes.set(id, runtime);
    this.state.ships.set(id, ship);
    this.stations.set(id, options.station ?? { x, y });
    this.tally.set(id, {
      shotsFired: 0,
      hits: 0,
      damageTaken: 0,
      hullDamageTaken: 0,
      firstHitTakenAt: -1,
      diedAt: -1,
      firstHitRange: -1,
    });

    if (options.role === 'unlettered') this.pilots.set(id, unletteredPilot(id, `arena:${id}`));
    else if (options.role === 'patrol') this.pilots.set(id, patrolPilot(id, `arena:${id}`));
    else if (options.role === 'freighter') this.pilots.set(id, freighterPilot(id, `arena:${id}`));
    else if (options.controller) this.controllers.set(id, options.controller);
  }

  /** `SystemRoom.engages`: what each role will take for a mark. */
  private engages(selfId: string, otherId: string, other: ShipState, role: NpcRole): boolean {
    if (otherId === selfId || other.destroyedAt > 0) return false;
    switch (role) {
      case 'freighter':
        return false;
      case 'patrol':
        return other.hostile || other.posted;
      case 'unlettered': {
        const theirs = this.pilots.get(otherId);
        return theirs === undefined || theirs.role === 'freighter';
      }
    }
  }

  /** `SystemRoom.onItsGround`: a hunter's leash, from its own station. */
  private onItsGround(selfId: string, other: ShipState): boolean {
    if (!this.leashed) return true;
    const station = this.stations.get(selfId);
    if (!station) return true;
    const { leash } = content().tuning.npc;
    return (other.x - station.x) ** 2 + (other.y - station.y) ** 2 <= leash * leash;
  }

  private nearestCandidate(selfId: string, role: NpcRole): string | undefined {
    const self = this.state.ships.get(selfId);
    if (!self) return undefined;
    let bestId: string | undefined;
    let best = Infinity;
    for (const [otherId, other] of this.state.ships) {
      if (!this.engages(selfId, otherId, other, role)) continue;
      if (!this.onItsGround(selfId, other)) continue;
      const d = (other.x - self.x) ** 2 + (other.y - self.y) ** 2;
      if (d < best) {
        best = d;
        bestId = otherId;
      }
    }
    return bestId;
  }

  private onImpact(event: ImpactEvent): void {
    if (!event.targetId) return;
    const taken = this.tally.get(event.targetId);
    const dealt = this.tally.get(event.shooterId);
    if (taken) {
      taken.damageTaken += event.damageDealt;
      if (!event.shielded) taken.hullDamageTaken += event.damageDealt;
      if (taken.firstHitTakenAt < 0) {
        taken.firstHitTakenAt = this.nowMs / 1000;
        const a = this.state.ships.get(event.targetId);
        const b = this.state.ships.get(event.shooterId);
        if (a && b) taken.firstHitRange = Math.hypot(a.x - b.x, a.y - b.y);
      }
    }
    if (dealt) dealt.hits += 1;
  }

  private writeOff(id: string): void {
    const ship = this.state.ships.get(id);
    if (!ship) return;
    ship.destroyedAt = Math.round(this.nowMs) || 1;
    ship.shield = 0;
    ship.target = '';
    const tally = this.tally.get(id);
    if (tally) tally.diedAt = this.nowMs / 1000;
    this.combat.retireRoundsOf(id);
  }

  alive(id: string): boolean {
    const ship = this.state.ships.get(id);
    return ship !== undefined && ship.destroyedAt === 0;
  }

  private step(): void {
    const dt = this.timing.dt;
    for (const [id, ship] of this.state.ships) {
      const runtime = this.runtimes.get(id);
      if (!runtime) continue;
      if (ship.destroyedAt > 0) {
        this.combat.dropBeams(id, runtime);
        ship.x += ship.vx * dt;
        ship.y += ship.vy * dt;
        continue;
      }

      let command: Cmd;
      const pilot = this.pilots.get(id);
      if (pilot) {
        const decision = pilot.decide(ship, runtime.profile, {
          nearestCandidate: (selfId) => this.nearestCandidate(selfId, pilot.role),
          candidate: (selfId, otherId) => {
            const other = this.state.ships.get(otherId);
            return other
              && this.engages(selfId, otherId, other, pilot.role)
              && this.onItsGround(selfId, other)
              ? other
              : undefined;
          },
          stationOf: (selfId) => this.stations.get(selfId) ?? { x: 0, y: 0 },
          integrityOf: (hullId) => this.runtimes.get(hullId)?.integrity ?? 0,
          muzzleSpeedOf: (hullId) => this.runtimes.get(hullId)?.muzzleSpeed ?? 0,
          now: () => this.nowMs,
        });
        ship.target = decision.target;
        command = decision;
      } else {
        command = this.controllers.get(id)?.(ship, runtime, this) ?? IDLE;
        if (command.target !== undefined) ship.target = command.target;
      }

      stepFlight(ship, command, runtime.profile, this.timing);
      const before = this.state.projectiles.size;
      this.combat.fire(id, ship, runtime, command.firePrimary, command.fireSecondary, dt);
      const fired = this.state.projectiles.size - before;
      const tally = this.tally.get(id);
      if (fired > 0 && tally) tally.shotsFired += fired;
      this.combat.holdBeams(id, ship, runtime, command.firePrimary, dt);
      this.combat.defend(id, ship, runtime);

      // `SystemRoom.regenerateShield`.
      const capacity = runtime.shieldCapacity;
      if (capacity <= 0) ship.shield = 0;
      else if (this.nowMs - runtime.lastHitAt >= runtime.shieldDelayMs && ship.shield < capacity) {
        ship.shield = clamp(ship.shield + runtime.shieldRegen * dt, 0, capacity);
      }
    }
    this.combat.step(dt, this.tick);
    this.tick += 1;
    this.nowMs += dt * 1000;
  }

  /** Run for a while, or until something has been decided. */
  run(seconds: number, until?: () => boolean): void {
    const steps = Math.round(seconds / this.timing.dt);
    for (let i = 0; i < steps; i += 1) {
      this.step();
      if (until?.()) break;
    }
  }
}

// --- Stand-ins for a captain -------------------------------------------------

/** The nearest live hostile, if there is one. */
function nearestHostile(self: ShipState, arena: Arena, within = Infinity): [string, ShipState] | undefined {
  let found: [string, ShipState] | undefined;
  let best = within;
  for (const [id, other] of arena.state.ships) {
    if (!other.hostile || other.destroyedAt > 0) continue;
    const d = Math.hypot(other.x - self.x, other.y - self.y);
    if (d < best) {
      best = d;
      found = [id, other];
    }
  }
  return found;
}

/** Does nothing at all. */
export const still: Controller = () => IDLE;

/** Burns in a straight line toward a point and never reacts. */
export function commuter(tx: number, ty: number): Controller {
  return (self, runtime) => {
    const bearing = Math.atan2(ty - self.y, tx - self.x);
    return {
      ...IDLE,
      turn: turnToward(self, bearing, runtime.profile),
      thrust: isAimedAt(self, bearing, 0.2) ? 1 : 0,
    };
  };
}

/** Turns directly away from the nearest hostile and burns. */
export function runner(): Controller {
  return (self, runtime, arena) => {
    const nearest = nearestHostile(self, arena);
    if (!nearest) return IDLE;
    const away = Math.atan2(self.y - nearest[1].y, self.x - nearest[1].x);
    return {
      ...IDLE,
      turn: turnToward(self, away, runtime.profile),
      thrust: isAimedAt(self, away, 0.5) ? 1 : 0,
    };
  };
}

/**
 * A captain who fights.
 *
 * `aimErrorRad` is a slowly wandering error in where they think the lead
 * point is and `reactionMs` delays what they see; zero for both is a bot that
 * no person is. It closes to `holdRange`, keeps the bow on the lead point,
 * and fires inside `fireRange` when the hull is wide enough to hit.
 */
export function duelist(options: {
  aimErrorRad: number;
  reactionMs: number;
  holdRange: number;
  fireRange: number;
  seed: number;
}): Controller {
  let phase = options.seed * 1.7;
  const seenAt: { t: number; x: number; y: number; vx: number; vy: number; id: string }[] = [];

  return (self, runtime, arena) => {
    const nearest = nearestHostile(self, arena);
    if (!nearest) return { ...IDLE, target: '' };
    const [markId, live] = nearest;

    seenAt.push({ t: arena.nowMs, x: live.x, y: live.y, vx: live.vx, vy: live.vy, id: markId });
    while (seenAt.length > 2 && (seenAt[1]?.t ?? Infinity) <= arena.nowMs - options.reactionMs) {
      seenAt.shift();
    }
    const oldest = seenAt[0];
    const seen = oldest && oldest.id === markId ? oldest : live;

    const range = Math.hypot(seen.x - self.x, seen.y - self.y);
    const speed = runtime.muzzleSpeed > 0 ? runtime.muzzleSpeed : 520;
    // A round carries the shooter's velocity, so the lead is on the difference.
    const lead = leadPoint(self.x, self.y, seen.x, seen.y, seen.vx - self.vx, seen.vy - self.vy, speed);
    phase += 0.013;
    const wobble =
      options.aimErrorRad * (Math.sin(phase * 2.1) * 0.6 + Math.sin(phase * 5.3 + 1) * 0.4);
    const aim = Math.atan2(lead.y - self.y, lead.x - self.x) + wobble;
    const toMark = Math.atan2(seen.y - self.y, seen.x - self.x);
    const off = Math.abs(shortestArc(self.angle, aim));
    // How wide the hull is from here, as an angle.
    const halfWidth = Math.atan2(14, Math.max(60, range));
    const closing = -(
      (seen.vx - self.vx) * Math.cos(toMark) + (seen.vy - self.vy) * Math.sin(toMark)
    );

    return {
      turn: turnToward(self, aim, runtime.profile),
      thrust: range > options.holdRange && off < 0.5 && closing < 140 ? 1 : 0,
      brake: false,
      firePrimary: range <= options.fireRange && off <= halfWidth + 0.02,
      fireSecondary: false,
      target: markId,
    };
  };
}

/** Flies a helm it is handed, and turns to fight anything that closes if told to. */
export function arriver(
  helm: (self: ShipState, runtime: ShipRuntime) => { turn: -1 | 0 | 1; thrust: 0 | 1; brake: boolean },
  fights: boolean,
): Controller {
  return (self, runtime, arena) => {
    if (fights) {
      const close = nearestHostile(self, arena, 380);
      if (close) {
        const bearing = Math.atan2(close[1].y - self.y, close[1].x - self.x);
        return {
          ...IDLE,
          turn: turnToward(self, bearing, runtime.profile),
          firePrimary: isAimedAt(self, bearing, 0.12),
        };
      }
    }
    return { ...IDLE, ...helm(self, runtime) };
  };
}
