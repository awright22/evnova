# Design

Architecture, data model, message protocol, risks, and a dated log of decisions.
Scope lives in `docs/SPEC.md`; this file records *how* and *why*.

---

## 1. Architecture

### Processes

Two deployables, because they have different hosting needs:

```
┌─────────────────────────────┐        ┌──────────────────────────────────┐
│ Static client               │  wss   │ Game server (one Node process)   │
│ GitHub Pages                │ <────> │ container on an always-on host   │
│ Vite build, server URL      │        │ with a persistent volume          │
│ baked in at build time      │   https│                                   │
└─────────────────────────────┘        │  ┌────────────────────────────┐  │
                                       │  │ Colyseus                   │  │
                                       │  │  SystemRoom (one per       │  │
                                       │  │  occupied star system)     │  │
                                       │  └────────────────────────────┘  │
                                       │  ┌────────────────────────────┐  │
                                       │  │ World service              │  │
                                       │  │  economy, exchange,        │  │
                                       │  │  missions, news, on its    │  │
                                       │  │  own injected clock        │  │
                                       │  └────────────────────────────┘  │
                                       │  ┌────────────────────────────┐  │
                                       │  │ SQLite (Drizzle)           │  │
                                       │  └────────────────────────────┘  │
                                       └──────────────────────────────────┘
```

Rooms come and go with players. The world service does not: it owns the economy
and keeps ticking whether or not anyone is online, which is what makes prices
move overnight and NPC freight redistribute goods.

### Packages

| Package | Owns |
|---|---|
| `packages/shared` | Simulation, formulas, message types, content data and schemas. Deterministic, imported by both sides. |
| `packages/server` | Rooms, world services, persistence. Authoritative. |
| `packages/client` | Rendering, interface, audio, input. |
| `packages/solo` | The single-player build: the server in a Web Worker, its database in the browser, and the link between page and worker. |
| `tools/bot` | Headless client over the real protocol. |
| `tools/soak` | Accelerated soak run with a written report. |
| `tools/shots` | Scripted browser capture of every screen. |
| `tools/perf` | Frame-time percentiles for the reference scene. |
| `tools/play` | Scripted sessions through the real interface: a new player, a late game, and the single-player build with no server. |

`shared` is consumed as TypeScript source through its `exports` map, so there is
no build-order dependency: Vite bundles it for the client, esbuild bundles it
into the server, and `tsx`/Vitest load it directly. One source of truth, no
stale `dist`.

### The single-player build

A third deployable, for testing without a server: the same client and the same
server, both in the browser. `pnpm build:solo` writes static files to
`packages/solo/dist`.

```
┌──────────────────────────── one browser tab ────────────────────────────┐
│                                                                          │
│  Page                               Web Worker                           │
│  ┌──────────────────────────┐       ┌────────────────────────────────┐   │
│  │ The client, unchanged    │       │ The game server, unchanged     │   │
│  │                          │       │  rooms, routes, world service  │   │
│  │ fetch / WebSocket        │       │                                │   │
│  │ to ws://solo.invalid     │       │ SQLite as WebAssembly (sql.js) │   │
│  └───────────┬──────────────┘       │  in memory                     │   │
│              │ caught on the page   └──────────┬─────────────────────┘   │
│              └──── postMessage ────────────────┘                         │
│                                                │ whole database, as bytes │
│                                         IndexedDB (kept between visits)  │
└──────────────────────────────────────────────────────────────────────────┘
```

The client is built to talk to an address that cannot exist
(`ws://solo.invalid`). On the page, `fetch` and `WebSocket` are replaced for
that one host with versions that post the request to the worker
(`packages/solo/src/page.ts`). In the worker, the server's rooms are joined
through `connectClientToRoom` with a client object that sends bytes back over
`postMessage` instead of a socket (`loopback.ts`, `host.ts`). Nothing in the
client or the rooms is different: the same join, messages, prediction and
validation, with the network taken out from under them.

The server's database is the same `Store` interface on sql.js
(`packages/solo/src/sqlite.ts`). The worker writes the whole database to
IndexedDB about 150 ms after each committed transaction and checks every two
seconds for anything else, and reads it back when the page is next opened.

What differs from a real server, on purpose:

| | Against a server | Single-player build |
|---|---|---|
| Other captains | Up to the group | None. NPC traffic only |
| The world when nobody is playing | Keeps running | Stopped. It resumes where it was |
| Admin rights | Callsigns in `ADMIN_CALLSIGNS` | Every captain (`*`) |
| Invite code | Set by the owner | None |
| Daily snapshots | Written to disk | None. The browser's storage is the only copy |
| A second tab | A second connection | Refused: two would save over each other |

### The authority rule

Clients send **inputs and intents only** — never state, never results. The
server owns position, damage, balances and prices. Every inbound message is
validated for type, range and state, and rejected with a typed reason. Input
packets are additionally range-sanitised in place by Colyseus before the
simulation reads them, so a client cannot widen its own control authority by
encoding an out-of-range axis.

---

## 2. Netcode

Built on the Colyseus 0.18 prediction stack rather than a hand-rolled one. The
relevant primitives, and how this project uses them:

| Primitive | Side | Use here |
|---|---|---|
| `defineInput(ShipInput, { sanitize, idle })` | server | One buffered input per client per tick, range-clamped |
| `setFixedTimestep(step, 30, { subSteps: 2 })` | server | Authoritative loop; advertises the rate to clients |
| `room.input({ type: ShipInput })` | client | The only thing that stages and sends input |
| `predict.reconciler(self, { input, step })` | client | Local ship: predict, roll back, replay |
| `predict.attachAll('ships', { mode: 'lerp' })` | client | Remote ships, interpolated ~100ms in the past |
| `allowRewindState` + `rewind.lastSeenBy` | server | Hit registration against what the shooter saw (M2) |
| `predict.spawns` | client | Predicted projectiles handed off to authoritative ones (M2) |
| `ctx.predict` / `ctx.memo` / `ctx.isReplay` | both | One-shot events, frozen values, presentation-only effects |

### The contract we have to keep

One input per fixed step; everything the step reads lives on the input schema;
send before you read; no raw side effects inside the step; inputs stay flat
primitives; input rate equals step rate equals tick rate.

`stepFlight` in `packages/shared/src/sim/flight.ts` is the single step function.
The server calls it from its fixed loop against the authoritative `ShipState`;
the client calls the same function from the reconciler against its predicted
mirror. There is no second copy.

### Rates

| Rate | Value | Why |
|---|---|---|
| Tick / input rate | 30 Hz | One input per step. Enough for inertial flight; keeps input bandwidth modest. |
| Physics sub-steps | 2 (60 Hz) | Integration accuracy for turning and thrust taper without doubling wire traffic. |
| State patch rate | 20 Hz | The correction cadence clients reconcile against. |
| Remote interpolation delay | 100 ms | Two patch intervals, per the netcode guidance on buffer underruns. |

### How we know it works

The bot runner reports the SDK's own drift telemetry and classifies it with the
SDK's own `classifyDrift`, so our verdict and the dev panel can never disagree.
A persistent correction EMA means the simulations genuinely diverge; spikes that
decay are network jitter.

Measured at M0 with four clients and `COLYSEUS_LATENCY=150`: drift EMA and peak
both `0.0000`, status `matched`, six inputs in flight — exactly what 200 ms
round trip at 30 inputs/second predicts.

---

## 3. Data model

SQLite through Drizzle. Economic actions are single transactions: they fully
apply or they do not happen. Credits, cargo, fuel and share quantities are
integers, and every change goes through the ledger module tagged with a faucet
or sink category — balances are never written directly.

Tables, as planned per milestone (authored when each lands):

| Table | Milestone | Notes |
|---|---|---|
| `accounts` | M3 | callsign, device token hash, recovery phrase hash, admin flag |
| `captains` | M3 | marks, current system, current ship, last port, licence |
| `ships` | M3/M5 | owned hulls, parked port, blueprint ref, damage state |
| `blueprints` | M5 | module grid, name, owner, share code |
| `ledger` | M4 | append-only: captain, delta (marks), category, reason, timestamp |
| `stockpiles` | M4 | port × commodity: stock, target, rate, capacity |
| `holdings` | M6 | captain × listed company: shares, cost basis |
| `pools` | M6 | listed company: share reserve, marks reserve, fee accrual |
| `earnings` | M6 | listed company: per-period earning events by class |
| `standings` | M7 | captain × chartered company; letters of marque held |
| `missions` | M7 | commission template, parameters, state, deadline |
| `news` | M6 | Gazette headline, class, system, timestamp |

Fast-changing state (positions) is not a transaction: it flushes every few
seconds and on shutdown, which bounds loss to the few seconds the spec allows.

---

## 4. Message protocol

Three channels, each with a different guarantee:

1. **Input** — `ShipInput`, 30/s, via `room.input()`. Flat primitives, buffered,
   sanitised. Flight only.
