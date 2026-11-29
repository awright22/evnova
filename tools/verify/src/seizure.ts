/**
 * A hold seized by a patrol, and the time the Prize Court allows on it.
 *
 * Spec section 19: in the Home Roads, carrying a monopoly good without good
 * standing with its holder is smuggling; "patrols scan, and being caught
 * means confiscation and a composition". The rule it rests on is unit-tested
 * and the scan itself had never been run end to end by anything, which is
 * how a seizure came to make the patrol open fire on the hull it had just
 * taken the goods from. That was found by a photograph, and a photograph is
 * not a check.
 *
 * Three captains are written into the world off the Countinghouse, where
 * Hallam's patrols stand: one who pays, one who does not, and one the House
 * licenses to carry what the other two are caught with. Nobody flies
 * anywhere. The scan is a chance on every turn of the world, so it is waited
 * for on the state, for as many turns as make missing it by bad luck one
 * run in a hundred thousand; and every figure the checks are held to is
 * the game's own.
 *
 *   pnpm verify:seizure
 */

import { ColyseusSDK, type Room } from '@colyseus/sdk';
import {
  ECONOMY_INTERVAL_MS,
  SERVER_MESSAGES,
  SystemState,
  content,
  type PortDef,
} from '@marque/shared';
import { requirePortFree, spawnGroup, stopGroup } from '@marque/harness';
import { runSeed, type SeedSpec } from '@marque/harness/seed';

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath, resolve } from 'node:path';

import { REPO_ROOT, sleep } from './harness.ts';

const PORT = 2601;

/** A Home Roads system, and the berth in it that the patrols stand off. */
const SYSTEM = 'hallam';

/** What each smuggler is carrying. Small: the composition is by the unit. */
const LEAF = 12;
const ALLOY = 10;

interface Check {
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

const checks: Check[] = [];

function record(name: string, passed: boolean, detail: string): void {
  checks.push({ name, passed, detail });
}

interface PurseSeen {
  marks: number;
  composition: number;
  grace: number;
}

interface Captain {
  readonly callsign: string;
  readonly room: Room<unknown, SystemState>;
  /** The latest purse, and the clock reading it arrived at. */
  purse: PurseSeen | undefined;
  /** What the patrol said when it took the hold, and when. */
  seized: { text: string; units: number; at: number } | undefined;
  /** The purse that followed the seizure: what was entered, and the time allowed. */
  entered: PurseSeen | undefined;
  /** Whether the hull read as posted on the wire at the moment of the seizure. */
  postedAtSeizure: boolean | undefined;
  /** When the Court posted them, if it has. */
  postedAt: number | undefined;
  /** Rounds a patrol has landed on this hull, and when the first one did. */
  patrolHits: number;
  firstPatrolHitAt: number | undefined;
}

function ownShip(captain: Captain): { posted: boolean; laden: number } | undefined {
  return captain.room.state.ships.get(captain.room.sessionId) as
    | { posted: boolean; laden: number }
    | undefined;
}

async function connect(sdk: ColyseusSDK, callsign: string, token: string): Promise<Captain> {
  if (token === '') throw new Error(`seizure: no device token was seeded for "${callsign}"`);

  const room: Room<unknown, SystemState> = await sdk.joinOrCreate<SystemState>(
    'system',
    { deviceToken: token, systemId: SYSTEM },
    SystemState,
  );

  const captain: Captain = {
    callsign,
    room,
    purse: undefined,
    seized: undefined,
    entered: undefined,
    postedAtSeizure: undefined,
    postedAt: undefined,
    patrolHits: 0,
    firstPatrolHitAt: undefined,
  };

  for (const type of SERVER_MESSAGES) room.onMessage(type, () => undefined);

  room.onMessage('purse', (payload) => {
    const purse = payload as PurseSeen;
    captain.purse = purse;
    // The purse goes out as the composition is entered and the notice after
    // it, so the first purse that owes anything is the seizure's own.
    if (captain.entered === undefined && purse.composition > 0) captain.entered = purse;
  });

  room.onMessage('scanned', (payload) => {
    const line = payload as { kind?: string; text?: string; seized?: number };
    if (line.kind !== 'seized' || captain.seized !== undefined) return;
    captain.seized = { text: line.text ?? '', units: line.seized ?? 0, at: Date.now() };
    captain.postedAtSeizure = ownShip(captain)?.posted;
  });

  room.onMessage('posted', () => {
    captain.postedAt ??= Date.now();
  });

  room.onMessage('impact', (payload) => {
    const hit = payload as { targetId?: string; shooterId?: string };
    if (hit.targetId !== room.sessionId || hit.shooterId === undefined) return;
    const shooter = room.state.ships.get(hit.shooterId) as { patrol?: boolean } | undefined;
    if (shooter?.patrol !== true) return;
    captain.patrolHits += 1;
    captain.firstPatrolHitAt ??= Date.now();
  });

  return captain;
}

/** Wait for something the server will report, and say what was seen if it never is. */
async function until(
  what: string,
  timeoutMs: number,
  ready: () => boolean,
  seen: () => string,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (ready()) return true;
    await sleep(100);
  }
  console.warn(`  ! gave up waiting ${Math.round(timeoutMs / 1000)}s for ${what}: ${seen()}`);
  return false;
}

