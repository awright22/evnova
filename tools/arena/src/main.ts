/**
 * `pnpm arena`: how fights and arrivals come out, measured.
 *
 * Two sets of seeded runs through the game's own simulation (see `arena.ts`):
 *
 * - Duels. A starter, flown with a person's lag and aim, against the two
 *   hulls the Unlettered fly: fighting, sitting still, drifting, running,
 *   and flying straight past.
 * - Arrivals. A hull comes out of a lane `arrivalStandoff` short of a berth
 *   and flies in on the game's own helm, through the ground the Unlettered
 *   hold in contested and in lawless space.
 *
 * Run it after changing anything in `tuning.npc`, a raider's draught, the
 * starter, or how a hull arrives, and read the table against the one in the
 * design log. `--runs 48` for more seeds than the default 24.
 */

import {
  LANDING_RANGE,
  LANDING_SPEED,
  Rng,
  arriveAt,
  content,
} from '@marque/shared';

import { Arena, IDLE, arriver, commuter, duelist, runner, still, type Controller } from './arena.ts';

const { blueprints, modules, tuning } = content();

function option(name: string, fallback: number): number {
  const at = process.argv.indexOf(`--${name}`);
  if (at < 0) return fallback;
  const value = Number(process.argv[at + 1]);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`arena: --${name} wants a positive number, and was given "${process.argv[at + 1] ?? ''}"`);
  }
  return value;
}

const RUNS = Math.round(option('runs', 24));
const SEEDS = Array.from({ length: RUNS }, (_, index) => index + 1);
const STARTER = 'prudent-return';
const RAIDERS = ['short-measure', 'force-majeure'] as const;
/** A berth of the middling size the data has. */
const BERTH_RADIUS = 100;

for (const id of [STARTER, ...RAIDERS, 'fair-wear-and-tear']) {
  if (!blueprints.has(id)) throw new Error(`arena: the catalogue has no draught called "${id}"`);
}

const mean = (values: number[]): string =>
  values.length === 0 ? '   -' : (values.reduce((a, b) => a + b, 0) / values.length).toFixed(0).padStart(4);

// --- Duels -------------------------------------------------------------------

interface Duel {
  died: boolean;
  won: boolean;
  seconds: number;
  damage: number;
  firstHitRange: number;
  theirShots: number;
  theirHits: number;
}

function duel(seed: number, enemies: readonly string[], controller: Controller, seconds: number): Duel {
  const arena = new Arena(`duel:${seed}`);
  arena.add('P', STARTER, 0, 0, 0, { controller });
  enemies.forEach((hull, index) => {
    const bearing = ((seed * 37 + index * 67) % 360) * (Math.PI / 180) * 0.15 - 0.3 + index * 0.5;
    const x = Math.cos(bearing) * 2800;
    const y = Math.sin(bearing) * 2800;
    arena.add(`E${index}`, hull, x, y, Math.atan2(-y, -x), { role: 'unlettered' });
  });
  const allDown = (): boolean => enemies.every((_, index) => !arena.alive(`E${index}`));
  arena.run(seconds, () => !arena.alive('P') || allDown());

  const mine = arena.tally.get('P');
  if (!mine) throw new Error('arena: the captain\'s hull has no tally');
  let theirShots = 0;
  let theirHits = 0;
  enemies.forEach((_, index) => {
    const theirs = arena.tally.get(`E${index}`);
    theirShots += theirs?.shotsFired ?? 0;
    theirHits += theirs?.hits ?? 0;
  });
  return {
    died: !arena.alive('P'),
    won: arena.alive('P') && allDown(),
    seconds: arena.nowMs / 1000,
    damage: mine.damageTaken,
    firstHitRange: mine.firstHitRange,
    theirShots,
    theirHits,
  };
}

function duels(label: string, enemies: readonly string[], controller: (seed: number) => Controller, seconds = 180): void {
  const outs = SEEDS.map((seed) => duel(seed, enemies, controller(seed), seconds));
  const hit = outs.filter((out) => out.firstHitRange >= 0);
  const shots = outs.reduce((sum, out) => sum + out.theirShots, 0);
  const hits = outs.reduce((sum, out) => sum + out.theirHits, 0);
  console.log(
    `  ${label.padEnd(52)} wins ${String(outs.filter((out) => out.won).length).padStart(2)}`
    + `  written off ${String(outs.filter((out) => out.died).length).padStart(2)}`
    + `  first hit from ${mean(hit.map((out) => out.firstHitRange))} u`
    + `  their accuracy ${shots === 0 ? '  -' : `${Math.round((100 * hits) / shots)}%`.padStart(4)}`
    + `  damage taken ${mean(outs.map((out) => out.damage))}`
    + `  ${mean(outs.map((out) => out.seconds))} s`,
  );
}

const human = (seed: number): Controller =>
  duelist({ aimErrorRad: 0.07, reactionMs: 220, seed, holdRange: 300, fireRange: 420 });
/** Set drifting across the line of approach once, and then hands off. */
const drifting: Controller = (self) => {
  if (self.vx === 0 && self.vy === 0) self.vy = 60;
  return IDLE;
};