2. **Intents** — request/response messages that need a result: buy, sell, build,
   refit, place an order, accept a mission, trade with a player. Declared on the
   room's `messages` map, validated with a Zod schema via `validate()`, and
   rejected with `ctx.reject('typed-reason')`. The client awaits the reply.
3. **State** — synchronised schema, server to client, 20/s patches.

Rejection reasons are a closed set shared from `packages/shared`, so the client
can render a designed state for each rather than printing raw error text.

---

## 5. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Cross-engine trig differences (`Math.sin`/`atan2` are not bit-identical across JS engines) | Small persistent prediction drift between a browser and the server | Measured at 0.0000 so far. The reconciler smooths sub-visible error by design. If drift appears, replace trig in the step with a deterministic polynomial implementation. |
| `drizzle-orm` 1.0 is a release candidate, required by `@colyseus/database` | A breaking change mid-build | Pin exactly. The ledger and economy sit behind a repository layer so the ORM is replaceable. |
| TypeScript 7 (native port) is current, but `typescript-eslint` only supports `<6.1` | Lose type-aware lint rules, or lose the newest compiler | Pinned to TypeScript 6.0.3 to keep type-aware linting. Revisit when the lint toolchain catches up. |
| Economy exploits (wash trading, self-dealing, order splitting) | A friend group's economy dies in a weekend | Invariants 1–6 are automated tests, and the soak run includes bots that deliberately try to exploit. |
| Procedural ship art looks like programmer art | Fails the quality bar on the project's second pillar | One renderer, one style, driven by `ART_DIRECTION.md`; judged from captures, not from code. |
| Performance budget with 30 ships / 300 projectiles / 3000 particles | Below 60 fps on integrated graphics | Blueprints render once to a texture; particles are pooled and drawn in batches; `tools/perf` reports percentiles against the reference scene every milestone. |
| Context resets across a long build | Lost decisions, repeated mistakes | This file plus `docs/PROGRESS.md` are the memory. Every decision gets a dated line below. |
| A fact about the build container written down as a fact about everywhere | Code that works only here, and is found by whoever runs it somewhere else first | Cycle 3's blocker was this four times over and cycle 4's was twice more. `CLAUDE.md` forbids it in `tools/`; CI runs the same commands on a different machine; and CI now builds and boots the production image, which nothing had ever done. |

---

## 6. Decision log

**2026-11-19 — Package scope `@marque/*`.** Named after the game, which spec
section 19 fixes. Short enough to read well in imports.

**2026-11-19 — Two deployables, not one.** The Colyseus Vite plugin can host the
server inside Vite and emit a single deployable, and its dev HMR for room code
is genuinely nice. Rejected for the foundation because the spec deploys the
client to GitHub Pages and the server to a container host: one process in dev
and two in production would mean the dev topology never exercises the real one.
`pnpm dev` runs both in parallel instead — Vite HMR for the client, `tsx watch`
for the server.

**2026-11-19 — `shared` is consumed as TypeScript source.** Its `exports` map
points at `./src/index.ts`. Removes build ordering entirely and guarantees the
client, server, tests and tools all compile the same source. Relative imports
carry explicit `.ts` extensions so Node, tsx, Vite, esbuild and Vitest all
resolve them identically.

**2026-11-19 — TypeScript 6.0.3, not 7.** TypeScript 7 is current stable but
`typescript-eslint` 8.73 requires `<6.1.0`. Type-aware lint rules
(`no-floating-promises`, `no-misused-promises`) catch real bugs and are worth
more over a long build than the newest compiler. Logged as a risk to revisit.

**2026-11-19 — 30 Hz tick with 2 physics sub-steps.** Input bandwidth stays at
30 frames/second while integration runs at 60 Hz. Colyseus cascades `subSteps`
to the client so replay reproduces the sub-stepped trajectory exactly. Chosen
now because changing the tick rate later would invalidate every tuned number.

**2026-11-19 — Thrust tapers on velocity along the facing, not on raw speed.**
`taper = clamp(1 - (v · facing) / topSpeed, 0, 1)`. Gives the spec's "no hard
clamp" asymptote, and burning against your own momentum keeps full authority,
which is what makes the brake feel like a real retrograde burn.

**2026-11-19 — The brake nulls residual velocity below one step's authority.**
Braking below `thrustAccel × dt` would overshoot through zero and oscillate — it
did, and a test caught it. The threshold scales with thrust and `dt`, so it is
step-rate independent and identical on both sides of the wire.

**2026-11-19 — Angular damping uses the closed form `exp(-rate × dt)`.** Rather
than `angVel -= angVel × rate × dt`, so the result does not depend on how the
step was subdivided. Keeps sub-stepping consistent with a single large step.

**2026-11-19 — Steering lives in `shared`, not in the bot.** `turnToward` and
`seekPoint` produce the same `FlightCommand` a human holds on the keyboard, so
NPC pilots in M2/M7 fly through exactly the same physics as players, and the
bots exercise the real path.

**2026-11-19 — Position and velocity ship as `float32`, not quantised.**
`t.angle()` and `t.quantized()` would roughly halve the bytes, but quantisation
applies on the schema field while the client's predicted mirror is a plain
float, so introducing it without measuring risks a systematic prediction
mismatch. Deferred to M1, where bandwidth can be measured and the dev panel can
confirm prediction behaviour.

**2026-11-19 — Drift tolerance of 2 units/s, with a 50-unit snap.** The
reconciler mirrors every scalar field, so corrections are measured across
velocity too, where values run to a few hundred. 2 units/s is 0.6% of top speed
(~0.07 units of position error per step — invisible), while a real determinism
break grows without bound and crosses it immediately. `snap` absorbs
spawn-scale jumps so they are excluded from the telemetry rather than reading as
divergence.

**2026-11-19 — `@colyseus/database` for persistence.** It is Drizzle underneath
(which the spec requires), handles migrations, supports SQLite, extends with our
own tables through its table factory, and unlocks `@colyseus/admin` for M8's
admin page plus `db.configs` for the spec's hot-reloadable tuning data. The cost
is a `drizzle-orm@rc` pin, logged as a risk.

**2026-11-19 — `noUncheckedIndexedAccess` on, `exactOptionalPropertyTypes`
off.** The first catches real undefined bugs in the grid and array code this
game is full of. The second mostly generates noise against third-party option
objects.

**2026-11-19 — Setting replaced: the game is Marque.** The owner supplied a
revised spec whose section 19 fixes the setting, companies, vocabulary, voice,
palette and typefaces. The architecture was unaffected — the netcode, the
shared flight step, the bot, the harness and CI all carried over unchanged —
so the change was confined to naming, palette, type and copy. Packages renamed
`@manifest/*` to `@marque/*`.

**2026-11-19 — Two palette values lightened for AA, hues held.** The spec fixes
the hues and says to adjust lightness for contrast. `--text-muted` `#5C6777`
reached only 2.95:1 on a raised panel and `--danger` `#E5484D` only 4.33:1,
both failing AA for text. Raised to `#788597` and `#E64F54`: 4.51:1 and 4.52:1
on raised, with hue held to within 1° and saturation unchanged. Every other
specified value passes as given. Livery cobalt (3.58:1) is never used for type.

**2026-11-19 — EB Garamond is loaded only where documents render.** The third
face is reserved for in-world paper, so it is not imported in the client entry
point alongside the two Plex faces. Seeing a serif should mean you are reading
something an institution issued, and the bytes should not be spent before one
is on screen.

**2026-11-19 — The stamp is specified before it is built.** Confirming a
purchase, build, trade or commission is the game's signature interaction, so
its four-phase sequence, timings and reduced-motion behaviour are written into
`docs/ART_DIRECTION.md` now rather than being improvised at M4. It is the one
interaction the spec singles out for the most care.

**2026-11-19 — Tool CLIs strip the forwarded `--`.** `pnpm run x -- --flag`
forwards the bare separator into `process.argv`, and Node's `parseArgs` reads
it as end-of-options and then rejects the real flags as positionals. All four
tool CLIs filter it out.

**2026-11-19 — Metrics sources expose counts as functions.** The metrics
registry holds `() => number` rather than numbers, so `/metrics` reports each
room as it is now instead of as it was when it registered, and the room needs
no `this` alias.

**2026-11-20 — The shared step rounds to float32 after each sub-step.** The
synchronised state carries position, velocity and angle as `float32`, while a
client's predicted mirror is an ordinary float64 object. Integrating at two
precisions drifts systematically — slowly at low speed, faster near top speed
where the thrust taper is steepest. `Math.fround` on the six body fields puts
both sides and the wire on one grid, for six calls per sub-step.