/** Ask to be taken alongside; the refusal's reason if it is one, or nothing. */
async function land(captain: Captain, berth: string, settle: boolean): Promise<string> {
  try {
    await captain.room.request('land', { port: berth, settle });
    return '';
  } catch (error) {
    return (error as { reason?: string }).reason ?? 'unknown';
  }
}

async function main(): Promise<void> {
  await requirePortFree(PORT, 'a game server');

  const { tuning, systems, commodities } = content();
  const system = systems.get(SYSTEM);
  if (!system) throw new Error(`seizure: no system called "${SYSTEM}"`);
  // Patrols stand off a system's principal berth, so that is where a hull is
  // within hail of one without being flown there.
  const berth: PortDef | undefined = system.ports[0];
  if (!berth) throw new Error(`seizure: "${SYSTEM}" has no berth for a patrol to stand off`);
  if (system.region !== 'home-roads') {
    throw new Error(`seizure: "${SYSTEM}" is in ${system.region}, where no monopoly binds`);
  }
  if (tuning.world.patrolsBySecurity[system.security] <= 0) {
    throw new Error(`seizure: "${SYSTEM}" keeps no patrols, so nothing here will ever scan a hull`);
  }

  const { letters, law } = tuning;
  if (letters.monopolies.kessler !== 'leaf' || letters.monopolies.thirty !== 'alloy') {
    throw new Error(
      'seizure: this check carries Leaf as the House\'s good and Alloy as the Thirty\'s, and ' +
        `the tuning now has them as ${letters.monopolies.kessler} and ${letters.monopolies.thirty}`,
    );
  }
  if (!(law.seizureGraceSeconds > 0)) {
    throw new Error('seizure: the Court allows no time on a seizure, so there is nothing to check');
  }

  // As many turns of the world as leave a hull that should be scanned
  // unscanned one run in a hundred thousand, and no fewer than ten.
  const turns = Math.max(10, Math.ceil(Math.log(1e-5) / Math.log(1 - letters.scanChance)));
  const scanWaitMs = turns * ECONOMY_INTERVAL_MS;
  const graceMs = law.seizureGraceSeconds * 1000;

  const dir = mkdtempSync(joinPath(tmpdir(), 'marque-seizure-'));
  const worldEnv = {
    PORT: String(PORT),
    DATABASE_URL: joinPath(dir, 'world.db'),
    SNAPSHOT_DIR: joinPath(dir, 'snapshots'),
    NODE_ENV: 'development',
    INVITE_CODE: '',
    STARTING_SYSTEM: SYSTEM,
    STARTING_MARKS: '200000',
  };

  // Standing drifts back toward nothing on every turn of the world, so a
  // captain put exactly on the line is under it ten seconds later and is, by
  // the rule, a smuggler: the first run of this check seeded one there and
  // watched the patrol take their Leaf. A day's drift above the line is in
  // good standing for the whole of a run and for a long time after it.
  const licensedAt = letters.goodStanding + tuning.standing.decayPerDay;

  const specs: SeedSpec[] = [
    { callsign: 'Short Weight', at: berth.id, cargo: { leaf: LEAF } },
    { callsign: 'Long Credit', at: berth.id, cargo: { alloy: ALLOY } },
    {
      callsign: 'By Appointment',
      at: berth.id,
      cargo: { leaf: LEAF },
      standing: { kessler: licensedAt },
    },
  ];
  const tokens = await runSeed(specs, worldEnv);

  const server = spawnGroup('pnpm', ['exec', 'tsx', 'src/main.ts'], {
    cwd: resolve(REPO_ROOT, 'packages/server'),
    env: { ...process.env, ...worldEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let log = '';
  server.stdout?.on('data', (d: Buffer) => (log += d.toString()));
  server.stderr?.on('data', (d: Buffer) => (log += d.toString()));

  try {
    const healthy = Date.now() + 45_000;
    for (;;) {
      if (server.exitCode !== null) throw new Error(`server exited early:\n${log}`);
      try {
        if ((await fetch(`http://127.0.0.1:${PORT}/health`)).ok) break;
      } catch {
        // Not listening yet.
      }
      if (Date.now() > healthy) throw new Error(`server never became healthy:\n${log}`);
      await sleep(300);
    }

    const sdk = new ColyseusSDK(`ws://127.0.0.1:${PORT}`);
    const payer = await connect(sdk, 'Short Weight', tokens['Short Weight'] ?? '');
    const debtor = await connect(sdk, 'Long Credit', tokens['Long Credit'] ?? '');
    const licensed = await connect(sdk, 'By Appointment', tokens['By Appointment'] ?? '');

    // Everybody is in the sky with what they were given, and a patrol is
    // near enough to hail them. Said before anything is waited for: a scan
    // that never comes because there was nothing to scan, or nobody to do
    // it, is this tool's fault and must not be written up as the game's.
    const aboard = (captain: Captain): number => ownShip(captain)?.laden ?? -1;
    const settled = await until(
      'three hulls with their holds aboard',
      20_000,
      () => aboard(payer) === LEAF && aboard(debtor) === ALLOY && aboard(licensed) === LEAF,
      () => `aboard ${aboard(payer)}, ${aboard(debtor)}, ${aboard(licensed)}`,
    );
    if (!settled) throw new Error('seizure: the seeded captains never appeared with their cargo');

    const patrolWithin = (captain: Captain): number => {
      const own = captain.room.state.ships.get(captain.room.sessionId);
      if (!own) return Infinity;
      let nearest = Infinity;
      captain.room.state.ships.forEach((other) => {
        if (!other.patrol || other.destroyedAt > 0) return;
        nearest = Math.min(nearest, Math.hypot(other.x - own.x, other.y - own.y));
      });
      return nearest;
    };
    const hailed = await until(
      'a patrol within hail',
      30_000,
      () => patrolWithin(payer) <= letters.scanRange && patrolWithin(debtor) <= letters.scanRange,
      () => `nearest patrol ${Math.round(patrolWithin(payer))} and ${Math.round(patrolWithin(debtor))} off`,
    );
    record(
      'a patrol stands within hail of a hull put off the principal berth',
      hailed,
      `${Math.round(patrolWithin(payer))} and ${Math.round(patrolWithin(debtor))} units off, ` +
        `and it hails from ${letters.scanRange}`,
    );
    if (!hailed) throw new Error('seizure: no patrol is near enough to scan anybody');

    // --- The scan ----------------------------------------------------------

    const caught = await until(
      'both unlicensed holds to be scanned',
      scanWaitMs,
      () => payer.seized !== undefined && debtor.seized !== undefined,
      () =>
        `after ${turns} turns of the world at ${letters.scanChance} a turn: ` +
        `Short Weight ${payer.seized ? 'taken' : 'not'}, Long Credit ${debtor.seized ? 'taken' : 'not'}`,
    );
    record(
      'a patrol scans a hull carrying a monopoly good its captain has no standing to carry',
      caught,
      caught
        ? `both taken inside ${turns} turns`
        : `Short Weight ${payer.seized ? 'taken' : 'not'}, Long Credit ${debtor.seized ? 'taken' : 'not'}`,
    );
    if (!caught) throw new Error('seizure: the scan never came, so nothing after it can be checked');

    // The purse and the hold follow the notice by a patch at most.
    await until(
      'the holds and the purses to catch up with the notices',
      5000,
      () =>
        aboard(payer) === 0 &&
        aboard(debtor) === 0 &&
        payer.entered !== undefined &&
        debtor.entered !== undefined,
      () => `aboard ${aboard(payer)} and ${aboard(debtor)}`,
    );

    record(
      'the goods are confiscated: all of them, and nothing else',
      payer.seized?.units === LEAF && debtor.seized?.units === ALLOY && aboard(payer) === 0 && aboard(debtor) === 0,
      `took ${payer.seized?.units ?? '—'} of ${LEAF} Leaf and ${debtor.seized?.units ?? '—'} of ${ALLOY} Alloy; ` +
        `${aboard(payer)} and ${aboard(debtor)} left aboard`,
    );

    const leafOwed = Math.round(LEAF * law.compositionPerDamage);
    const alloyOwed = Math.round(ALLOY * law.compositionPerDamage);
    record(
      'and a composition is entered, by the unit',
      payer.entered?.composition === leafOwed && debtor.entered?.composition === alloyOwed,
      `${payer.entered?.composition ?? '—'} against a rule of ${leafOwed}, ` +
        `${debtor.entered?.composition ?? '—'} against ${alloyOwed}`,
    );

    // --- A fine before it is a warrant --------------------------------------

    const allowedOk = (captain: Captain): boolean =>
      (captain.entered?.grace ?? 0) > graceMs - ECONOMY_INTERVAL_MS &&
      (captain.entered?.grace ?? 0) <= graceMs;
    record(
      'the Court allows time to settle it, and the purse says how long',
      allowedOk(payer) && allowedOk(debtor),
      `${Math.round((payer.entered?.grace ?? 0) / 1000)}s and ` +
        `${Math.round((debtor.entered?.grace ?? 0) / 1000)}s of ${law.seizureGraceSeconds}s`,
    );

    record(
      'and the hull is not posted while it runs',
      payer.postedAtSeizure === false &&
        debtor.postedAtSeizure === false &&
        ownShip(payer)?.posted === false &&
        ownShip(debtor)?.posted === false &&
        payer.postedAt === undefined &&
        debtor.postedAt === undefined,
      `at the seizure: ${String(payer.postedAtSeizure)} and ${String(debtor.postedAtSeizure)}; ` +
        `now: ${String(ownShip(payer)?.posted)} and ${String(ownShip(debtor)?.posted)}`,
    );

    const leafName = commodities.get('leaf')?.name ?? 'leaf';
    record(
      'the notice says what was taken, what was entered and how long there is',
      (payer.seized?.text ?? '').includes(`${LEAF} ${leafName}`) &&
        (payer.seized?.text ?? '').includes(leafOwed.toLocaleString()) &&
        (payer.seized?.text ?? '').includes('before it posts you'),
      payer.seized?.text ?? '—',
    );

    // --- One pays -----------------------------------------------------------

    // Refused first without the money, the way any berth in the Home Roads
    // refuses a captain who owes: it is the asking to settle that opens it.
    const beforePaying = payer.purse?.marks ?? 0;
    const unpaid = await land(payer, berth.id, false);
    record(
      'a Home Roads berth will not take a captain who owes and has not come to pay',
      unpaid === 'posted-here' && payer.purse?.composition === leafOwed,
      unpaid === '' ? 'it took them alongside' : `refused: ${unpaid}`,
    );

    const paid = await land(payer, berth.id, true);
    await until(
      'the purse to show the composition settled',
      5000,
      () => payer.purse?.composition === 0,
      () => `composition ${payer.purse?.composition ?? '—'}`,
    );
    record(
      'and takes them alongside on the money when they have',
      paid === '' && payer.purse?.composition === 0 && payer.purse.grace === 0,
      paid === ''
        ? `composition ${payer.purse?.composition ?? '—'}, time left ${payer.purse?.grace ?? '—'}`
        : `refused: ${paid}`,
    );

    // Landing is the approach and then the berth's fee, so the purse is read
    // once the hull is alongside: what was owed and what a berth charges,
    // and not a mark more.
    await until(
      'the hull to be alongside',
      20_000,
      () => payer.room.state.ships.get(payer.room.sessionId) === undefined,
      () => 'still in the sky',
    );
    await until(
      'the landing fee to be taken',
      5000,
      () => (payer.purse?.marks ?? 0) === beforePaying - leafOwed - tuning.ports.landingFee,
      () => `purse ${payer.purse?.marks ?? '—'}`,
    );
    record(
      'for exactly what was entered, and the landing fee',
      (payer.purse?.marks ?? 0) === beforePaying - leafOwed - tuning.ports.landingFee,
      `${beforePaying} less ${leafOwed} less ${tuning.ports.landingFee} is ` +
        `${beforePaying - leafOwed - tuning.ports.landingFee}; the purse reads ${payer.purse?.marks ?? '—'}`,
    );

    record(
      'and a captain who paid inside the time was never posted or fired on for it',
      payer.postedAt === undefined && payer.patrolHits === 0,
      `posted: ${payer.postedAt === undefined ? 'never' : 'yes'}; rounds from a patrol: ${payer.patrolHits}`,
    );

    // --- One does not -------------------------------------------------------

    const seizedAt = debtor.seized?.at ?? Date.now();
    const left = Math.max(0, seizedAt + graceMs - Date.now());
    const posted = await until(
      'the time allowed to run out',
      left + 3 * ECONOMY_INTERVAL_MS,
      () => debtor.postedAt !== undefined,
      () => `still not posted ${Math.round((Date.now() - seizedAt) / 1000)}s after the seizure`,
    );
    const waited = (debtor.postedAt ?? Date.now()) - seizedAt;
    record(
      'a captain who lets the time run out is posted, and not before it has',
      // Never early is the property. The notice is stamped when it arrives
      // here and the allowance started a moment before it was sent, so the
      // measure can come up short by the time a message takes and no more.
      posted && waited >= graceMs - 1000,
      posted
        ? `posted ${(waited / 1000).toFixed(1)}s after the seizure, against ${law.seizureGraceSeconds}s allowed`
        : 'never posted',
    );

    record(
      'and no patrol fired on them inside it',
      debtor.firstPatrolHitAt === undefined || debtor.firstPatrolHitAt >= (debtor.postedAt ?? 0),
      debtor.firstPatrolHitAt === undefined
        ? 'no round from a patrol yet'
        : `first round ${((debtor.firstPatrolHitAt - seizedAt) / 1000).toFixed(1)}s after the seizure`,
    );

    await until(
      'the hull to read as posted on the wire',
      3000,
      () => ownShip(debtor)?.posted === true,
      () => `posted reads ${String(ownShip(debtor)?.posted)}`,
    );
    record(
      'the hull then reads as posted to everybody',
      ownShip(debtor)?.posted === true && debtor.purse?.grace === 0,
      `posted ${String(ownShip(debtor)?.posted)}, time left ${debtor.purse?.grace ?? '—'}`,
    );

    // The patrols answer for a posted captain. Waited for on the state: how
    // long a patrol takes to bring a gun to bear is its business.
    const answered = await until(
      'a patrol to answer for a posted captain',
      60_000,
      () => debtor.patrolHits > 0,
      () => `no round from a patrol; nearest ${Math.round(patrolWithin(debtor))} off`,
    );
    record(
      'and the patrols answer for them',
      answered,
      answered
        ? `first round ${(((debtor.firstPatrolHitAt ?? 0) - (debtor.postedAt ?? 0)) / 1000).toFixed(1)}s after the posting`
        : 'nothing fired',
    );

    // Still payable, the same way, once posted.
    const late = await land(debtor, berth.id, true);
    await until(
      'the late composition to be settled',
      5000,
      () => debtor.purse?.composition === 0,
      () => `composition ${debtor.purse?.composition ?? '—'}`,
    );
    record(
      'and a posted captain can still settle alongside',
      late === '' && debtor.purse?.composition === 0,
      late === '' ? `composition ${debtor.purse?.composition ?? '—'}` : `refused: ${late}`,
    );

    // --- One is licensed ----------------------------------------------------

    // Beside the other two for the whole of it: as many turns of the world
    // as caught both of them, and then the two minutes after.
    record(
      'a captain in good standing with the holder carries the same good unmolested',
      licensed.seized === undefined &&
        aboard(licensed) === LEAF &&
        (licensed.purse?.composition ?? 0) === 0 &&
        licensed.postedAt === undefined,
      `${aboard(licensed)} of ${LEAF} Leaf still aboard, composition ${licensed.purse?.composition ?? 0}, ` +
        `seeded at a standing of ${licensedAt} against ${letters.goodStanding} needed`,
    );

    await payer.room.leave();
    await debtor.room.leave();
    await licensed.room.leave();
  } finally {
    await stopGroup(server, { timeoutMs: 5000 });
    rmSync(dir, { recursive: true, force: true });
  }

  const failed = checks.filter((check) => !check.passed);
  console.log('\n=== A hold seized, and the time the Prize Court allows on it ===\n');
  for (const check of checks) {
    console.log(`${check.passed ? 'PASS' : 'FAIL'}  ${check.name}`);
    console.log(`      ${check.detail}`);
  }
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed.`);
  if (failed.length > 0) process.exitCode = 1;
}

await main();