console.log(`\nDuels: a starter with a person's lag and aim, ${RUNS} seeded runs a line`);
console.log(`  npc ${JSON.stringify(tuning.npc)}`);
console.log(`  bridge ${modules.get('hrc-bridge-1')?.hitPoints ?? '?'} hit points\n`);
duels('fights a force-majeure', ['force-majeure'], human);
duels('fights a short-measure', ['short-measure'], human);
duels('fights one of each', ['short-measure', 'force-majeure'], human);
duels('sits still under a force-majeure', ['force-majeure'], () => still, 90);
duels('drifts across a force-majeure at 60 u/s', ['force-majeure'], () => drifting, 90);
duels('runs from a force-majeure', ['force-majeure'], () => runner(), 120);
duels('runs from a short-measure', ['short-measure'], () => runner(), 120);
duels('flies straight past one of each', ['short-measure', 'force-majeure'], () => commuter(0, 1e6), 120);

// --- Arrivals ----------------------------------------------------------------

interface Arrival {
  alongside: boolean;
  died: boolean;
  seconds: number;
  damage: number;
  hullDamage: number;
}

function arrival(seed: number, hull: string, raiders: number, freighters: number, fights: boolean): Arrival {
  const rng = new Rng(`arrive:${seed}`);
  const arena = new Arena(`arrive:${seed}`);
  arena.leashed = true;

  const heading = rng.range(-Math.PI, Math.PI);
  const within = BERTH_RADIUS + LANDING_RANGE * 0.6;
  arena.add(
    'P',
    hull,
    -Math.cos(heading) * tuning.world.arrivalStandoff,
    -Math.sin(heading) * tuning.world.arrivalStandoff,
    heading,
    {
      controller: arriver(
        (self, runtime) => arriveAt(self, 0, 0, runtime.profile, within, LANDING_SPEED * 0.8),
        fights,
      ),
    },
  );

  // Where the room puts the Unlettered: an anchor `raiderStandoff` out, and
  // scattered about it.
  for (let index = 0; index < raiders; index += 1) {
    const bearing = rng.range(-Math.PI, Math.PI);
    const scatter = tuning.world.raiderScatter * Math.sqrt(rng.next());
    const about = rng.range(-Math.PI, Math.PI);
    const station = {
      x: Math.cos(bearing) * tuning.world.raiderStandoff,
      y: Math.sin(bearing) * tuning.world.raiderStandoff,
    };
    arena.add(
      `E${index}`,
      rng.pick(RAIDERS),
      station.x + Math.cos(about) * scatter,
      station.y + Math.sin(about) * scatter,
      rng.range(-Math.PI, Math.PI),
      { role: 'unlettered', station },
    );
  }
  for (let index = 0; index < freighters; index += 1) {
    const bearing = rng.range(-Math.PI, Math.PI);
    const off = BERTH_RADIUS + tuning.world.spawnStandoff;
    arena.add(`F${index}`, 'fair-wear-and-tear', Math.cos(bearing) * off, Math.sin(bearing) * off, bearing, {
      role: 'freighter',
    });
  }

  let alongside = false;
  arena.run(150, () => {
    if (!arena.alive('P')) return true;
    const ship = arena.state.ships.get('P');
    if (!ship) return true;
    const inRoads = Math.hypot(ship.x, ship.y) <= BERTH_RADIUS + LANDING_RANGE;
    if (inRoads && Math.hypot(ship.vx, ship.vy) <= LANDING_SPEED) alongside = true;
    return alongside;
  });

  const tally = arena.tally.get('P');
  if (!tally) throw new Error('arena: the arriving hull has no tally');
  return {
    alongside,
    died: !arena.alive('P'),
    seconds: arena.nowMs / 1000,
    damage: tally.damageTaken,
    hullDamage: tally.hullDamageTaken,
  };
}

function arrivals(label: string, hull: string, raiders: number, freighters: number, fights = false): void {
  const outs = SEEDS.map((seed) => arrival(seed, hull, raiders, freighters, fights));
  const safe = outs.filter((out) => out.alongside);
  console.log(
    `  ${label.padEnd(52)} alongside ${String(safe.length).padStart(2)}`
    + `  written off ${String(outs.filter((out) => out.died).length).padStart(2)}`
    + `  untouched ${String(outs.filter((out) => out.damage === 0).length).padStart(2)}`
    + `  damage taken ${mean(outs.map((out) => out.damage))} (hull ${mean(outs.map((out) => out.hullDamage)).trim()})`
    + `  ${mean(safe.map((out) => out.seconds))} s to the roads`,
  );
}

const { raidersBySecurity } = tuning.world;
console.log(`\nArrivals: out of a lane ${tuning.world.arrivalStandoff} units short of a berth, on the helm, ${RUNS} runs a line\n`);
for (const hull of [STARTER, 'fair-wear-and-tear']) {
  for (const [where, raiders] of [
    ['contested', raidersBySecurity.contested],
    ['lawless', raidersBySecurity.lawless],
  ] as const) {
    arrivals(`${hull}, ${where}, ${raiders} raiders`, hull, raiders, 0);
    arrivals(`${hull}, ${where}, ${raiders} raiders and 2 freighters`, hull, raiders, 2);
  }
}
arrivals(`${STARTER}, lawless, fights what closes`, STARTER, raidersBySecurity.lawless, 0, true);
console.log('');