**2026-11-20 — Drift telemetry is only meaningful when the frame loop is fed.**
Two browser clients on a software rasteriser both reported `diverging` with a
correction EMA around 7, while a single client on the same machine reported
`matched` at 0.0000 and the derived profiles were identical to the server's.
The cause was neither simulation nor network: at two frames a second the
reconciler's corrections are large because the client barely runs. `pnpm
verify` therefore runs at 640x360, and any drift reading taken under a starved
loop is to be distrusted.

**2026-11-20 — World scale: one cell is 6 units, drawn at 3 pixels per unit.**
A six-cell shuttle is 36 units and reads as about 110px, and a hull at top
speed crosses a 1080p screen in just under three seconds. The star and port
radii in the system data are visual sizes rather than astronomy: a top-down
view draws them at a fixed scale, so a true-scale star would be wider than the
screen at any distance.

**2026-11-20 — Blueprints render once to a texture, anchored at the centre of
mass.** Every hull flying a draught shares one texture. The anchor is the
centre of mass because that is the point the simulation tracks and the hull
rotates about, so the sprite and the physics agree without a per-frame offset.

**2026-11-20 — World objects are culled against the view.** The star's corona
is larger than the viewport, and submitting it off screen cost more fill than
the rest of the scene together. The same list will carry asteroids and wrecks
later, so the cull is a property of the scene rather than a special case for
the star.

**2026-11-20 — `pnpm verify` is a separate tool from `pnpm shots`.** Captures
are for judging look; verification drives the real client to prove behaviour.
They need the same stack but answer different questions, and later milestones
add checks here — the scripted new-player build in M5, onboarding in M9.

**2026-11-20 — Audio is synthesised, not sampled.** Openly licensed audio
sources are unreachable from this environment, and the spec's stated fallback
is Web Audio synthesis. The engine is filtered brown noise plus a low
oscillator, with brightness and level following throttle over 80ms. The bus
structure (master, music, effects, interface) is in place so the M9 mix has
somewhere to land.

**2026-11-20 — Rounds are synchronised as a birth, not a path.** A gun round
travels a straight line from a known position at a known time, so its entry is
written once and clients reckon it forward. Three hundred rounds in flight cost
three hundred adds and three hundred removes rather than a stream of positions.
Missiles steer, so their entry is refreshed every four ticks, which is the only
place the wire carries a round's path.

**2026-11-20 — No lag compensation for travelling rounds.** `allowRewindState`
is for hitscan: rewinding a round that takes a second to arrive would be wrong,
because both sides can see it in flight. Travel time is the game — it is why
the lead indicator exists. Rewind arrives with beam weapons in M8, where it is
the right tool.

**2026-11-20 — The grid is the hitbox, and the sweep is a segment.** A round is
walked through the hull's local cell space at half-cell steps and resolves to
the module it struck. A point test at the end position tunnels straight through
a one-cell module at any plausible round speed, which a test now holds against.

**2026-11-20 — Unknown message types and failed validation must not
disconnect.** Colyseus disconnects with close code 4002 for both, by design. A
version skew or a stray message would then read to a player as a mysterious
drop. A `'*'` fallback handler counts and ignores unknown types, intents are
sent as requests so a refusal settles the promise with a typed reason, and
`onUncaughtException` keeps a handler bug from taking the process down.

**2026-11-20 — The intent channel is rate limited per connection.** The spec
asks for it, and the fallback handler makes it necessary: without a budget,
unknown messages would be a free way to make the server write logs.

**2026-11-20 — Gun rounds fire at 520 units a second, not 900.** At 900 a round
crossed the whole view between frames on a loaded machine: rounds were real but
unreadable, and leading a target meant nothing. Slower rounds are visible, and
the lead indicator earns its place.

**2026-11-20 — NPCs produce a flight command and two fire bits.** An Unlettered
pilot's output is the same shape a keyboard produces, so the simulation cannot
tell them apart and anything true of a captain's hull is true of theirs.

**2026-11-20 — Effects are pooled into two Graphics objects.** The budget is
three thousand particles; a container with three thousand children costs more in
transform maths than the drawing does. A fixed pool also bounds a long fight:
when it is exhausted the effect is dropped rather than the pool grown.

**2026-11-19 — Rooms are matched on `systemId`, and the client asks where it
is.** `joinOrCreate` matches by room name alone, so a captain bound for Parity
could be put into whichever room happened to be open, and persisting a captain
writes the room's system back to their row: the mismatch did not stay a
mismatch, it moved them. The matchmaker filters on the system, the client
looks up the captain's own row over HTTP before joining because only the
server can read it, and the room refuses a captain whose row names a different
system so no client can cause the move by leaving an option out.

**2026-11-19 — `onAuth` returns `true` for a client with no account.**
Colyseus reads `undefined`, `null` and `false` alike as a refusal, so
returning `undefined` for an anonymous tool silently failed every such join.
`true` is the "allowed, carrying nothing" answer, and `onJoin` reads that
marker rather than a cast.

**2026-11-19 — Reconciliation covers the six fields the shared step owns.**
The reconciler mirrors every scalar field of the schema by default, which
pulled in shield: the server regenerates it from the time since the last hit
and the hull's power state, neither of which the client simulates, so every
fight produced corrections the client could not have predicted. Shield,
module damage and the rest arrive as plain state.

**2026-11-19 — The global chat channel goes through Colyseus presence.** It
reaches every room in the process today and every process behind Redis
presence without a code change, which is the one thing a bespoke in-process
fan-out would have cost later. The system channel is a room broadcast.

**2026-11-19 — The opening kit is derived, not written down.** A new captain's
Propellant and shields come from the starting draught's own capacity rather
than from constants, because the two had already drifted: the grant was 60
into tanks that hold 30, and shields opened at nothing. Content load fails if
the starting draught or system is not real.

**2026-11-19 — Raider and patrol counts come from the system's security
level.** They were a literal 2 per room, so the Unlettered hunted the Home
Roads, where the lore says patrols answer. A tool can still ask for a set
number.

**2026-11-19 — The esbuild bundle externalises only third-party
dependencies.** `packages: 'external'` externalised the workspace package too,
so the production bundle imported `@marque/shared` as TypeScript from
`node_modules` and died on boot — it had never been run. The external list is
read from the manifest, so a new dependency cannot silently break it.

**2026-11-19 — The daily snapshot writes to a temporary name and renames.**
`VACUUM INTO` refuses to write over an existing file and the day already taken
was only held in memory, so a server restarted later the same day failed every
time and left that day's backup frozen at whatever the first boot held.

**2026-11-19 — Harnesses start a process group and signal the group.** Every
one started the server through `pnpm exec`, which makes the server a
grandchild: signalling the child left it listening, the next run's health
check found the orphan with its old database, and every assertion then ran
against the wrong process. The handling lives in `tools/harness`, used by all
four, and the persistence check refuses to start when something is already on
its port.

**2026-11-19 — The flush interval is 2 seconds and is reported on
`/health`.** It is exactly how much of a captain's position a hard kill can
cost, so the persistence check computes its bound from the running server's
own figure and the draught's top speed rather than from a number written out
separately, which had drifted past what the server actually guaranteed.

**2026-11-19 — `?harness=1` publishes the room on `window`.** A capture that
cannot read bearings cannot fly, and a screenshot of a staged state is not
evidence of anything. The flag is inert without it and grants nothing the
server would honour, since the server is authoritative.

**2026-11-19 — NPCs ask for the nearest candidate, not a list of them.**
Building and filtering an array of candidates for every NPC on every tick was
the server's largest source of short-lived garbage, and the collection that
eventually followed showed up as a single 54.8 ms tick against a 0.65 ms p99
— which the spec counts as a bug. The room now walks the ships once and keeps
the best, allocating nothing. Worst tick fell to 5.1 ms and the mean tick by
about a quarter.


**2026-11-20 — An order is priced by walking it a unit at a time.** A closed
form would be faster and would make invariant 2 an argument; summing the
ladder makes it true by construction, because splitting an order is literally
what the integration does. At the order sizes a hold can carry, the loop is
not worth optimising away.

**2026-11-20 — A berth's target stock, capacity and drift all follow from one
pair of rates.** What it makes and what it eats, in units an hour, are the
only numbers authored per berth; everything else is derived. Authoring four
numbers per commodity per berth would have been 1,280 figures nobody could
keep coherent.

**2026-11-20 — Freight is the floor under the economy, not its market
maker.** Holding every berth within a few per cent of target left a captain
nothing to carry, so freight only acts on an imbalance past a quarter and
moves slowly. The band it leaves open is the trade.

**2026-11-20 — Berths hold five days of throughput.** At eighteen hours a
berth emptied between freight runs and spent its life at the price ceiling,
which is not a market. The time constant has to be long enough that a
captain's hold is a nudge rather than a shock.

**2026-11-20 — The spread is six per cent and the landing fee twenty-five
marks.** At twelve and sixty, the costs of a leg exceeded the entire margin
on the starting draught's twenty-unit hold: the only possible trade was a
losing one, whatever route was flown. The soak measured it. Both numbers
scale against a hold rather than a purse, so the shipyard's larger holds are
what make trading properly profitable.

**2026-11-20 — The soak measures net worth, not marks.** A captain halfway
through a voyage is holding cargo they paid for; counting only the purse
called every trading bot a loss-maker for being mid-run, and turned a +89 a
captain into a -553.

**2026-11-20 — The economy runs on a scalable clock.** `ECONOMY_TIME_SCALE`
is 1 in production and high in the soak, scaling elapsed time rather than the
tick rate, so the world moves the same distance however often the timer
fires. Without it a soak proves only that a brand-new world sits at its
targets, which it does by construction.

**2026-11-20 — A push message may not share a name with a request.** They are
one name space, so a push called `staple` was delivered as the answer to the
`staple` request and the real answer never arrived. The push is `market`.

**2026-11-20 — One resolver decides what a captain flies.** The `ships` row
with nowhere parked beats the draught named on the captain's row. Before this,
`spawnHull` only knew content blueprints, so a built hull was stored and never
flown. Everything — the simulation, the purse, the Yard — goes through
`hullFor`, so the three cannot disagree.

**2026-11-20 — A built hull's grid travels as a share code.** Spec section 7
asks for export and import, so the encoding had to exist; using it for state
as well means one tested, deterministic format rather than a second nested
schema for module grids. The field never changes over a hull's life, so it
costs its bytes once on arrival. The client's `HullBook` reads like the
catalogue and learns a built hull the first time it sees one, which left every
existing lookup site unchanged.

**2026-11-20 — Share codes carry a dictionary, not catalogue indices.**
Placements refer to modules through ids carried in the code itself, so adding
a fitting to `modules.json` or reordering the file cannot silently turn one
captain's gun into another's cargo bay. Base64url and UTF-8 are hand-rolled
because this runs in both runtimes and they disagree about `btoa`, `Buffer`
and `atob`. A CRC-16 catches a mistyped paste.

**2026-11-20 — Yards stock by maker as well as by tier.** Spec section 7 asks
that higher tiers be sold only at certain ports; section 19 already gives the
three companies monopolies, so the gate follows from the setting rather than
being invented beside it. One rule, `stocksModule`, is read by the editor to
decide what to offer and by the Yard to decide what to fit, so the palette
cannot show something the counter will refuse.

**2026-11-20 — Turrets traverse.** `weapon.tracking` was declared in the
schema and read nowhere: `aimOf` snapped a turret to its mark in the same tick
it was given one. Rather than delete a stat spec section 8 describes, each
mount holds a bearing relative to the hull and comes round at its own rate,
whether or not the trigger is down. A mount with no traverse rate stays
instant, which is what every turret did before.

**2026-11-20 — `placeAll` throws; client messages must not.** Throwing on an
unknown module id is right for a programming error and wrong for a message
from a client, where it escaped the intent handler instead of refusing. Every
path that takes placements from a client checks them against the Register
first and refuses with `unknown-fitting`.

**2026-11-20 — The editor quotes on the basis the build will use.** It
credited the fittings on the hull being flown, but the starter draught is not
owned, so the server charged for a new hull outright — 29,680 marks against a
quoted 1,008. The quote and the build now read the same `flyingId`.

**2026-11-20 — Hit-testing goes through the SVG's own transform.** The grid
keeps its aspect and is centred in its column, so dividing the viewBox by the
bounding box was wrong by the letterbox whenever the two aspects differed.
`getScreenCTM` is the transform the browser drew with.

**2026-11-20 — Earnings are measured, not guessed.** Twice I valued the ten
companies from figures I estimated, and twice every listing decayed to its
floor within minutes: the first set was three orders of magnitude too small
and took a pool down to ten shares, where integer rounding froze the quote;
the second was forty times too large. The third set comes from a soak run
with the going-concern floor removed, which reports what the world actually
pays each company in a market tick. Floats follow from the earnings and a
target price, and are wide enough that a pool holds thousands of shares —
a pool of a few hundred cannot express a price move at all.

**2026-11-20 — Invariant 6 is a property of the tuning.** A captain who lifts
a company's earnings by a mark gains `holdingCap * smoothing * multiple` on
their own holding, whatever the float. Below one, self-dealing cannot pay
however it is attempted. The content loader computes it at startup and
refuses to boot above one, so the world cannot be tuned into a state where it
cannot hold its own invariant.

**2026-11-20 — The leaderboard is worked out on a cadence.** It walks every
captain on the books and re-derives the build cost of every hull they own.
Doing that on the room's tick path, every time the market moved, took the p99
over the 4ms budget in spec section 3. It is a board, so a few seconds stale
costs nothing.

**2026-11-20 — Stylesheets are global; block names are a shared namespace.**
The Bourse's chart called itself `chart` and took the galaxy map's overlay
rules. Named on the avoid list in `docs/ART_DIRECTION.md`.

**2026-11-20 — A chain ends at its charter's seat.** The three chains' last
beats deliver to neutral systems, so gating the ending on "a berth this
charter owns" meant the choice could be made anywhere except where the chain
had just finished. The seat — the berth that issues the company's letters —
is the one address where a captain makes a declaration in person.

**2026-11-20 — The Prize Money chain reads correctly as written.** The
evidence has two halves: the capture was of a Kessler subsidiary flying false
papers, and the letter was served after it. Both are true, so a captain who
perjures is not inventing a defence, only moving a date — which is why
Reprisal pays for it and why it is worth a captain's while.

**2026-11-20 — Screens that need a history get a seeded captain.** A capture
of a brand-new account can only ever photograph empty screens. The shot
harness writes captains before the server opens the database — standing, a
berth to be alongside, a chain already run — using the server's own services
in a process with the server's own environment, and puts their device token
in the page's storage. No seam in the shipped server, and the seeded world
is one the real code would have produced.

**2026-11-20 — Fleets are convoys.** Spec section 12 calls them fleets in the
plain terms; the player reads "convoy", which is what ships travelling
together for mutual protection are called in a setting where every loss is
somebody's insurance claim. Not a new institution and not a new proper noun:
spec section 19 is fixed, and this is a common noun in the register it
already uses.

**2026-11-20 — A shared commission is still one commission.** Any member of
the convoy may discharge it, it pays once, to whoever does, and the standing
moves for the captain who took it on — the house dealt with them and does not
know a convoy was involved. Copying it per member, which is the obvious
reading of "share a mission", multiplies the Factor's faucet by the size of
the convoy for the same work; a convoy of six would find that within an
afternoon.

**2026-11-20 — A trade offer is one-sided with a price.** "This cargo and
this draught, for these marks", negative to pay them instead. A swap is two
offers. The two-sided version needs both captains to lock a basket and then
both to confirm it, which is a great deal of screen and a great deal of
"somebody changed their half" for a case the common uses — paying for a hold
of Alloy, handing over a draught, settling a debt — do not need.

**2026-11-20 — A transfer is a third kind of ledger category.** Marks moving
between captains create and destroy nothing. Counting a transfer as a faucet
on one side and a sink on the other leaves invariant 4 true and makes the
admin page's totals meaningless: a convoy passing the same ten thousand marks
back and forth all afternoon would read as a tap running.

**2026-11-20 — A captain's hold capacity comes from the hull they fly.** It
was read straight off the blueprint table, which knows nothing about hulls
built in the Yard: a captain in one they built had the capacity of whatever
they flew last, or none at all. Every reader of a captain's hull now goes
through the same resolver the simulation does.

**2026-11-20 — A hull that cannot run is read as adrift wherever it is
found.** It was set only where the damage landed, so a captain who logged out
with their engines out came back unboardable until somebody shot them again.
A hull also arrives adrift on reconnecting, which is exactly the state
boarding is for.

**2026-11-20 — A built hull's damage lives on the hull's row, not the
captain's.** `switch-ship` clears the captain's damage array on purpose, since
it describes the hull they just left. Nothing read the hull's own row at
spawn, so changing hulls and coming back repaired the first one for nothing.
Spawning now takes a built hull's damage from its row and falls back to the
captain's array only for a catalogue draught, which has no row.

**2026-11-20 — Arrival protection covers boarding as well as gunfire.** The
protection exists so a jump does not drop a captain into somebody's guns;
taking their cargo off them while it holds is the same arrival by another
door, and a hull that arrives adrift would otherwise have no moment at all.

**2026-11-20 — A hit that finds a wrecked module carries through to the
nearest one still standing.** Damage was capped at the struck module's
remaining hit points, so a round landing on a module already at zero did
nothing: a hull could be made immune to everything from one bearing by having
its outermost fitting shot off first, and no amount of fire would then bring
its structure below the threshold that writes it off. Nearest by cell, so
placement still decides what shields what, and ties break by index so both
sides agree. Found by a harness that fired for seventy seconds at a hull
whose structure stopped falling.

**2026-11-20 — Where a captain wakes is a column of its own.**
`landed_port_id` is cleared on launch and a hull is only ever written off in
flight, so it cannot answer "the last berth they landed at". `last_port_id`
is written on every landing and kept.

**2026-11-20 — A free starter draught only where there is nothing else to
fly.** Spec section 8 gives one to a captain who owns nothing else. A captain
with a hull parked at the berth they wake at is put into that instead. A
captain whose hulls are all somewhere else still gets the draught: the
alternative is a captain who cannot leave a berth, which is worse than a
captain given a shuttle.

**2026-11-20 — A loss is settled out of the tick.** The hull coming off the
books, the hold being cleared, the claim and the canisters are a transaction
and a dozen queries. They run on the same deferral a landing uses, against
the wreck that lingers for six seconds afterwards, so nothing in the flight
loop waits for the paperwork.

**2026-11-20 — A limit order is an instruction, not a resting order.** There
is no book on the Bourse: a listing trades against a pool. So a limit means
"walk the curve on each market tick as far as this price allows and no
further", which fills a large order in pieces as the house trader walks the
price back toward fair value. A captain is never filled past the price they
named, and nothing is held back from their purse while an order waits —
whether they can settle it is decided when it fills, and an order they cannot
settle is closed with a reason they can read.

**2026-11-20 — A short is a holding of less than nothing.** One signed
column rather than a second table: a captain is long or short a listing and
never both, and every rule that caps a position should cap it either way
round. The cost basis of a short is what the sale brought in, which is the
figure its gain is measured against the other way up.

**2026-11-20 — Margin is a level of equity, not marks in escrow.** Nothing
is moved into a separate balance, so invariant 4 needs no new category and
no new kind of money: the Bourse simply refuses a short unless marks plus
holdings less what is owed clears a share of the position, and closes one out
when it falls below a lower share. Marks a captain has tied up in cargo are
not on the Bourse's books and do not count — which is the real decision a
short puts in front of them.

**2026-11-20 — A position is measured at what it would cost to close.** Not
at shares times the quote. The quote is the price of the next share; a
position is many, and on a pool of this size one order moves the price by
half. Measuring at the quote let a captain open a short large enough to crush
the price and then be margined against the price they had just crushed — the
bigger the short, the less it appeared to be worth.

**2026-11-20 — A captain is never left owing marks.** A liquidation buys back
what the captain can afford and no more; the rest of the position stands and
is tried again on the next tick. A short that cannot be closed leaves a
captain wiped out, which is the intended consequence, rather than in debt to
a Bourse that could never collect.

**2026-11-20 — Marks are not written by the captain flush.** Every mark goes
through the ledger, which writes the row itself. The flush used to write its
in-memory copy back, so a dividend — or now a fill or a liquidation — settled
for a captain who happened to be online was erased by their next landing. The
ledger keeps the world's copy in step instead, whether or not the caller
holds one.

**2026-11-20 — The range is a room of its own.** Spec M8 wants a draught
flown and fought before it is paid for, and the thing that has to be true of
it is that none of it reaches the captain's books. A mode of a system room
would mean a guard on every path that writes — the ledger, the stockpiles,
the hull row, the position, the Prize Court — and a guard is a thing that can
be missed. The range reads a captain's licence and callsign and writes
nothing at all, so the isolation holds by construction rather than by
vigilance. It is the same simulation underneath: the same flight step, the
same weapons, the same Unlettered brain behind the sparring hulls.

**2026-11-20 — The range checks a design exactly as the Yard would.** A grid
the warrant will not carry never leaves the ground, with the Yard's own
problems listed. A range that flew what the counter would refuse would be
teaching a captain about a hull they cannot have.

**2026-11-20 — A hull under test travels as a share code.** The state's
contract is that `blueprint` names a catalogue draught and anything else
carries its grid in `hull`. The range forgot the second half and sent a
session id as a draught name, which left the client with nothing to draw the
hull from and nothing to predict its flight with.

**2026-11-20 — The admin page tells a stranger and a captain apart by
nothing.** A device that is not on the Register and a captain who is not
named in `ADMIN_CALLSIGNS` get the same status and the same words, because a
page that answered them differently would be a way to find out which
callsigns are operators. It names nobody either: the shape of an economy is
not its people, and a page that showed a purse would be a page worth
stealing a token for.

**2026-11-20 — Tuning is reloaded in memory and never written back.** A live
rebalance is an experiment, and an experiment that silently rewrites the
repository is not one anybody can undo. The new figures are validated before
they are swapped, so a bad one leaves the world running on the last good set,
and a restart goes back to what is committed. What is already built keeps the
numbers it was built with; everything read per call picks them up at once.

**2026-11-20 — A seal is geometry in shared, not a drawing in the client.**
The same mark goes on a document, on port chrome and on a hull, and those
are drawn by different renderers that have to agree to the point. The design
is derived from a seed on the issuer's id and nothing else, so an institution
strikes the same mark in every session: a captain learns a seal the way they
learn a flag.

**2026-11-20 — The stamp sends the intent on the press, not on the strike.**
The sequence is 260ms, and a captain should not wait two hundred of them for
their order to reach the server. What the sequence confirms is that the order
was given, not whether to give it. Under reduced motion the press and the
page's shift are dropped and the impression simply fades — the thud still
plays, because the stamp is the confirmation and a captain who turned motion
down has not asked to stop being told things.

**2026-11-20 — One audio context for the session.** The flight view used to
make its own mix and close it on unmount, which was fine while flying was the
only thing that made a noise. The stamp happens on the port screens, where
that view is gone.

**2026-11-20 — A draught with no tank is refused.** Three shipped designs —
Force Majeure, Short Measure, Close Order — carried no propellant tank. They
flew, fought and traded, and could never take a lane out of the system they
were built in, with nothing on board that could put it right. That is not a
design with a drawback, it is a design that strands whoever buys it, so the
survey now refuses it the way it refuses a hull with no engine, and the three
designs have a tank. Found by `pnpm audio`, which pressed J and was told it
had no fuel.

**2026-11-20 — The client moves itself out of a berth.** Landing set the mode
to port; nothing set it back, because the server has no push for a launch —
it answers the intent and spawns the hull. So `launch()` now moves the mode
on the server's `launched`, and only on it: a refusal leaves the captain
alongside with the reason on the notice line rather than in a sky they are
not in.

**2026-11-20 — Hover and select are delegated at the document.** Two
listeners on `document` match any enabled control, so a screen written next
month already has them. Wired per screen, they would be missing from the next
screen somebody writes, which is the failure mode the spec's "kept quiet and
consistent" is really about. Controls with a voice of their own — the stamp —
opt out by class, and a control that states a consequence asks for the
heavier sound with `data-weight="destructive"` rather than by having its
label read.

**2026-11-20 — Music is generated, not looped.** No openly licensed music
that fits "sparse and patient, ambient electronics with bowed strings and low
piano" is reachable from the build environment, and the spec's fallback is to
make it in code. Four layers scheduled against the audio clock with a second
and a half of lookahead: a drone, bowed strings that do not resolve, a struck
low piano, and a combat layer. One bed per region, so a region is a change of
character rather than a change of track. It never arrives at the same bar
twice, which suits the brief better than a loop would.

**2026-11-20 — The audio audit is also the voyage check.** It is the only
harness that flies a real browser through land, trade, launch, fight, plot
and jump. The verify harnesses fly the bot client, which has no screens, and
the capture harness lands for a photograph and never leaves — which is how a
captain who could not launch again went unnoticed. It carries the screen
assertions as well as the sound log.

**2026-11-20 — Packet loss is modelled as head-of-line blocking.** The spec
budgets no visible rubber-banding at 150 ms and 2% packet loss. The first
attempt had each bot drop that fraction of its input frames, which is wrong
twice over: a WebSocket runs over TCP, so a lost packet is retransmitted and
everything behind it waits rather than vanishing; and a dropped frame leaves
a hole in the sequence the reconciler replays against, which the server never
acknowledges, so the replay buffer fills and the SDK warns about drift. That
is a broken harness reporting on itself. A stalled frame is held and goes out
with the next one — the sequence stays contiguous, the held step carries the
newer command, and the correction that follows is the rubber-banding the
budget is about.

**2026-11-20 — A write-off waits for the captain, not for the clock.** The
server settles a loss on its own schedule: six seconds after the hull comes
apart it takes the wreck off the books and stands the captain on their last
berth. That is right for the world and wrong for the person, who gets about
five seconds with the one screen that says what the loss cost. Nothing is in
doubt by then — settled, paid, persisted — so the client holds only the
*view*: `landed` and `jump-complete` are parked while a loss is unread, and
"Go ashore" releases them. The alternative, lengthening the wreck, would have
changed the world to suit the interface.

**2026-11-20 — A scroller says whether it is overflowing; CSS cannot.**
`overflow-y: auto` looks identical on a panel with forty rows and one with
three, so a fade on the bottom edge either cuts complete lists or never
appears. A hook watches scroll position, the box and the content, and sets
`data-more`; the rule lives in `base.css` and keys off that attribute, so
any scroller in any screen that answers gets the fade. Bottom edge only,
because the tables that use it keep sticky headers that already cover the
top.

**2026-11-20 — Damage lives on the captain's row, so every hull change must
clear it.** The structure a berth quotes comes from `pilot.moduleHp`, not from
the hull. `switchTo` cleared it; `writeOff` did not, and insurance handed back
replacements reading at a third structure. Clearing now happens inside
`writeOff` rather than at its call site: the array is the Yard's to reset
whenever it changes what a captain is flying.

**2026-11-20 — Harness processes are reaped by their parent's signal
handler.** Tools start servers in their own process group, which is what keeps
a `pnpm exec` grandchild from being orphaned — and also what keeps the group
alive when the tool itself is killed. A run stopped with SIGTERM left a server
listening and the next run refused to start. The group registry is swept from
SIGINT/SIGTERM/SIGHUP and from `exit`.

**2026-11-20. A document seal is struck clear of the control it confirms.**
`.stamp--above` overlapped the top 18px of its own button, so at the default
72px the ring and the seal's micro-text printed across the label of a control
that stays live after the mark is struck. It sits wholly on the paper above
now. The phase machine is unchanged: a mark on a line still lifts, a mark on
a document still stays, because the mark is the record that the thing was
signed.

**2026-11-20. A harness withholds a verdict it cannot support.**
`pnpm verify` measures the frame rate it got and the delay the machine added
on top of the link it injected. Where that overhead exceeds the one-way
latency, it reports NOT JUDGED with the figures instead of calling the
netcode diverged. A GitHub runner reads 5.4 fps and 510ms across a 300ms
link where this container reads 17.0 fps and 348ms, so a FAIL there would
name the wrong thing and a PASS would claim an experiment that did not run.
Prediction under latency stays covered in CI without a renderer by
`pnpm sim --fight`.

**2026-11-21. A hull is baked as material and lit as it is drawn.**
The bake (`packages/client/src/flight/hull/bake.ts`) turns a grid into three
maps once per draught: colour and coverage; normal, height and occlusion;
shine, glow and two livery weights. A GLSL shader (`litHull.ts`) lights them
each frame from the star's actual bearing in the hull's own frame, with a
warm and a cool rim and shadows marched over the height. A picture lit once
would carry its highlight round with it as the ship turned. The same maps
dress every owner: livery colours, the seal and gunmetal are uniforms.

**2026-11-21. The skin is a distance field, and the section is hard-surface.**
Cell squares with chamfers, fairings, pods and the shaped sections become
polygons, a mask, an exact Euclidean distance transform (Felzenszwalb and
Huttenlocher) and a smoothed signed field. Height is a chine, a raked side
and a crowned deck by distance from the edge: facets take the light
differently, so which side faces the star shows, which a domed pillow did
not. Panel seams are contour bands near the edge and frames and strakes
square to the hull on the deck, never the cells. The prow's rake skips a
bow that is the broadest part of the hull and never takes more than 45% of a
cell, so no cell a shot can hit is drawn as empty space.

**2026-11-21. Bakes run in workers and are kept for the page.**
A bake is 150–400ms of arithmetic. Two workers bake off the main thread and
the results are kept, keyed by the grid, across scenes; the catalogue's
draughts are baked as a scene opens. Without a worker the bakery warns once
and bakes on the main thread. Wide blurs are three running-sum box passes
(Wells 1986), which took the crown from 270ms to a few.

**2026-11-21. A freighter flies one of its system's charters.**
The server does not attribute freighters to a company, so the client picks
one of the charters holding a berth in the system by the hull's id: mixed
traffic in a contested system, the same colours on the same hull. A system
no charter holds sends out freighters in the registry's plain dress. The
Prize Court's patrols wear registry white with the Court's seal in rule ink.

**2026-11-21. Silhouette sections weigh what they look like.**
`hrc-wedge-1`, `hrc-nose-1`, `hrc-nose-2` and `hrc-fin-1` are hull sections
with a `shape`: whole cells to the simulation, an outline to the eye. A
wedge or nose is light (mass 1 a cell, 45 structure) and a fin lighter
still in structure, so structure per tonne matches plain plating and none
of them is cheap armour. The NPC draughts use them inside their licences:
an Open Ticket carries 16 fittings and a Frigate Warrant 11 cells across, so
Force Majeure gains two fins, Short Measure two wedges and Fair Wear and
Tear one bow section in its empty upper-fore block. Raider top speed falls
4–5% and turn rate 8–9%; no ordering against the starter changes, and the
fight soak, range, boarding and late-game checks pass. A fin beside a pod
does not count as its second neighbour, so a fin swept back to a pod reads
as a wing with a wingtip pod. The Loft draws each shape over its cell and its
mirror turns a shaped section as well as moving it.

**2026-11-21. A captain's colours are theirs, not a hull's.**
Spec section 4 has always said players pick two paint colours, and no
milestone built it: a Yard painted every built hull from a short list by the
hull's id. A captain now picks one colour for the bands and one for the
stripe in the Yard's Livery panel, from twelve paints in tuning data kept
clear of the three charters' liveries, and sees them on the draught on the
board through the flight view's own bake and shader. The choice is stored on
the captain (`pilots.paint`, migration 14), so every hull they fly wears it,
and rides on the hull's state so every client paints them the same. It is
free and needs a berth with a Yard. A captain who has not chosen flies
whatever the yard painted, as before.

### The deep pass, 2026-11-28

A pass over the finished game for interface, graphics and mechanics. The
mechanics half came from a read-only audit that measured the game's own code
in a headless arena and against a scratch server; every finding below was
checked against the source before it was acted on.

**2026-11-28. Worlds, rocks and sky are shaders, run once.**
A berth's world is described by data (`world: { kind, lights, ring }` on each
port) and a seed on its id, drawn by one fragment shader over 3D noise and
baked into a texture when a system opens; rocks and the two nebula layers the
same. The expensive shader never runs per frame. The port vista is the same
world through a narrower window, so the world alongside is the one flown past.

**2026-11-28. Effects are textured particles from one atlas.**
Spec section 4 asked for them and the effects were Graphics primitives. One
512x384 canvas atlas, a pool of 3,000 in two ParticleContainers (additive
and normal). Fire cools to an ember orange, not palette danger red, which
means a hostile. A shield is drawn only where and when it is struck.

**2026-11-28. A jump and a landing have pictures, and three rules moved to make them.**
The feedback table described a stretch, a wipe and an iris that no client
drew. Now drawn. To make them cohere:
- The lane holds a hull for at least 700 ms (`LANE_MS`, client). The hull is
  in neither room while it is held, so nothing can happen to it.
- A hull arrives on the heading it jumped on. The lane's view shows the hull
  holding that heading.
- `LANDING_RANGE` is 110 from a world's surface (was 420) and the spawn and
  launch standoffs came in to match, so the world is on the glass when a hull
  is taken alongside or comes up off it.
- A hull being taken alongside is *drawn* going down to the world, and one
  first seen beside a berth coming up off it. The simulation's hull does not
  move. This is the one place the picture and the position part company, for
  about two seconds, on purpose.

**2026-11-28. Lane arrival is 4,500 units short of the principal berth. This departs from the spec's wording.**
Spec section 6 says "arrival is at the edge of the destination system". It
was 0.82 of the system's radius from the star, 16,500 to 21,500 units from
the nearest berth: 84 to 109 seconds alongside in a starter with the heading
chosen well and 111 to 162 without, which was about three quarters of a
one-jump trade leg and 1.7 to 2 times an in-system hop. It is now
`tuning.world.arrivalStandoff` (4,500) short of `ports[0]` on the heading
jumped on, about 22 seconds, and outside the ring the Unlettered hold
(`raiderStandoff + raiderScatter`, held by a test). The two seconds of
protection are unchanged. To go back toward the spec's letter, raise
`arrivalStandoff`; the owner should say if they want the long approach.

**2026-11-28. L is a helm, not only a request.**
With the roads at 110 units a heavy hull is hard to park by hand: a hauler
takes 924 units to stop. `arriveAt` (shared) steers by velocity and allows
for the time a hull takes to come about; every catalogue hull arrives in the
roads from 900, 4,500 and 12,000 units without overshooting (tested). The
client flies it when L is pressed outside the roads or too fast, lands when
it is there, cycles to the next berth on a second press, and gives the helm
back at any touch of the controls. It presses the captain's own keys: the
server sees ordinary inputs.

**2026-11-28. The economy carries fractions between ticks.**
The world ticks every ten seconds and stock is a whole number. Drift rounded
each tick's fraction away (the largest rate in the data makes 0.13 of a unit
a tick), freight discarded any pass that could not move a whole unit, and
rock regrowth rounded the same way: at the world's real pace nothing ever
moved. Every check of the economy ran an accelerated clock. `driftWhole`
carries the remainder; freight saves its hours until they pay for
`tuning.freight.minLoad` units (small, so freight's earnings do not arrive
as an hourly spike on the Bourse); rocks keep their fraction. Tests step all
three at short ticks.

**2026-11-28. A company has a going concern, and earns its margin on a sale.**
With freight running at real pace and nobody playing, every listing still
fell 60 to 75 per cent in its first hour, because opening earnings assumed a
busy world. `tuning.exchange.goingConcern` (0.9) folds that share of opening
earnings into the smoothed figure every tick and is never set aside for a
dividend. Measured the same way, listings now sit between a tenth under and
a third over their opening price. Separately, a captain's purchase credited
the producer its whole price as earnings, so a hold of Machinery quadrupled
its maker's shares in four minutes with the cargo still theirs to sell;
`salesShare` (0.15) credits the margin.

**2026-11-28. A delivery is carriage: the consignment is put aboard, against a bond.**
The Factor's briefs said the house owned the goods; `take` loaded nothing and
settlement paid only a captain who had bought the goods themselves, for less
than they cost (97 per cent of deliveries lost money). The goods are now
loaded at `take` against `tuning.commissions.bondRate` (1.2) times their
base value, returned with the fee. The bond is what stops a consignment being
sold next door. Goods are conjured at `take` and removed at delivery, as
settlement always removed them; drawing them from the berth's stock is in
`IDEAS.md`. Passengers, bounties and escorts carry no commodity. Templates
have `maxJumps`, a bounty is posted only where raiders are, and the next
raider to spawn in the system a bounty names takes its name.

**2026-11-28. Berth services read the hull actually flown; a refit mends only what it replaces.**
Repairs and Propellant read the last catalogue draught, so a built hull paid
for repairs it did not get and was refused fuel it had room for. A refit
that changed nothing cost nothing and reset every module to sound.

**2026-11-28. The law: a stray round is not an attack, a letter is a licence, and a composition can be paid on the way in.**
Fire on one lawful hull is added up over `strayWindowSeconds` (10) and
nothing is entered under `strayDamage` (60); boarding is never an accident.
`raidIsLawful` existed and was never called; it is now asked. Two captains
of one convoy do not post each other. A posted captain asking to land where
berths refuse them pays the composition as part of the request (`settle` on
the land intent; the HUD states the sum before the key is pressed). A
patrol's seizure goes through `addComposition` and its words are shown: they
had been sent and never displayed. The Court pays `headMoney` (400) on any
of the Unlettered written off.

**2026-11-28. NPC pilots fight on the glass.**
`ENGAGE_RANGE` was 1,100 units against a view 640 wide: the first round a
captain took came from 430 to 890 units off. They aimed at the bare bearing
(3 to 17 per cent of rounds on a crossing hull) and braked inside 260 units,
which discards the turn, so a raider that reached its mark stopped dead
beside it. `tuning.npc`: engage 420, break off 160, half the lead, 0.06 rad
of wander, and a leash of 3,000 units from the hunter's own station. Full
lead with a steady hand was measured first and kills a starter whatever it
does. Measured as shipped by `pnpm arena`, 24 runs a line: a starter beats a
force-majeure 24 of 24 in about 28 seconds; beats a short-measure 11 of 24;
runs from a short-measure untouched; flies in from a lane to a lawless berth
alongside 24 of 24, untouched in 7. The arena is the game's own step run
headless (`tools/arena`), and is what to run after changing any of this.

**2026-11-28. Bridges are stronger.**
A hull is written off when its bridge goes, and the starter's 140-point
bridge sits behind its gun: it died at two thirds of its paper strength,
6 to 12 seconds after a short-measure's first hit. 140/320/190 become
320/520/360.

**2026-11-28. Cargo and fuel are mass, as spec section 7 says.**
The stat derivation always took a loadout and every hull was always given an
empty one. `laden` and `fuel` are on the ship's state; the server weighs a
captain's hull whenever its purse goes out; `profileTracker` (shared) is what
the server, the client, the bots and the harnesses all predict with. The
unit masses were 1.0 and 0.8 tonnes and had never been felt: at those a
starter with full tanks and nothing else lost a quarter of its speed. They
are 0.4 and 0.08: a full starter loses 12 per cent of its speed, a full
hauler 19 per cent and a third of its acceleration. A jump is costed on the
laden mass.

**2026-11-28. Each mount of the game makes its own client.**
In development React mounts twice; the client was made outside the effect
that disposed it, so the second mount held a disposed client that would
never join a room. `pnpm dev` could not get a new captain past the Register.

**2026-11-29. A seizure is a fine before it is a warrant.**
Spec section 19 gives a captain caught with a monopoly good "confiscation and
a composition" and keeps "patrols engage" for one who fires on lawful
traffic. The game has one figure for both and reads any debt as posted, and
earlier in this pass a seizure was put through the same door as every other
composition so the captain would be told; that also made the patrol which had
just taken the goods open fire on the hull at hailing distance. So a
composition entered for a seizure is allowed `law.seizureGraceSeconds` (120)
before the Court posts for it: patrols hold fire, the hull reads lawful to
everybody, and a Home Roads berth still wants the money before it takes her
alongside. `Court` keeps the allowance by account on the flight clock, not by
room, so it follows a captain down a lane; it is not persisted, and a restart
ends it in the Court's favour. Fire on somebody inside it and the whole sum
is posted at once. The purse carries what is left as a length and the HUD
counts it down in amber where the posted chip stands. `pnpm verify:seizure`
runs it end to end; nothing had ever run the scan before.

**2026-11-29. A berth says it is barred before it takes the Court's money.**
`land` settled a composition and then checked whether the company had barred
the captain, so one who was both paid to be refused. The order is swapped: a
refusal moves no marks.

**2026-11-29. The harness seeds a captain where the game would put one.**
`tools/harness` stood seeded captains on a spiral from a point ninety across
and sixty down from a berth's centre: the first inside the disc of any world
over 108 units across, the fifth 151 off the Countinghouse's surface. In
reach at 420, out of it at 110, and found by the one capture that drew the
fifth. They stand on the game's own circle now (`radius + spawnStandoff`),
spaced by a fraction of `BOARDING_RANGE`, and the seed refuses to run if that
circle is ever outside `LANDING_RANGE` or too full. `ECONOMY_INTERVAL_MS`
moved to `packages/shared` so a tool that waits on a turn of the world reads
its length from the game.

**2026-11-29. The client knows which system it is in.**
`GameClient` read `room.state.systemId` when it took a room up. A join
resolves on the server's handshake, before the first state is sent, so that
was the schema's default: an empty string, for the whole of every session.
Nothing failed loudly. A course was never cleared on arriving at it, so the
glass offered "J to spool" for the system the hull was in. Coming back off
the range asked to join the system with no name, which the server matches to
a room of its own: measured through the real client, a captain at Quorum got
the "no link" screen, and one at the Bourse would have been alone in a second
copy of Parity. The client now records the system each room was joined for
and checks it against the first state; the late session takes a draught out
and comes back, from a berth outside the first system.

**2026-11-29. On the range, a loss is said in the range's own line.**
A draught taken apart out there raised the Hall's panel as a real loss does.
Nobody had seen it because nothing put up against a draught could hit one
until this pass. The room now sends the line ("... took her apart. Nothing
out here is real: she is handed back sound"), the flight view raises no
panel and holds no shore, and handing her back starts the bout again: she
was put back at the centre with the hulls that had killed her still on top
of it, and lasted seconds. No bearings to berths and no helm for one out
there either.

**2026-11-29. A view opens when its sky has been drawn.**
The cover a flight view opens from (white out of a lane, an iris off a berth,
the dark onto the link) ran from the mount, and the worlds and backdrop are
baked after it; on a slow machine it lifted onto nothing. It is held until
the scene has drawn a frame with the hull in it, for at most six seconds.
The white is a layer of its own, by opacity, that goes after 350ms whatever
the cover is doing: opacity because it is what every browser keeps moving
while the main thread is busy, and a layer because the cover's own colour
could not be read back reliably at the moment of opening.

**2026-11-29. Short motion is recorded, not photographed.**
A screenshot here takes about as long as the 2.2-second approach to a berth,
so the landing's eight frames were eight photographs of the berth. `pnpm
shots` has a `cast` mode for a screen: the browser's own screencast through
the motion, with `count` frames kept from the moment it began, and a failure
if there are fewer than two. Every still waits for the flight view to have
finished opening (`skyIsUp`) instead of for `.hud`. The seed gives a captain
written into a hull the least warrant the game's survey passes it under.

**2026-11-29. `CLAUDE.md` rewritten against Anthropic's Fable 5.2 prompting guide.**
The owner handed the codebase over and asked for the project rules to be
checked against the published guide ("Prompting Claude Fable 5.2" on
platform.claude.com). What changed, and why:

- The file now says who owns the code. The guide reports that the model adds
  to existing structure and repeats code when ownership is unstated, and
  restructures when the code is its own. Because that also makes unrequested
  changes more likely, the file requires every behaviour change to be named
  in the commit message and the closing report.
- Approval rules name exact actions. The guide reports that rules are applied
  as written and that vague ones make the model hold back routine work. The
  file lists what needs no approval and what does.
- Seven rules about tools were stories of past incidents. They are now five
  rules with their reasons; the incidents stay in this log and in
  `docs/PROGRESS.md`. The guide says absolute rules should carry their scope
  and reason, and that built-up cautions should be pruned.
- Facts that had gone stale are corrected: the file described an unattended
  build "in milestone order" with open items, and every milestone is done.
- A Writing section asks for plain language in reports, docs, commit messages
  and comments. The file already said docs use plain terms, but the docs and
  comments had drifted into the game's own voice. Existing text is not
  rewritten; the rule applies from here on.
- The subagent rule now leads with cost and allows an independent read of
  finished work, which is what found the deep pass's fourteen findings.

### The single-player build, 2026-11-29

The owner asked for a single-player version for testing that could be put on
GitHub Pages. Spec section 16 lists the non-goals and a build without a server
is not among them; the game's design is unchanged.

**2026-11-29. Single-player is the real server in a Web Worker, not a second implementation.**
The alternatives were a mock server in the client, or a second, simpler
simulation. Either would test something other than the game. Running the
server's own rooms means a tester sees the same validation, the same economy
and the same NPCs, and a bug found there is a bug in the game. A worker and
not the page's own thread, because the server steps on a timer and the client
draws on the same clock: in one thread each would hold the other up. Measured
on this machine in headless Chromium: the server holds 30 steps a second
against 30 asked, at 0.12 ms a step on average.

**2026-11-29. The link replaces `fetch` and `WebSocket` for one host, and the client is not told.**
The alternative was to give the client a second kind of connection. Then the
single-player build would exercise a code path the real game does not use.
The host is `solo.invalid`: the `.invalid` top-level domain is reserved and
can never resolve, so if the replacement were ever missing the client would
fail to connect and say so, instead of reaching some real machine.

**2026-11-29. The rooms are joined without the library's `Server` class.**
`Server` binds a port and loads a network transport. The pieces under it are
public and are used directly: the matchmaker, the room definitions, the HTTP
router's `handler(Request)`, and `connectClientToRoom`. Two deep imports from
`@colyseus/core` are needed (`Transport`, `router/default_routes`); both are
covered by the package's `./*` export.

**2026-11-29. The database is sql.js, saved whole to IndexedDB.**
The alternative was SQLite's official WebAssembly build on the browser's
private file system, which writes pages in place instead of the whole file.
It has no Drizzle driver with the synchronous API the server is written
against, so it would have meant writing one. sql.js has that driver. A new
world is 208 kB and copying it out takes 0.3 ms, so writing the whole thing
on each save is affordable at this size. If a long-played world grows to many
megabytes this is the decision to revisit.

**2026-11-29. The server's tests run twice, the second time on the WebAssembly store.**
A second vitest project aliases the server's `db/index.ts` to the sql.js
store and runs the server's 203 tests again. The two drivers are then kept
alike by the tests that already describe what the server does with its
database, and not by a separate list of cases that could fall behind. The
native driver is aliased to a module that throws in that run, so no test can
pass there on the wrong driver. `pnpm test` takes about 31 s, up from 16 s.

**2026-11-29. Node modules the server needs are replaced one by one, and anything else fails the build.**
The server and the Colyseus core import `crypto`, `fs`, `path`, `os`, `url`,
`http`, `events` and `buffer`. Each has a named stand-in
(`packages/solo/src/node/`, or the `events` and `buffer` packages). A bundler's
usual answer is to swap every Node module for an empty object, which builds
and then fails in play. The single-player build's config refuses any Node-only
import that is not on its list. The crypto stand-in is tested against Node's
own, including scrypt at the server's work factor, so a recovery phrase hashes
the same either way.

**2026-11-29. The server reads its settings from `globalThis.MARQUE_SETTINGS` when that exists.**
A browser has no process environment, and Vite replaces `process.env` with an
empty object in everything it bundles. Overriding that replacement would also
change it for the client's dependencies on the page. A named global, set by
the worker before the server's modules load, changes nothing for anything
else. On a machine the global is absent and the environment is read as before.

**2026-11-29. In the worker, a timer handle has `unref`.**
The Colyseus matchmaker calls `unref()` on an interval, which in Node is an
object and in a browser is a number. `Number.prototype` gains `unref`, `ref`
and `hasRef` in the worker only, doing nothing. The alternative was to wrap
every timer the worker makes in an object for the sake of one call.

**2026-11-29. A captain is kept under different storage names in each kind of world.**
The single-player build is published in a folder beside the client for the
real game, and a browser's storage belongs to the address, not the folder.
Under shared names, the single-player build forgetting its captain would
erase the device token a player holds on the real server. There are three
sets of names (`packages/client/src/storage.ts`): a server's captain, the
kept single-player world's, and one for a world that is not being kept.
Settings are shared, because they are about the device.

**2026-11-29. The single-player Register does not ask for an invite code.**
Its world has none and nobody runs it to hand one out. The field is left out
when the client knows its world is the one in the browser. Against a server
the Register is as it was.

**2026-11-29. A world that is new has no captain on the device.**
When the single-player world comes up new (first visit, started over, or
cleared by the browser), the client forgets the captain, ticket and notes it
holds for that world before the title offers to take them back. One rule, in
the shell, instead of each path that makes a new world remembering to do it.

**2026-11-29. A device the server does not recognise is sent to the Register.**
This changes the game played against a server too. A join refused as
`bad-token` used to end on the "Refused" screen, which has no button, and a
reload led back to it. A captain whose account had been moved to another
device, or whose server had been reset, could not get in without clearing the
browser's storage by hand. They are now shown the Register with a line saying
why. The stored account is left until a new one replaces it.

**2026-11-29. Two tabs do not share a world, and a world can be run unkept.**
Two tabs would be two servers loading one saved world and writing over each
other. The worker takes a Web Lock, and a second tab is told the world is
open elsewhere. `?keep=off` in the address makes a throwaway world that reads
and writes nothing, needs no lock, and leaves the kept world as it was. A
browser that gives the page no storage gets the same unkept world and is told
so, instead of being refused.

**2026-11-29. A world that cannot start says which of three things is wrong.**
`open-elsewhere`: another tab has it, and the screen offers a reload.
`unsupported`: the browser or the frame the page is in will not start the
worker or will not run WebAssembly, and the screen offers nothing, because no
control on the page can change that. `broken`: anything else, usually a kept
world this build cannot read, and the screen offers to start a new one. They
are separate because the remedies are, and offering to throw a world away
when the browser is the problem would cost a tester their world for nothing.
Measured by serving the build under a content security policy with no
`unsafe-eval`: the world reports `unsupported`. The flight view also needs
`unsafe-eval` under such a policy, because PixiJS generates code at run time;
that is true of the client in every build and is not changed here.

**2026-11-29. The world is saved shortly after every committed transaction.**
The store calls back when an outermost transaction commits, and the worker
writes the database 150 ms later, once for any burst. Every economic action
is one transaction, so what a tester just did survives an immediate reload.
A check every two seconds stays, for writes made outside a transaction. The
first version had only that check, which left up to two seconds in which a
purchase could be lost to a reload.

**2026-11-29. Pages publishes the single-player build at `solo/`, always, and the full client at the root only when it has a server.**
The deploy workflow used to fail when `MARQUE_SERVER_URL` was unset. It now
publishes the single-player build regardless, with the root sending visitors
to it until the variable is set. `solo/` keeps the same address before and
after the real server exists.

**2026-11-29. New dependencies, all in `packages/solo`.**
`sql.js` (MIT): SQLite as WebAssembly. `@noble/hashes` (MIT): SHA-256 and
scrypt that are synchronous, which the browser's own are not and the server's
transactions need. `buffer` and `events` (MIT): the browser versions of the
two Node modules the Colyseus core uses throughout. None is in the server or
in the client built for a real server.

**2026-11-29. The scripted first voyage lands by the game's own helm.**
The voyage that `pnpm play:new` and `pnpm play:solo` share used to come
alongside by hand: burn, read the instruments, brake, look for the landing
prompt, press L. How far the hull coasted depended on how fast the script
could read the screen, and on GitHub's runner it left the berth's reach: the
new single-player job passed on its first run there and failed on the next
two, at this step. The game has had a helm on L since the deep pass, which
flies to the nearest berth from anywhere and asks to be taken alongside. The
voyage now presses L, watches the travel panel, and presses again only when
the panel shows the helm has let go, which is what a captain would do. It
reports how many presses it took and what the glass read before each.

**2026-11-29. A session can be rehearsed on a slow machine: `--slow N`.**
Both sessions take `-- --slow N`, which runs every page N times slower with
the browser's own CPU throttle. At six times slower both pass, and the
single-player session needed two presses of L where it needs one at full
speed, which is the failure the runner showed. A worker is not slowed by the
throttle, so the server in the single-player build keeps its rate (29.8 steps
a second in that run): the rehearsal is of a slow page, not a slow machine in
every respect.

**2026-11-29. Publishing to Pages is started by hand.**
The repository has one branch, which is its default branch and the one work
is pushed to; there is no `main`. The deploy workflow's push trigger names
`main` and is left that way, so a push publishes nothing and the site changes
only when the owner, or someone the owner has told to, runs the workflow. The
alternative was to trigger on the working branch, which would have put every
pushed increment on a public page. If a `main` is created, pushes to it
publish on their own with no change here. The docs for the single-player
build first said the work had to be merged to `main` to be published. That
was assumed from the workflow's trigger and never checked against the
repository, and it was wrong.

