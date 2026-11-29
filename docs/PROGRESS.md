# Progress

Milestone checklist and current state. Scope lives in `docs/SPEC.md`; this file
tracks what is done. Update it in the same commit that completes an item.

**Current state: M0–M10 complete, then a ship rendering pass (2026-11-21),
a deep pass over interface, graphics and mechanics (2026-11-28, closed
2026-11-29 with everything run on it), a single-player build that runs
the whole game in one browser tab (2026-11-29), and a helm drawn on the
screen with a phone's layout, so the game can be flown on a phone held
sideways (2026-11-29; checked on a browser behaving as a phone, never on
one). What is still open is listed under the known issues of the last three
reports, at the end.**

Legend: `[ ]` open · `[x]` done · `[~]` in progress

---

## M0. Foundations — complete

- [x] Monorepo, commands, and CI that runs check and build on every push — the
  workflow was written in M0 and ran on every push, but `pnpm install` failed
  on a git dependency pinned to SSH, so no job reached a test until cycle 3
  found it, thirty-eight red runs later. Green from run 39. See
  `docs/polish/cycle-3.md`, B1.
- [x] `docs/DESIGN.md` with architecture, data model, message protocol and a risk list
- [x] `docs/ART_DIRECTION.md`
- [x] `docs/LORE.md`
- [x] A networking spike, after reading the Colyseus docs: two bot clients moving a predicted entity in one room
- [x] Skeletons of the bot client and the screenshot harness

Done when:
- [x] A clean clone runs every command green
- [x] The spike stays smooth under 150 ms of simulated latency

## M1. Flight — complete, with one item unverifiable here

- [x] Blueprint format, stat derivation and procedural ship rendering, with the starter ship and two contrasting designs
- [x] One system with a star, two ports, the full space backdrop and the camera
- [x] Predicted local flight and interpolated remote ships
- [x] Engine effects and audio
- [x] A first HUD with speed, heading and radar

Done when:
- [x] Two browser clients fly together within the network-feel targets
- [x] The two contrasting designs handle noticeably differently
- [x] The flight view matches the art direction in captures
- [~] The performance scene holds 60 fps with bot ships — **cannot be measured
  on this machine, which has no GPU.** See the M1 report and
  `docs/HUMAN_TODO.md`.

## M2. Combat — complete

- [x] Guns, turrets and missiles
- [x] Shields, module damage, brownout, destruction, debris and canisters
- [x] Targeting interface
- [x] Unlettered AI
- [x] Death, insurance and respawn
- [x] All combat effects and audio from the feedback table

Done when:
- [x] A client sending forged positions, hits or stats has no effect on outcomes
- [x] A six-ship fight holds the tick budget (client frame rate still needs a GPU)
- [x] Where armour, reactors and engines are placed measurably changes fight outcomes between otherwise equal designs

## M3. World

- [x] Galaxy data and map
- [x] Hyperjump
- [x] Landing and launch, the port hub
- [x] Accounts, invite code, recovery
- [x] Persistence, reconnect, disconnect rules
- [x] Chat
- [x] Security levels, patrols and posted status
- [x] Deployment: the Pages workflow, Dockerfile and host config, with owner steps in `docs/HUMAN_TODO.md`

Done when:
- [x] Killing the server process mid-session and restarting it loses at most a few seconds of position and no marks or cargo
- [x] A jump between rooms shows no state pop
- [x] A new account goes from the title screen to flying in under a minute

## M4. Economy

- [x] Stockpiles, pricing, the Staple screen
- [x] Propellant, landing fees
- [x] NPC freight
- [x] The ledger
- [x] Invariants 1, 2, 4 and 5 with tests
- [x] A first soak run with trading bots

Done when:
- [x] The soak report shows stable prices and bounded credit growth with trading bots
- [x] A bot that hammers one route sees its margin decay, and a rested route recovers

## M5. Shipyard — complete

- [x] The Loft: editor, drag, rotate, mirror, undo, copy and paste
- [x] Validation shown on the grid where problems occur
- [x] Bills of materials, building and refitting
- [x] Hull licences and tech tiers
- [x] Draught sharing as a share code
- [x] The Moorings

Done when:
- [x] A scripted new-player session designs, affords and builds a valid ship using only what the interface shows
- [x] A draught exported by one account builds identically on another
- [x] Invalid or unaffordable builds sent straight to the server are rejected

### Report

**What is now playable.** A captain can walk into a Yard, lay out a hull on
the grid from the fittings that berth actually stocks, watch the handling and
the bill change as they place them, and build it — paying in marks and in
commodities taken from the hold or bought on the spot. The hull they build is
the hull they then fly: it launches, it is drawn on every other captain's
screen, it keeps its own damage, and it lies where they left it. They can own
up to twelve, walk the Moorings to see where each one is, and take out any
that is tied up at the berth they are standing on. They can buy their way up
the warrant ladder as they can afford it, write a draught out as a code to
paste to somebody, read one in, or hand one straight to another captain by
callsign.

The catalogue is forty-four fittings across three tiers, and where you build
now matters: a company's own yard carries its own maker's best work and a
rival's only second-hand, so a tier-3 engine exists at Careenage and Cabotage
and nowhere else. The editor shows the whole Register behind an "Everywhere"
toggle with the unstocked parts greyed, so a captain can see what to go and
find rather than wondering why the list is short.

**How to run it.**

```bash
pnpm dev
```

Land at the Bourse at Parity — it keeps a Yard, a Staple and the Moorings.

```bash
pnpm verify:yard
```

Twenty-one checks over the real protocol: the three done-when clauses, the
Moorings, the warrant ladder, and every typed refusal.

**Known issues.**

- `weapon.tracking` was dead data until this milestone and is now read, which
  makes turrets genuinely slower to bring round. The NPC brains were tuned
  against instant turrets and have not been re-tuned; the next soak run is the
  place to find out whether patrols still land hits.
- A built hull's grid crosses the wire as a share code on its state. That is
  one string per distinct hull rather than per hull per patch, but a system
  holding twenty large custom hulls has not been measured against the
  bandwidth budget in spec section 3.
- The Moorings cap at twelve hulls and the books at forty draughts. Both are
  constants in `Yard.ts` rather than tuning data, because neither is a
  gameplay number a designer would reach for.

## M6. Exchange — complete

- [x] The ten listed companies, earnings, fair value
- [x] Constant-product pools, the house trader, dividends, holding caps
- [x] Exchange screens, the news feed, the leaderboard
- [x] Invariants 3 and 6 with tests
- [x] A soak run with investor and exploit bots

Done when:
- [x] Destroying freighters in a producer's system lowers that producer's price within a few market ticks and a headline explains it
- [x] A large module purchase lifts its manufacturer
- [x] No exploit bot ends the soak ahead of the honest trading bots

### Report

**What is now playable.** A captain alongside the Bourse at Parity can read
ten listings, each at its own quote with the move since the last market tick,
pick one and see its chart against fair value, place an order that shows what
the parcel costs and where the quote ends up *before* confirming, and watch
their book fill with cost basis, unrealised gain and dividends drawn. The
Gazette explains every move — a run on a good, a yard's order book filling,
freight lost in transit — and the Register ranks every captain by net worth
in marks, shares and hulls.

Underneath, a company earns only from things that are costly to fake: goods
actually leaving its berths, marks actually spent on its fittings, freight
actually delivered, premiums less claims. The house trader walks each quote
toward fair value every tick, so prices answer the world with nobody trading.
Company freighters now fly the lanes, carry consignments drawn from what
their system produces, and cost two companies when they are destroyed — which
is what makes blockading a mining system show up on the miner's price.

**How to run it.**

```bash
pnpm dev
```

Land at the Bourse at Parity; it keeps the floor, a Yard and the Moorings.

```bash
pnpm verify:bourse
```

Seventeen checks over the real protocol, including a captain who builds a
gunship, jumps three lanes to a contested mining system and interdicts its
traffic.

```bash
pnpm sim -- --bots 9 --minutes 5 --invest
```

Honest traders, honest investors and exploiters in one run. The exploiters
end it several hundred thousand marks down.

**Known issues.**

- In an accelerated soak the listings drift toward their going-concern floor:
  a market tick is twenty world-seconds while earnings are credited every ten
  real seconds, so the two cadences do not interleave the way they do at real
  speed. Earnings are now spread across the ticks of a catch-up, which helps,
  but a long accelerated run is still pessimistic about prices.
- Slipway earns only when a captain builds. In a small group that is bursty by
  design, but it means SLP spends most of its time near its floor and jumps on
  each hull. Worth watching once people are actually playing.
- The Gazette's column is tall at 1920x1080 and has only been seen with a
  handful of headlines in it.


## M7. Living world — complete

- [x] Company standing
- [x] Letters of marque and monopoly goods
- [x] Freighters with real cargo
- [x] Patrol and Unlettered behaviour by security level
- [x] Commission templates and the three chains
- [x] Fleets and shared commissions
- [x] Player-to-player trade

Done when:
- [x] A solo player has something worth doing in every system
- [x] Every commission template completes end to end under bots
- [x] Standing changes produce visible consequences at ports

## M8. Depth

- [x] Production chains: refined and manufactured output scales with input stock
- [x] Asteroid mining with a mining module
- [x] Beam weapons and point defense
- [x] Boarding disabled ships for cargo
- [x] Limit orders, and short selling with margin and liquidation, without breaking any invariant
- [x] A test range where a draught can be flown and fought before buying it
- [x] The admin page

Done when:
- [x] Each addition meets the quality bar — six polish cycles, every screen
  captured and looked at against `docs/ART_DIRECTION.md`, and a verifier of
  its own for mining, boarding, orders, the range and the admin page.
- [x] The soak run stays within its bands with all of them enabled — cycle
  6: worst p99 server tick 0.60 ms of a 4 ms budget, no tick over 33 ms,
  every client matched or within jitter.

## M9. Shell and onboarding

- [x] Title, menus, settings, credits
- [x] Onboarding, contextual hints
- [x] Gamepad, accessibility options
- [x] The final audio mix and music
- [x] A performance pass against every budget in section 3

Done when:
- [x] A scripted new-player session completes onboarding without getting stuck
- [x] Every settings option demonstrably works
- [~] All budgets pass — every one that can be measured without a GPU does;
  the 60 fps scene needs a machine with one. See the M9 report.

## M10. Polish cycles

- [x] Cycle 1: `docs/polish/cycle-1.md`, every blocker and major fixed — 1 blocker, 5 majors
- [x] Cycle 2: `docs/polish/cycle-2.md`, every blocker and major fixed — 0 blockers, 5 majors
- [x] Cycle 3: `docs/polish/cycle-3.md`, every blocker and minor fixed — 1
  blocker, 0 majors, 10 minors. The blocker was CI, red on every one of 38
  runs since M0; run 39 is green on all four jobs.
- [x] Cycle 4: `docs/polish/cycle-4.md`, every blocker, major and minor
  fixed — 2 blockers, 3 majors, 4 minors. Both blockers were on the deploy
  path, which nothing had ever exercised; the majors were things a passing
  test, a plausible environment and a well-reasoned fix all said were fine.
- [x] Cycle 5: `docs/polish/cycle-5.md` — 0 blockers, 0 majors, 2 minors.
  The first clean cycle. Both minors were harnesses misreporting their own
  failures; one of the two is fixed and one is characterised and open.
- [x] Cycle 6: `docs/polish/cycle-6.md` — 0 blockers, 0 majors, 3 minors,
  all three harnesses and all three fixed.
- [x] Two cycles in a row find no blockers or majors — cycles 5 and 6.
- [x] Final report — `docs/FINAL_REPORT.md`.

Spec section 18 completes the project on three cycles *and* two consecutive
cycles with no blockers or majors. Six cycles ran. Cycles 5 and 6 each found
no blockers and no majors, and every command is green, so the condition is
met. `docs/FINAL_REPORT.md` is the close.

Cycle 4 is why that bar is set where it is. It ran the full sweep and every
command for the fourth time and still found that `fly deploy` could not have
built the image, that every seal in the game was a ship's wheel, and that a
look fixed in cycle 3 was back on the screen it was named after. None of
those were new breakage. They were all there the whole time, behind tests
that passed and a deploy path nothing ran.

## Ship rendering pass — done 2026-11-21

Owner's instruction, 2026-11-21: ships read as floor plans. The grid is the
ship's mechanics, not its look; the blueprint format, stat derivation, hitbox
and module damage stay exactly as they are, and only how a blueprint becomes
a texture changes. Spec section 4 now carries the rule.

- [x] Spec section 4, the art direction and the avoid list carry the new rule
- [x] Before sheets of every blueprint at 1x and 3x, kept where a sweep cannot delete them
- [x] New renderer behind a flag: skin from a smoothed distance field, shape by role, star light with rim and shadow, metal with livery at about a fifth
- [x] Wedge, nose and fin modules; NPC blueprints reworked to use them; combat checks and soak re-run
- [x] The grid shows only in the Loft and as a faint overlay on targeted or damaged hulls
- [x] No ship reads as a grid at 1x or 3x; after sheets captured
- [x] The tile renderer removed
- [x] Captains pick two paint colours at a Yard (spec section 4 asked for it since M5; nothing had built it)

---

# Reports

## M0. Foundations — 2026-11-19

### What is now playable

Nothing yet: M0 is the foundation, and the first thing you can fly is M1. What
exists is the machinery everything else is built on, and it is all verifiable
from the command line.

A ship already flies correctly — it just has no renderer. `stepFlight` is the
one physics step both the server's fixed loop and the client's reconciler call.
Flight is inertial with no drag; thrust tapers on the velocity component along
the ship's facing, so there is no hard speed clamp and a retrograde burn keeps
full authority; the brake turns the ship retrograde and burns to a stop.

### How to run it

```bash
pnpm install
pnpm check
```

To see two clients fly against a live server under the latency the spec
targets, in two terminals:

```bash
COLYSEUS_LATENCY=150 pnpm --filter @marque/server dev
```

```bash
pnpm bot --bots 4 --seconds 25 --brain wander
```

Other commands, all green from a clean clone:

| Command | What it does |
|---|---|
| `pnpm dev` | Server and client with hot reload |
| `pnpm check` | Typecheck, lint, unit tests |
| `pnpm test` | 22 unit and invariant tests |
| `pnpm sim` | Soak run against a live server, report to `artifacts/soak/` |
| `pnpm shots` | Builds, serves, captures every screen to `artifacts/shots/` |
| `pnpm perf` | Simulation step percentiles, report to `artifacts/perf/` |
| `pnpm build` | Static client and a standalone server bundle |

### Measurements

The spike's done-when criterion is "smooth under 150 ms of simulated latency".
Measured with four clients against a server started with
`COLYSEUS_LATENCY=150`, using the SDK's own reconcile-drift telemetry and its
own `classifyDrift`, so the verdict cannot disagree with the dev panel:

| Measure | Result |
|---|---|
| Prediction status, every client | `matched` |
| Drift EMA / peak | `0.0000` / `0.0000` |
| Measured round trip | 188–210 ms |
| Inputs in flight | 6 — exactly what 200 ms at 30 inputs/s predicts |

Soak, 10 bots for a minute at 150 ms: worst p99 server tick **0.27 ms** against
a 4 ms budget, no tick over 33 ms, no client diverged.

Simulation cost, 30 ships: **0.26 µs per ship**, p99 **0.16%** of a 60 fps
frame. The simulation has room; rendering will be the constraint.

Client transfer: ~220 kB (124 kB of JavaScript gzipped, 2.5 kB CSS, ~95 kB of
Latin-subset fonts) against a 5 MB budget.

### Known issues

- **The boot screen is a centred card in a void.** It has no backdrop, because
  the star layers and nebula are M1 work. It is named in the avoid list in
  `docs/ART_DIRECTION.md` and gets fixed when the backdrop lands.
- **Only two screens exist to capture.** `pnpm shots` captures the boot screen
  linked and unreachable. It grows with each milestone.
- **Position and velocity ship as `float32`, not quantised.** `t.angle()` and
  `t.quantized()` would roughly halve the bytes, but quantisation interacts with
  the client's predicted mirror in a way that needs measuring first. Deferred to
  M1 where bandwidth can actually be measured.
- **Bandwidth per client is not yet in the soak report.** There is no realistic
  patch payload until the flight view exists. The report lists it as not yet
  measured rather than omitting it.
- **TypeScript is pinned to 6.0.3, not 7.** `typescript-eslint` does not support
  TypeScript 7 yet, and the type-aware lint rules are worth more over a long
  build than the newest compiler. Logged as a risk in `docs/DESIGN.md`.

### Note on the direction change

The setting was replaced partway through M0: the game is **Marque**, and spec
section 19 now fixes the setting, companies, vocabulary, voice, palette and
typefaces. The architecture was unaffected — netcode, the shared flight step,
the bot, the harness and CI all carried over unchanged — so the change was
confined to naming, palette, type and copy. Two palette values were lightened
to pass AA with their hues held; both are logged in `docs/DESIGN.md` and
`docs/HUMAN_TODO.md`.

## M1. Flight — 2026-11-20

### What is now playable

You can fly. Open the client and you are a free captain in Parity, in the Home
Roads, holding station off the Bourse with the system's other traffic on the
scope. Arrows or WASD: thrust, turn, and a brake that swings the hull
retrograde and burns off your velocity. Flight is inertial, so turning does not
change where you are going until you burn.

Three draughts exist and fly differently, built from the same parts catalogue:

| Draught | Accel | Top speed | Turn rate | Hold |
|---|---:|---:|---:|---:|
| Prudent Return (starter) | 129 | 245 | 2.63 | 20 |
| Force Majeure | 218 | 319 | 3.43 | 0 |
| Fair Wear and Tear | 107 | 224 | 0.94 | 100 |

Loaded, the hauler drops to 33 accel, 125 top speed and 0.60 turn: carried
cargo rides in the bays that hold it, so a full hold raises rotational inertia
as well as mass.

### How to run it

```bash
pnpm install
pnpm dev
```

Then open <http://127.0.0.1:5173>. To fly one of the other designs, add
`?draught=force-majeure` or `?draught=fair-wear-and-tear`.

For traffic to fly against, in another terminal:

```bash
pnpm bot --bots 4 --seconds 300 --brain wander
```

| Command | What it does |
|---|---|
| `pnpm verify` | Flies two real browser clients and holds them to the network-feel targets |
| `pnpm shots` | Captures six screens to `artifacts/shots/` |
| `pnpm sim` | Soak run, report to `artifacts/soak/` |
| `pnpm perf` | Simulation and browser frame-time percentiles |

### Measurements

**Two browser clients, 150 ms simulated latency** (`pnpm verify`): both read
`matched` with a reconcile-correction EMA of `0.0000`, each saw the other hull
move, no console errors.

**Soak, ten bots across all three draughts, 150 ms** (`pnpm sim`): worst p99
server tick **0.33 ms** against a 4 ms budget, no tick over 33 ms, no client
diverged.

**Simulation cost**: 0.29 µs per ship, p99 0.12% of a 60 fps frame.

**Client transfer**: ~420 kB (259 kB of JavaScript gzipped, Pixi included).

### Known issues

- **Frame rate on real hardware is unverified.** This container has no GPU, so
  Chromium falls back to software rasterisation and reports ~5 fps at 1080p,
  which says nothing about the spec's budget. Exact steps for you are in
  `docs/HUMAN_TODO.md`. It is the only M1 criterion I cannot close.
- **The HUD's link readout is noisy in captures.** Under software rendering the
  client's loop runs at a few frames a second, which inflates measured round
  trip and occasionally blanks the readout. It reads correctly at ~300 ms when
  the loop is fed.
- **Remote hulls infer their throttle from speed.** Throttle is not
  synchronised, so a remote plume is an approximation. Putting a field on the
  wire for every ship every tick is not worth an exactly right flame.
- **No landing, no map, no combat yet.** Ports render and sit on the scope but
  cannot be landed on; that is M3.
- **One system.** Parity only, with two ports. The other nineteen are M3.

### Two findings worth recording

Both are in `docs/DESIGN.md` in full.

The shared step now rounds to float32 after each sub-step. The server's state
is `float32` while a client's predicted mirror is float64, and integrating at
two precisions drifts systematically — worst near top speed, where the thrust
taper is steepest.

Drift telemetry only means something when the frame loop is fed. Two browser
clients on a software rasteriser both reported `diverging`, while a single
client on the same machine reported `matched` at 0.0000 with identical derived
profiles. The clients were not diverging; they were not running. `pnpm verify`
runs at 640x360 for that reason.

## M2. Combat — 2026-11-20

### What is now playable

You can fight. Space fires fixed guns and turrets, Shift fires missile racks,
and Tab cycles the mark. Unlettered raiders appear while captains are in the
system, close to weapons range, shoot, and run once badly hurt.

Shields take a hit first and pass through only what they could not absorb.
What gets through strikes a specific module, because the module grid is the
hitbox: a round is swept as a segment through the hull's cells and resolves to
whatever is in the way. A module at zero is disabled rather than removed — it
keeps its cells and blocks rounds, but its contribution is gone, so losing an
engine costs thrust and losing an outboard plate moves the balance point and
changes how the hull turns.

Losing reactors browns the hull out, starving weapons first, then shields,
then engines, so a hull that cannot shoot can still run. A hull is written off
when its bridge goes or its structure falls past a quarter, and it spills part
of its cargo as canisters anyone can scoop.

### How to run it

```bash
pnpm dev
```

Then open <http://127.0.0.1:5173>. Raiders arrive on their own. For more
company:

```bash
pnpm bot --bots 4 --seconds 300 --brain fighter
```

| Command | What it does |
|---|---|
| `pnpm verify:authority` | Misbehaves in every way the protocol allows and checks nothing changed |
| `pnpm sim -- --fight` | Soaks a fight and holds the tick to its budget |
| `pnpm shots` | Captures seven screens, including a fight |

### Measurements

**Server authority** (`pnpm verify:authority`), six checks, all holding. The
input sanitiser is exact: an `int8` turn axis arriving as `127` clamps to the
hull's own ceiling of 2.004 rad/s, and an out-of-range thrust axis cannot
drive the hull past its top speed. Messages claiming to set position, damage
or stats change nothing. Marking a hull that does not exist, marking its own
hull, and scooping something that is not there are each refused with a typed
reason.

**A six-ship fight** (`pnpm sim -- --bots 6 --minutes 1.5 --fight`): worst p99
server tick **1.18 ms** against a 4 ms budget, no tick over 33 ms, no client
diverged.

**Placement decides outcomes**: a test pours identical rounds in from dead
ahead at two hulls built from the same parts. The one plated at the nose
survives the burst that writes off the one plated at the tail.

### Known issues

- **Client frame rate is still unverified.** Unchanged from M1: this container
  has no GPU. The server side of the six-ship budget is measured and passes.
- **Turrets do not visually traverse.** They track and lead correctly in the
  simulation, and their rounds come out aimed, but the mount is drawn fixed.
- **A wreck vanishes after six seconds** rather than leaving a hulk. Salvage is
  parked in `docs/IDEAS.md`.
- **Ordnance is the only cargo that exists**, so it is the only thing a wreck
  spills. Real holds arrive with the Staple in M4.
- **Insurance is quoted, not paid.** The written-off panel states the claim the
  Hall settles, computed from the draught, but there is nowhere to pay it until
  accounts land in M3 and marks in M4.

### What writing the authority check found

Colyseus disconnects a client with close code 4002 both for a message type it
has no handler for and for a send whose payload fails validation. That is
reasonable as a default and wrong for this game: a version skew would read to a
captain as a mysterious drop rather than a designed state. Intents are now sent
as requests, so a refusal settles with one of the protocol's typed reasons; a
fallback handler absorbs unknown types; `onUncaughtException` keeps a handler
bug from taking the process down with everyone on it; and the intent channel is
rate limited per connection.

### Addendum, 2026-11-20: death was ticked before it was finished

"Death, insurance and respawn" was ticked on the strength of the wreck, the
debris, the canisters and the designed panel. Spec section 8's paragraph was
not actually built. A dead captain kept the hold they died with, still owned
the hull that had just broken apart, was paid nothing, and woke in the sky
where they fell — while the client's panel told them Underwriters' Hall had
settled a figure it had worked out for itself and nobody had paid.

All of it now holds, and `pnpm verify:loss` proves the paragraph clause by
clause: the hull comes off the books, half what its fittings cost is settled
through the ledger as a claim and debited from the Hall's pool, part of the
hold drops as canisters and the rest is gone, and the captain wakes alongside
the last berth they put in at — in a hull of their own if one is waiting
there, and in a starter draught if nothing else is theirs.

Writing that check found something worse. A round that struck a module
already at zero dealt no damage at all, because the damage was capped at
that module's remaining hit points. A hull could therefore be made immune to
everything arriving from one bearing simply by having its outermost fitting
shot off first — and no amount of fire would then bring its structure below
the threshold that writes it off. The harness sat at a fixed bearing and
fired for seventy seconds at a hull whose structure had stopped falling,
which is how it surfaced. A hit that finds a wreck now carries through to
the nearest module still standing.

---

## M3. World — 2026-11-19

### What is now playable

There is a world, and you keep a place in it.

A captain is entered on the Register with a callsign and a six-word recovery
phrase shown once. The phrase moves the account to another device; the device
token never leaves the machine it was issued to. An invite code gates sign-up
when the server sets one. From the title screen to flying takes under two
seconds on this machine, against the spec's minute.

Twenty systems in three regions, joined by hyperlanes. **M** opens the chart:
lanes, who holds which berth, how much law reaches each system, and the lanes
out of whatever you have selected, so a route can be read in one place.
Plotting a course from the chart gives **J** somewhere to spool for; spooling
takes four seconds of holding course, and the lane costs Propellant by hull
mass. **L** comes alongside the nearest berth when you are close enough and
slow enough — the interface says which, and says when you are too fast rather
than offering a landing the server will refuse.

A berth sells what it has: repairs priced by the structure missing, Propellant
to the tank's capacity, Ordnance for the magazine. Houses that are not trading
yet say the floor is shut. Every mark moves through the ledger with a faucet
or sink category, in one transaction, and a captain's purse, position, hull
damage and standing survive the process being killed.

Security now has consequences. The Home Roads are patrolled by the Prize
Court and nothing hunts there; the Concessions keep a thinner watch; the
Marque has none. Firing on lawful traffic strikes a composition weighted by
how much law reaches the system — shields included, because the offence is the
attack and not whether it got through — and writing a hull off is a heavier
charge again. A posted captain is refused at Home Roads berths and settles
anywhere that will still have them. Patrols answer for the Unlettered and for
posted captains, and return to station over the berth when there is nobody
left to answer for.

Chat has a global channel and the system you are in. It is quiet by default:
the last few lines fade above the instruments, **Enter** opens the composer,
**Tab** moves between channels, **Esc** closes. A captain arriving is given
the recent lines so the overlay is not blank.

### How to run it

```bash
pnpm dev
```

The client is on `http://localhost:5173` and the server on `:2567`. Open it,
enter a callsign, and fly. A second browser gives you someone to talk to.

The acceptance checks for this milestone:

```bash
pnpm verify:travel
```

```bash
pnpm verify:persistence
```

The first opens an account in a real browser, times the walk from the title
screen to flight, takes a lane, and watches the arriving hull for a second to
confirm it agrees with the server. The second flies a captain, kills the
server process without warning, restarts it, and checks what came back.

To deploy, see section 4 of `docs/HUMAN_TODO.md`. The Dockerfile, `fly.toml`
and the Pages workflow are written; what is left needs the owner's accounts.

### Known issues

- **The container image has never been built.** This machine has no usable
  Docker daemon. The production server bundle has been built and run outside a
  container — it boots, migrates and serves `/health` — so what is untested is
  the image build: the base image, the native build of `better-sqlite3`, and
  the volume mount.
- **Hulls pass through each other.** There is no hull-to-hull collision; the
  spec does not ask for one. Parked in `docs/IDEAS.md` with a note on what
  building it would involve.
- **The captures run under software rasterisation**, so the link in them reads
  around a second and the combat capture is a long-range exchange rather than a
  close pass. Frame rate on real hardware is still the one quality-bar item
  this machine cannot check; see section 3 of `docs/HUMAN_TODO.md`.
- **Chat keeps no history across a restart.** It is memory only and bounded,
  which is deliberate: nothing in the world reads it.

### What this milestone cost in bugs

Twelve real faults, most found by running the verification suite and looking
at captures rather than by reading code. Three are worth naming because they
had been silently true for a while: the production server bundle had never
been run and could not boot, having externalised the workspace package it
needed to inline; `onAuth` returned `undefined` for a client with no device
token, which Colyseus reads as a refusal, so every anonymous join had been
failing; and every harness signalled the `pnpm exec` wrapper rather than the
server it started, leaking a process that the next run then tested against.
A fourth is worth naming for how it was found: the soak reported one tick of
54.8 ms against a p99 of 0.65 ms, which looked like machine noise and was not
— every NPC was building and filtering an array of candidates on every tick,
and the collection that followed was the spike. The decision log in
`docs/DESIGN.md` has the rest.

---

## M4. Economy — 2026-11-20

### What is now playable

There is a living economy, and you can make a living in it.

Ten commodities move through the Reach along real chains: Ore becomes Alloy
becomes Machinery and Circuitry, Ice becomes Propellant, Grain becomes the
Provisions every berth eats, and Leaf grows only in the Marque and is chewed
only in the Home Roads. Each of the 32 berths that keeps a Staple makes some
and eats others, at rates authored from its own description, and every chain
balances across the galaxy.

Price is the base price scaled by target over stock, raised to an elasticity,
and held inside its tier's band. An order is priced by walking it a unit at a
time, so a large order moves the price against itself and splitting one
changes nothing. A berth pays six per cent less than it charges, which is
what makes buying and selling back at one berth always lose.

**L** at a berth, then *Open the floor*: the Staple lists every good with what
the berth charges, what it pays, what it is holding against what it wants, and
what you have aboard. Propellant and Ordnance are commodities too, so filling
your tanks takes the berth's stock down and costs what that berth charges —
a berth drunk dry is expensive.

Stock drifts on the world's own clock whether or not anyone is online, and
the Reach's freighters move goods from surplus to shortage along real
hyperlanes, slowly. That is what makes a route worth flying and worth
resting: work one hard and its prices close behind you, leave it alone and it
recovers.

### How to run it

```bash
pnpm dev
```

Open the client, fly to a berth, press **L**, and open the floor. Buy what a
berth has too much of and carry it to one that is short.

The milestone's own measurements:

```bash
pnpm verify:trade
```

```bash
pnpm sim -- --bots 8 --minutes 6 --trade
```

The first lands a captain and holds invariants 1, 2 and 5 over the wire. The
second runs trading bots against an accelerated world and writes
`artifacts/soak/report.md`: the price range of every commodity, how long any
of them sat at a clamp, the ledger's totals by category, and the two halves
of this milestone's bar — a worked route's prices closing, and the same
berths recovering once the bots leave.

### What the first soak run showed

Over six minutes at 900x — about a week and a half of world time — with eight
trading bots:

- Every commodity held a real spread around its base price, and **no price
  sat at a clamp in any sample**. No berth ran empty or filled to capacity.
- **Invariant 4 reconciled exactly**: the marks every captain held equalled
  faucets minus sinks.
- Net worth grew about 80 marks a captain. Modest, and it should be: the
  starting draught carries twenty units, and the shipyard is what scales it.
- Decay and recovery both showed. Alloy at Dunnage rose 12.4% as the bots
  bought its glut out, and the berths they worked moved back towards their
  targets once they left.

### Known issues

- **A trading bot refuses about a third of its own orders.** They are its
  mistakes, not the server's — asking to sell what it has already sold, or
  trading a beat after launching — and they cost nothing but noise in the
  report. Worth tidying when the bot next needs work.
- **Ordnance is expensive as ammunition.** It is priced as the manufactured
  commodity it is, which makes a missile rack costly to feed and the fixed
  gun the sensible default. That reads as a deliberate trade-off rather than
  a mistake, but it is worth revisiting when racks matter more.
- **The economy has only been run with bots.** Nobody has played it.

### What this milestone cost in bugs

Nine, and the three that mattered had been true since M3. Landing deleted the
captain from the room's own map, so every service a berth sells had been
refused with "you do not own that" since the port hub existed — the capture
showed the screen and never pressed a button. The client read refusals off
the wrong field, so every typed refusal in the game came out as one sentence.
And a push message sharing a name with a request was delivered as the answer
to that request, so the real answer never arrived.

The rest were in the harness, and each hid the next: a bot that registered
its message handlers after an await and threw away the purse it was sent, a
bot that swallowed every refusal, a bot that kept predicting in a room it had
left, and a soak that reused its database so its ledger totals were the sum
of every run ever made on the machine.

## M8. Depth — 2026-11-20

### What is now playable

The world got deeper in seven places, and two of them change how a captain
reads a fight.

**Shortages travel.** A refinery makes what its inputs let it make. Starve
Quorum of Ore and its Alloy line slows in proportion, which starves the
Ropewalk of Alloy, which starves whoever buys Machinery — so a blockade at
one end of a chain is felt three berths away a day later, and a captain who
notices a shortage on the Gazette can haul into it.

**Rock.** Seven systems have a belt: rocks placed from the system's own seed,
so the same rocks are in the same places on every client and after every
restart. Fit a rig, sit on one, hold the trigger, and ore comes off it a
fraction of a unit at a time and goes into the bays. A worked rock is smaller
and duller than a whole one, and it comes back slowly while nobody is cutting
it.

**Beams and point defense.** A beam arrives the instant it is pointed and
does not run out — no leading, no travel time — in exchange for short reach
and a reactor that notices. Point defense fires itself at anything incoming
and makes a missile rack a different proposition.

**Boarding.** A hull with every engine shot out is adrift, and adrift is not
the same as dead: within a hundred and fifty units, with the two hulls
closing at under sixty, a captain can put a party across and take what is in
the hold. The biggest lots first, up to what their own bays will hold. A hull
that could still fly away would fly away, so stopping one is the work.

**Standing orders and selling short.** Leave an order with the Bourse at a
limit and it is carried out on each market tick as far as that price allows —
a large one fills in pieces as the house trader walks the price back. Sell
shares you do not have and you owe them: the Bourse wants half of what you
owe standing behind it, and buys the position back for you when that falls
under three tenths, whether or not you are online to watch.

**The range.** At any Yard, draw a hull and take her out: fly her, fight two
of whatever you choose to put up, lose her and be handed another. Nothing out
there touches your marks, your cargo, your hull or your standing.

**The books.** An operator named in the server's configuration can read the
ledger by category, the price and stock of every good, the listings and every
berth's stockpiles — and change the tuning the world is running on without
restarting it.

**And the stamp.** Every institution strikes a seal of its own, drawn from a
seed on its name so it is the same mark every time. Confirming an order at a
Staple, a bill at a Yard, a ticket at the Bourse or a commission from a
Factor presses the control, strikes the seal across the document with an
amber rim at its edge for a frame, spreads the ink, and settles. With a low
thud, and twelve milliseconds of paper and mechanism ahead of it.

### How to run it

```
pnpm dev
```

Then open the client, take a hull out of any berth, and:

- fit a Spoil Heap at a Yard and fly out to a belt — Lindqvist's lies a few
  thousand units off Respondentia — then hold the trigger on a rock;
- shoot an engine off something and press `B` when the prompt says it is
  adrift;
- at a berth with a Bourse, switch the ticket to **At a limit**, name a
  price, and leave the order; tick **Sell short** to sell what you do not
  hold;
- at any Yard, draw something and press **Take her out**.

The admin page is at `/?admin=1`, for a captain whose callsign is in
`ADMIN_CALLSIGNS`.

Checks for the new work:

```
pnpm verify:mining
```

```
pnpm verify:boarding
```

```
pnpm verify:orders
```

```
pnpm verify:range
```

```
pnpm verify:admin
```

```
pnpm verify:loss
```

### What the harnesses found

Four faults, none of which a typecheck or a unit test would have caught, and
two of them were in code this milestone did not touch.

**A hit that found a wrecked module did nothing at all.** Damage was capped at
the struck module's remaining hit points, so a round landing on a module
already at zero was absorbed by it. A hull could be made immune to everything
arriving from one bearing by having its outermost fitting shot off first, and
no amount of fire would then bring its structure below the threshold that
writes it off. The boarding harness sat at a fixed bearing and fired for
seventy seconds at a hull whose structure had stopped falling. A hit now
carries through to the nearest module still standing.

**The client predicted with the hull it was built as, not the hull it is.**
The flight profile was derived once, from the whole blueprint, and the server
steps the simulation with the profile of the modules that still work. From
the moment anything was disabled the two were running different ships. It was
invisible until the fix above meant fights actually disabled things, and then
the reconciler reported it fifty-eight times in a fourteen-minute soak. There
is one shared rule now and the client re-derives from it as damage lands.

**Death was ticked in M2 without being built.** A dead captain kept their
cargo, still owned the hull that had just come apart, was paid nothing, and
woke in the sky where they fell — while the client's panel told them
Underwriters' Hall had settled a figure it had worked out for itself and
nobody had paid. Spec section 8's paragraph now holds, clause by clause, and
`pnpm verify:loss` reads it back.

**A dividend paid to a captain who happened to be online was erased by their
next landing.** Marks are the ledger's to write, and the captain flush was
writing its own in-memory copy back over the row. The ledger keeps the
world's copy in step now, whether or not the caller holds one.

### Known issues

**A margin is measured on what the Bourse can see.** Marks a captain has tied
up in cargo are not on its books and do not count toward the equity behind a
short. That is the real decision a short puts in front of them, and it is
also the only lever the harness has to call one in — but it means a captain
with a full hold and no marks is closer to a liquidation than their net worth
suggests.

**A short that cannot be bought back stands.** The Bourse buys back what the
captain can afford and no more; the rest is tried again on the next tick. A
captain with nothing left is wiped out rather than in debt, which is the
intended consequence, but the position can sit there for a long time.

**The reconciler still reports the odd divergence.** Three in a
fourteen-minute soak against fifty-eight before the profile fix, each a
one-off just over the tolerance and two of them in the first seconds after a
hull spawns. The soak's own measure — every client matched or within jitter —
passes. It is worth another look in M9's performance pass.

**The range puts up two of one draught.** Spec asks for a draught to be flown
and fought before it is bought, which it can be; it does not ask for a mixed
flight, and a captain who wants to know how a hull does against a gun and a
turret at once has to try them in turn.

## M7. Living world — 2026-11-20

### What is now playable

The Reach has people in it and they want things.

**The Factor.** Every berth with a Factor posts work — carriage, passage, a
bounty on a named Unlettered captain, an escort, a run of monopoly goods
inward — drawn from nineteen templates, seeded from the berth and the hour,
and shaped by what the chartering company thinks of you. Take one and it is
in your hand with the clock against it; answer it by arriving with the right
thing aboard and the Factor pays and remembers.

**Three chains, one per company, and both ways out of each.** Run the six or
seven beats of The Daughters' Audit, Subscriber Thirty-One or Prize Money and
the house is waiting on one more thing: what you are going to say. The choice
is made at the company's own seat — the berth that issues its letters — and
the Gazette carries it the same hour, so the other two houses read it too.
Both endings pay; the difference is who is owed afterwards. A chain ends once.

**Standing you can feel.** Kessler's berths charge a captain they trust less
for the same good and pay them more for it, within half the spread, so
invariant 1 survives being liked. A captain they have barred is refused
alongside, in those words. Standing is zero-sum across the three charters —
pleasing one costs with the other two at exactly half, so working all three
in rotation nets nothing.

**Convoys.** Ask another captain by callsign and they answer whenever they are
next on the link. Sailing in convoy, you see where everybody is: on the radar
as a hollow mark beside the solid ones, on the chart as a dashed ring around
the system they are in, and on the convoy's own screen as the berth they are
alongside. Work can go on the convoy's books, and then any of you can finish
it — it is still one commission, it pays once, and it pays whoever flies it.

**Offers.** Two captains at the same berth can hand each other marks, cargo
and draughts. An offer is one-sided with a price, and the counter shows what
leaves your hold, what arrives, what you pay and what your purse comes to
before anything is sent. The other captain takes it up, turns it down, or you
take it back.

### How to run it

```bash
pnpm dev
```

Land at Countinghouse in Hallam: it keeps a Factor, a Staple, a Yard and the
Moorings, and it is Kessler's seat.

```bash
pnpm verify:convoy
```

Twenty-five checks with three real clients on one server: a convoy opened,
asked, answered, refused and dissolved; a commission shared and found in
another captain's hand; marks and cargo moved between two accounts in one
transaction, and every way that can be refused.

```bash
pnpm verify:standing
```

Eleven checks with three captains written into the world before it starts —
one Kessler trusts, one it does not know, one it has barred — all landing at
the same Kessler berth.

```bash
pnpm sim -- --bots 8 --minutes 15 --factor
```

Bots that work the board: take what is posted, buy what has to be carried,
fly it where it is wanted, land. The report says which templates were
answered through the protocol in that run.

### Known issues

**A run cannot cover every template, and the report now says so.** Fourteen of
the nineteen are a charter's own work needing standing a bot earns over hours,
or bounties, which the board-working brain does not hunt. All nineteen are
proved end to end — taken, answered, paid, reconciled against the ledger — by
`packages/server/src/world/Commissions.test.ts`, which is the exhaustive half
of that pair. The soak proves the protocol path for the five a bot can reach.

**The chains cannot be played by two captains at once.** A chain belongs to
the captain who runs it; sharing puts a single beat on the convoy's books like
any other commission, but the chain's progress and its ending are one
captain's. Spec section 11 asks for chains, not for shared ones.

**No seal, and no stamp.** Spec section 4 calls the stamp the game's signature
interaction and wants a procedurally drawn seal on every document. The chain
ending is drawn as an in-world document — dark panel, serif body, a rule under
the heading — but there is no seal in the corner and confirming it is a
button, not an impression. That is the largest piece of section 4 still
unbuilt, and it belongs to M8's polish rather than to the mechanics here.
*(Built in M8: see that report.)*

### What the captures and the harnesses found

Six faults, none of which a typecheck or a unit test would have caught.

The rows in hand were pushed with their terms nested, so every figure in the
Factor's third column was `undefined` and taking a commission blanked the
screen. The client's type was a hand-written copy of the server's, which is
what let the two drift; it is the shared type itself now.

`fillText` substituted raw ids into player-facing prose — "14 units of Alloy,
no questions, to tare" — across every title and brief the Factor posts.

The chosen ending was a twelve per cent wash on a raised panel, which in a
capture was not a state at all: the two cards read as the same card.

A captain flying a hull they built had the cargo capacity of whatever they
flew last, or none: `holdCapacityOf` read the blueprint table directly and
knew nothing about the Yard.

Standing shaded the price a captain was *charged* and not the price they were
*shown*, so the one consequence of standing a player can see was invisible at
the place it is felt.

And buying at the Staple did not refresh the offers counter, so a captain who
bought a hold and turned to hand it over was looking at a list from before the
purchase.

## M9. Shell and onboarding — 2026-11-20

### What is now playable

The game has a front door, and a first session that teaches itself.

**The title.** The name, the premise in a line, and three doors: the
Register, Settings, Credits. No art behind it — the flight view is the art,
and a title screen competing with it would lose. A captain who has been here
before is offered the Reach rather than the Register.

**The provisional ticket.** An Open Ticket is issued provisional, with seven
endorsements the Register's clerk adds as the holder does each thing once:
under way, alongside, laden, discharged, surveyed, subscribed, cleared
outward. That is a guided first session written as paperwork rather than as a
tutorial voice. The card sits top right, shows one line at a time, strikes
the line through for a beat when it is earned, and has a button that waives
the rest. A captain who waives it is confirmed anyway. The world does not
care either way, which is the point.

Each endorsement is read off what happened rather than off the intent: being
alongside is the mode changing, the jump is arriving somewhere else, and a
purchase counts only on a trade the Staple took.

**Eleven hints**, one per counter, shown once per device: what the counter is
for and the one thing looking at it will not tell you. The Register's waits
for the Bourse's, since it is a section of that screen rather than one of its
own; boarding's waits for a hull to actually be adrift alongside, because it
is the one system a captain cannot go and look at.

**Settings that are real.** Four volumes, interface scale, motion, a
colour-vision-safe palette, effect quality, every key bindable with clashes
marked, and a table of what a gamepad does with the connected pad named.
Every one of them takes effect as it is changed. Three were writing storage
nothing read until this milestone: the key bindings, which the flight view
now takes and rebinds in place; the palette, which the renderer caches and
now drops; and effect quality, which the renderer reads at startup, so the
flight view is keyed on both.

**A gamepad.** The standard mapping, sampled each frame, producing the same
intent a keyboard does. Either hand can fly and neither is required.

**Music.** One bed per region, generated rather than looped: a drone of
detuned sawtooths breathing on a 23-second filter, bowed strings that take
two seconds to speak and do not resolve, a struck low piano, and a combat
layer that crossfades in when a hostile is inside 2,500 units. The Home Roads
are the warmest of the three; the Concessions are Dorian and arithmetical;
the Marque is darker and its strings are further apart. It ducks 6 dB under
an alert. It never arrives at the same bar twice.

**The rest of the audio.** Thirteen sounds the feedback table named and
nothing played: manoeuvring jets, the spool and its release, the arrival, the
clamps at a berth and the clamps letting go, a dividend, a Factor's verdict,
a chat line, a captain arriving, being posted, a refusal, and hover and
select for every control in the game.

### How to run it

```
pnpm dev          # server and client
pnpm check        # typecheck, lint, 606 unit tests
pnpm onboarding   # the scripted new-player session, 14 checks
pnpm audio        # the voyage, and what it sounded
pnpm perf         # frame times, the scene, and the load budget
pnpm sim          # the soak, at 150 ms and 2% loss
pnpm shots        # every screen
```

### The budgets

| Budget | Result |
|---|---|
| Server tick under 4 ms, 12 clients, a fight | **2.78 ms p99** |
| No frame-time spike over 33 ms, server side | **none** |
| No rubber-banding at 150 ms and 2% loss | **0 of 12 diverging, drift EMA 0.0000** |
| Under 5 MB before the title screen is interactive | **1.56 MB, 249 ms** |
| Simulation step, 30 ships | **0.0073 ms mean, p99 0.14% of a frame** |
| Every feedback-table row has a sound | **all 40 rows, held by a test** |
| 60 fps at 1080p with the reference scene | **cannot be measured here** |

The last one needs a GPU. This container rasterises in software, so the
capture reports 3.6 fps and says plainly that the number is a floor rather
than a verdict. Everything that can be measured without one passes, most of
them with an order of magnitude in hand.

### What the harnesses found

Five faults, four of them in work that had been called done.

**A captain who landed could never launch again.** The client set its mode to
port on landing and nothing set it back: the server launches the hull and
answers the intent, and there is no push to listen for. It survived because
nothing exercised it — the verify harnesses fly the bot client, which has no
screens, and the capture harness lands for a photograph and never leaves.
`pnpm audio` is the first thing to fly a browser through a whole voyage, and
it sat at the berth for thirty seconds waiting for a sky.

**Three of the six shipped draughts could never leave the system they were
built in.** Force Majeure, Short Measure and Close Order carried no
propellant tank. They flew, fought and traded, and nothing on board could put
it right. The survey refuses a design with no tank now, in the same class as
one with no engine.

**The ticket's first endorsement was never wired up.** `FlightView` had
reported the hull under way since the card was built and `App` never passed
the prop.

**The jump and the arrival were both mapped and neither sounded.** The whump
was fired from the flight loop when the spool ended, and a lane takes the
hull by taking the room, so the view was gone before its own loop could see
it end. The arrival read a system id that is empty until a room is attached.

**The feedback table had a row for hovering a control and none for pressing
one**, which the mapping test found on its first run.

Two looks were caught in captures and are on the avoid list: a note pinned to
a corner that lands on the instruments, and a note pinned to the top edge
that covers the panel header of the thing it is explaining.

### Known issues

**The frame-rate budget is unverified.** It needs a machine with a GPU. The
tool is in place and reports against the spec's scene; somebody has to run it
somewhere that can answer.

**The write-off capture is the one screen that will not photograph itself.**
It needs a captain to actually be lost, which needs a gunner, a sky and two
minutes of patience. Every other screen in the gallery is current.

## Ship rendering pass — 2026-11-21

### What is now playable

Every hull in the flight view is a sculpted, lit spacecraft seen from above
instead of a floor plan of tiles. The grid still decides everything it
decided before — hitbox, mass, inertia, module damage — and shows itself in
only two places: the Loft, and a faint hairline overlay of module outlines
on a targeted hull or one carrying damage, with damaged modules washed red
in proportion to what they have lost. Scorch and blown panels still draw
over the hull at half and at nothing.

- **Skin.** The outline is a smoothed distance field over the occupied
  cells: steps become chamfers and fairings, a single cell standing out
  becomes a streamlined pod on a pylon, the bow rakes to a prow.
- **Shape by role.** Engines are nacelles ending in flared bell nozzles
  that stand proud of the stern, one plume to a bell; guns are barrels on
  mounts out past the bow; turrets are domed housings; cargo is containers
  stacked in lanes that never keep the cell pitch; the bridge is a
  round-shouldered superstructure with lit glazing; reactors, tanks,
  shields and plain plating show only as vents, hatches, bosses and
  conduits.
- **Light.** Each hull is lit every frame from its system's star, from
  wherever the star actually lies and whichever way the hull is turned,
  with a warm rim toward the star, a cool rim from the region's nebula away
  from it, and short shadows cast by fittings. A written-off hull goes dark
  and its lights die.
- **Paint.** Neutral metal, plate by plate a shade apart, with livery as
  two bands and a contour stripe over about a fifth of the hull and a
  registry number in stencil. Captains fly two colours of their own,
  picked in the Yard's new Livery panel with the draught on the board shown
  wearing them through the flight view's own renderer (spec section 4 had
  asked for this since M5 and nothing had built it); company freighters fly
  a charter's livery and seal; Prize Court patrols
  fly registry white with the Court's seal; the Unlettered fly bare
  gunmetal with no markings at all.
- **Silhouette sections.** Four new HRC hull sections — Raked Section
  (wedge), Prow Section, Bow Section and Swept Fin — are whole cells to the
  simulation and only change the drawn outline. They are in every Yard that
  stocks HRC, the Loft draws their shape over the cell, and its mirror
  turns them correctly. Force Majeure, Short Measure and Fair Wear and Tear
  use them.

### How to run it

```bash
pnpm dev
```

Then open the client and fly. To judge hulls without flying, open
`/?hulls=sheet&zoom=1` or `/?hulls=sheet&zoom=3` on the dev client (columns:
`sculpted`, `sculpted-turned`, `sculpted-aft`, `company`, `court`,
`unlettered`), or capture them:

```bash
pnpm shots -- --only hulls-1x,hulls-3x,yard-livery
```

The Livery drawer is the **Livery** button in the Yard's board header.

Before and after: `artifacts/shots/hulls-before-1x.png` and
`hulls-before-3x.png` are the tile renderer as it was;
`hulls-compare-1x.png` and `hulls-compare-3x.png` set the tile renderer
beside the sculpted one for the same grids; `hulls-1x.png` and
`hulls-3x.png` are the sculpted renderer alone.

### Balance

The NPC rework adds light sections inside each licence. Raider top speed
falls 4–5% and turn rate 8–9% (Force Majeure 297 → 283 u/s, 2.78 → 2.54
rad/s; Short Measure 193 → 185, 1.85 → 1.71); Fair Wear and Tear loses 2.4%
of its speed. Nothing changes order against the starter. `pnpm sim`,
`pnpm sim -- --fight`, `pnpm verify:range`, `pnpm verify:boarding` and
`pnpm play:late` all pass.

### Known issues

- A hull is baked in a worker the first time its grid is seen, 150–400ms.
  The catalogue's draughts are baked as a system opens, so this only shows
  on a built hull nobody in the system has flown before: it appears a
  moment after its contact.
- The hull shader samples its height map twelve times a pixel for shadows.
  It has been run under software rasterisation only; the GPU frame budget is
  as unverified here as it was before the pass.
- Fair Wear and Tear's bow section sits in its upper-fore block, because
  the Frigate Warrant's 11-cell extent leaves no room for a centred prow;
  its bow is asymmetric.
- The Loft's mirror flips fore and aft rather than port and starboard. That
  predates this pass and its tests describe it; shaped sections follow it.
- The server does not record which company a freighter sails for, so the
  client chooses one of the system's charters by the hull's id.
- In the full `pnpm shots` sweep for this pass, `posted` timed out once
  waiting for the Court to post the captain; it was run while unit tests and
  two harnesses were running alongside it, and it passes on its own. It
  depends on lawful traffic being within reach and on frame timing under
  software rasterisation, so a loaded machine can starve it.

## Deep pass — 2026-11-28

A pass over the finished game for interface, graphics and mechanics, asked
for by the owner after the ship rendering pass.

- [x] Survey every screen and system against the art direction and the spec
- [x] Worlds, rocks and sky as baked shaders; the berth's own world in its vista
- [x] Effects as textured particles: plume, rounds, shield flare, damage, explosions, jets
- [x] Jump, lane, arrival, landing and launch drawn; other hulls' lanes seen
- [x] A title with the game's own sky behind it
- [x] Bearings to what is off the glass; berths' roads drawn
- [x] A mechanics audit of the game's own code, each finding checked against the source
- [x] The audit's faults fixed where a fix was clear (table below)
- [x] Documentation brought into line with what is built
- [x] Everything run on the finished pass, and what that found fixed (the closing sweep, below)

### What is now playable

In the order a captain meets it.

- **The title** has the Bourse's ringed world behind it with a convoy under
  burn, drawn by the flight view's own shaders.
- **A new captain can sign up on `pnpm dev`.** They could not: the Register
  took the callsign and then nothing happened.
- **The first sight in the sky is a world.** A captain starts 55 units off
  their berth's surface, with its world filling a corner of the glass, a
  dashed ring round it marking where a hull can be taken alongside, and
  chevrons round the hull pointing at every berth that is out of sight, with
  its name and range.
- **Worlds are worlds.** Five kinds, lit from their star, with weather, seas,
  craters or bands, lights on the night side, and a habitat ring where the
  data gives one. Rocks are lit bodies. The sky has depth.
- **L takes her in.** Pressed anywhere in a system, the hull makes for the
  nearest berth, comes about in time, and is taken alongside; pressed again
  it makes for the next berth; any touch of the helm takes it back. The hull
  is drawn going down onto its world with an iris closing on it, and comes
  up off it the same way.
- **A jump is a sequence**: a ring closing on the hull and the sky falling
  in, the view stretching into white, the lane with the hull steady in a sky
  of lines, and the far sky coming up — pointing the way the captain
  pointed, with the principal berth 4,500 units ahead and not twenty
  thousand off.
- **A fight is on the glass.** Raiders close to about 420 units before they
  fire, lead a moving mark part of the way, and keep turning at close range.
  A shield flares where it is struck and is otherwise not drawn; modules
  scorch, glow and vent as they are hurt; a wreck burns down through ember.
  The Court pays 400 marks a head on the Unlettered.
- **A full hold is heavy.** Cargo and fuel are mass: a laden starter is 12
  per cent slower and a laden hauler 19.
- **The Factor's work can be done.** Carriage puts the goods aboard against a
  returnable bond; passengers need only passage; work for a captain with no
  standing stays within two or three lanes; a bounty says where its mark was
  last seen and the mark turns up there.
- **The Staple says whose monopoly a good is**, and whether patrols will
  take it off this captain in the Home Roads. A seizure is told to the
  captain in full; it used to be sent and never shown. The Court then allows
  two minutes to settle the composition alongside before it posts for it,
  counted down beside the purse, and nothing fires on her in that time.
- **An accident is an accident.** A few stray rounds across a lawful hull do
  not post a captain. A captain who is posted can pay the Court on the way
  alongside, with the sum shown before the key.
- **The world moves when nobody is watching.** Berths make and eat, freight
  sails, rocks grow back and the Bourse holds its prices at the real clock.
- **A draught can be taken out on the range and brought back**, from any
  berth. It could not, from any berth but the Bourse: coming back ended on
  the "no link" screen. Losing a fight out there is said in the range's own
  line and the bout starts again; it used to raise the Hall's panel for a
  loss that had not happened.
- **A plotted course is cleared on arriving at it.** The glass went on
  offering "J to spool" for the system the hull was already in.

### How to run it

```bash
pnpm dev
```

Working pages on the dev client, none of which touch the server:

- `/?worlds=sheet` every berth's world; `&backdrop=1` the three regions'
  skies; `&fx=1` each effect at several ages
- `/?lane=hallam&heading=-30&draught=fair-wear-and-tear` the lane, held for
  looking at (`&still=1` for the reduced-motion frame)
- `/?hulls=sheet&zoom=1` the hulls, as before

Captures:

```bash
pnpm shots -- --only title,flight-at-rest,jump-spool,jump,lane,land,port-hub
```

And how fights and arrivals come out, after changing anything they depend on:

```bash
pnpm arena
```

And a seizure, end to end, which takes about two and a half minutes because
it sits out the time the Court allows:

```bash
pnpm verify:seizure
```

### What the audit found, and what was done

Fourteen findings from a read-only audit that ran the game's own flight
step, combat system, NPC brains, market, yard and exchange headless, and four
checks against a scratch server. Each was checked against the source before
anything was changed.

| # | Finding | Done |
|---|---|---|
| 1 | The economy did not move at the real ten-second tick: drift, freight and rock regrowth each rounded a tick's fraction to nothing | Fixed, with tests at short ticks; the drift test changes 0 of the galaxy's stockpiles without the fix |
| 2 | 84 to 162 seconds from a lane to a berth, three quarters of a trade leg | Fixed: 4,500 units short of the principal berth, about 22 seconds |
| 3 | Most of the Factor's board lost money or could not be finished | Fixed for carriage, passage and bounties. Escorts are as they were: they settle when their clock runs out wherever the captain is |
| 4 | The one paying good at the first berth is contraband, sold with no warning; seizure was silent | Told at the Staple and on seizure; the rule itself is the spec's and stands. A seizure is a fine for two minutes before it is a warrant (see the closing sweep). Patrols still stand at a system's first berth only |
| 5 | NPCs fired from off screen, could not hit a crossing hull, froze at close range, hunted without limit | Fixed and measured (`tuning.npc`) |
| 6 | The starter died to a bridge kill at two thirds of its paper strength | Fixed: bridges 320/520/360 |
| 7 | One stray round posted a captain; a posted captain could not pay in the Home Roads | Fixed. The size of the composition is unchanged |
| 8 | Nothing is for sale under about 35,000 marks | **Open.** Carriage and passage now pay a new captain several hundred to two thousand a job, which shortens the road to it; the starter still cannot be refitted (`IDEAS.md`) |
| 9 | Money printers: shorting a new world's open, pumping a maker's shares with one's own cargo, freighters as a fountain | First two fixed (going concern; margin, not turnover). The freighter fountain is **open** |
| 10 | Repairs and fuel wrong for a hull built at a Yard; a no-change refit mended everything free | Fixed |
| 11 | Fuel is a large tax on a starter; a captain out of fuel and marks in a one-berth system is stranded; cargo mass ignored | Cargo and fuel mass implemented (spec section 7). Price of fuel and stranding **open** |
| 12 | Trade income is small against the sinks once the opening surplus is carried off | **Open.** Needs a soak at real time scale and the owner's view of how long a warrant should take |
| 13 | A hull with no thruster passed the survey | Fixed |
| 14 | A letter of marque did not license raiding | Fixed |

### Balance

`pnpm arena` prints the first six lines below: seeded runs through the game's
own flight step, combat system and NPC pilots, 24 a line, with a starter
flown by a stand-in given a person's lag and aim. The helm line is a unit
test and the Bourse line was a one-off run of the world at its real clock.

| | |
|---|---|
| Starter against a force-majeure | wins 24 of 24, about 28 s, about 280 damage taken |
| Starter against a short-measure | wins 11 of 24 (was 0 to 1) |
| Starter running from a short-measure | untouched, 24 of 24 |
| Starter running from a force-majeure | written off 11 of 24 over two minutes; it is the faster hull, and the answer to it is to fight or to jump |
| Starter from a lane to a lawless berth, straight in | alongside 24 of 24, untouched in 7, about 70 damage on average and none of it to the hull, 23 s |
| Hauler, the same | alongside 24 of 24, about 130 hull damage on average |
| Every catalogue hull on the berth's helm | arrives from 900, 4,500 and 12,000 units without overshooting |
| Idle Bourse, six hours at the real clock | listings between 0.75 and 1.35 of their opening price, most within a tenth; one (Reprisal Ordnance) spiked to 1.97 in the first hour of a new world and came back |

### The closing sweep, 2026-11-29

Every check, both scripted sessions, the soak, the arena and every capture
were run on the finished pass. One capture of forty-five failed, and reading
that failure and the pictures the other forty-four had taken found more than
the forty-four passes had: eight faults in the game (seven in the table, and
one read in the code beside the first) and six in the tools. None of the
game's had a failing test, because nothing was looking.

In the game:

| Found | From | Done |
|---|---|---|
| A patrol that seized a hold opened fire on the hull at once. Putting seizures through the same door as every other composition, earlier in this pass, had posted the captain on the spot | The failed capture: a seeded captain photographed fined, shot at and out of reach | A seizure allows 120 seconds to settle alongside before the Court posts for it (`law.seizureGraceSeconds`), kept by account so it follows a captain down a lane, counted down beside the purse. `Court`, with tests |
| The client held an empty name for the system it was in, for the whole of every session: it read the room's state before the first state arrives | The jump's frames, still offering "J to spool" for the system just reached | It records the system each room was joined for. Reverting the fix and running the late session gives the "no link" screen on coming back off the range at Quorum; with it, 29 of 29 |
| Losing on the range raised the Hall's panel: a claim being read, a starter hull on its way | The range capture, which had never before been lost | The range says it in its own line; no panel, no shore held |
| A hull handed back on the range was put under the guns that had just killed it, and lasted seconds | The frames after that loss | Handing her back starts the bout again; `verify:range` measures it (1,400 units off when handed back, 1,252 when the bout opened) |
| Out of a lane the white lifted onto an empty sky, and the far system arrived afterwards all at once | A recording of the jump | The cover is held until the scene has drawn a frame; the white is its own layer and goes after a third of a second |
| Two bearings on one line were printed through each other; the range hung bearings to berths 25,000 units off and L flew the draught under trial toward one | The range's frames | Labels step a row apart, with tests; no berths and no helm on the range |
| "Kessler & Daughters's", on the notice a patrol leaves, the Staple's monopoly tag and a seal's label | The seized capture | One `possessive()`, with tests |

A berth also took a posted captain's composition and then told them they
were barred; the order is swapped, so a refusal moves no marks.

In the tools:

| Found | Done |
|---|---|
| `tools/harness` stood seeded captains on a written-out spiral: the fifth at a berth was 151 units off its surface, in reach at 420 and out of it at 110. The same mistake as the mining and boarding checks, a third time | They stand where the game puts a captain, spaced by a fraction of the boarding reach; the seed refuses a berth it cannot stand them round |
| A captain seeded into a hull kept a new captain's ticket, so the late session flew a ten-wide hull on a warrant for eight | The seed grants the least warrant the game's survey passes the hull under |
| `offers` carried Alloy and Leaf through the Home Roads; `posted` passed one night on a hull another screen had left 24 units away and failed the next on a patrol at 537 | Lawful goods; a seeded, named mark beside the gunner |
| The landing's eight frames were eight photographs of the berth: one screenshot here takes 1.9 seconds and the approach is 2.2 | `cast`: the browser's own recording through the motion, failing if it holds fewer than two frames of it. The landing and the jump are both recorded |
| A still settled on `.hud`, which is on the page before the sky is | Every still waits for the flight view to have finished opening |
| Nothing ran a patrol scan end to end, or came back off the range through the real client | `pnpm verify:seizure` (17 checks); the late session's range round trip |

Its first run seeded the licensed captain exactly on the line and watched a
patrol take their Leaf: standing drifts toward nothing every ten seconds, so
a captain exactly at 150 is a smuggler by the next scan. That is the rule
working, and the check now seeds a day's drift above it.

What was run on the final tree, and what it said:

| | |
|---|---|
| `pnpm check` | exit 0: 747 tests in 42 files |
| `pnpm verify` | both clients predicted cleanly and saw each other fly |
| `verify:authority`, `:persistence`, `:travel` | 6 of 6 each |
| `verify:trade` | 8 of 8 |
| `verify:yard` | 24 of 24 |
| `verify:bourse` | 17 of 17 |
| `verify:convoy` | 25 of 25 |
| `verify:standing` | 11 of 11 |
| `verify:mining` | 21 of 21 |
| `verify:boarding` | 26 of 26 |
| `verify:loss` | 16 of 16 |
| `verify:orders` | 24 of 24 |
| `verify:range` | 16 of 16 |
| `verify:admin` | 13 of 13 |
| `verify:seizure` | 17 of 17 |
| `pnpm play:new` | 14 of 14 |
| `pnpm play:late` | 29 of 29 |
| `pnpm sim` | worst p99 server tick 0.72 ms against a 4 ms budget; no tick over 33 ms |
| `pnpm sim -- --fight` | worst p99 1.27 ms; no tick over 33 ms |
| `pnpm arena` | the balance table above, to the figure |
| `pnpm shots` | 47 of 47 screens, about 17 minutes |
| `pnpm build` | client and server; main bundle 1,326 kB, 405 kB gzipped |

### Known issues

- **Nothing here has been flown by a person.** Every figure above is from the
  game's own code run headless. Raiders that hit, a hold that weighs and a
  helm that lands are large changes to how the game feels, and an evening of
  play may want any of the numbers moved; they are all in tuning.
- **Lane arrival departs from the spec's wording** ("at the edge of the
  destination system"). It is one tuning value to put back. See
  `docs/HUMAN_TODO.md`, section 5.
- **A hull going down to a berth is not where it is drawn**, for the 2.2
  seconds of the approach. A round fired at the picture misses the hull.
- **Only the captain's own jets are drawn.** Nobody else's helm is on the
  wire.
- **NPC hulls weigh nothing extra.** Freighters are flown empty whatever
  they carry.
- **The economy's drift is one transaction every ten seconds** that reads
  every stockpile, about 12 ms on this machine. It was there before and
  wrote nothing; it now writes a few rows on some ticks. The soak's tick
  budget still passes.
- **The new shaders have only run under software rasterisation**, like
  everything else here: worlds and sky are baked once and cost nothing per
  frame, and the particle pool is capped at 3,000, but the frame budget on a
  real GPU is as unverified as it was. `docs/HUMAN_TODO.md`, section 3.
- **Open from the audit**: findings 8, 11 (fuel price and stranding), 12 and
  the freighter fountain in 9; escorts in 3; patrols at second berths in 4.
- **Two minutes on a seizure is a reading of the spec, not its wording.** It
  says "confiscation and a composition" for smuggling and keeps "patrols
  engage" for firing on traffic; the game has one figure for both. It is one
  tuning value to put back. `docs/HUMAN_TODO.md`, section 5.
- **The time the Court allows is not written to the database.** A server
  restart inside it posts the captain at once.
- **The notice that posts a captain names the sum at that moment** and stays
  on the glass while the chip beside the purse goes on counting: a captain
  who keeps firing reads "set at 630" under "1,512 owing".
- **The landing's iris repaints the whole glass every frame of the 2.2
  seconds.** Under software rasterisation here that is about three frames a
  second for the length of the approach. On a GPU it should be nothing, and
  it is as unmeasured there as everything else is.
- **The range's line keeps the last thing it said.** "Force Majeure took her
  apart" stands through the next bout until something else replaces it.

---

## The single-player build — 2026-11-29

The owner asked for a single-player version for testing that could be put on
GitHub Pages. This is the record of building it.

### What is now playable

The whole game in one browser tab, with nothing else running. `pnpm
build:solo` writes static files; opened from any static host they are the
client, unchanged, and the game server beside it in a Web Worker on a database
kept in the browser. The page makes no network request except for its own
files.

A captain signs up at the Register, flies, trades, builds, jumps and fights
NPC traffic exactly as on a server, because it is the server: the same rooms,
validation, economy and content. What it does not have is other captains.

- **The world is kept.** It is written to the browser's storage about 150 ms
  after each committed transaction, and comes back on the next visit with the
  captain where they were. Settings has a block that throws it away.
- **One tab at a time.** A second tab is refused and says why.
- **Three options go in the address.** `?marks=N` sets a new captain's
  opening purse, `?speed=N` runs the economy N times faster, and `?keep=off`
  gives a throwaway world that leaves the kept one alone.
- **Every captain is an admin**, so `?admin` opens the books. The Register
  asks for a callsign and nothing else: there is no invite code to ask for.
- **It degrades instead of failing.** A browser with no storage gets a world
  that lasts until the page closes, and is told. A browser that will not
  start the worker, or will not run WebAssembly, gets a failure screen that
  says that is the reason.

One thing changed in the game played against a server, as a fix: a device
whose token the server does not recognise is now sent to the Register with a
line saying why. It used to stop on a "Refused" screen with nothing to press.

### How to run it

```
pnpm build:solo                           # the site, into packages/solo/dist
pnpm --filter @marque/solo run preview    # serve it locally
pnpm play:solo                            # build it, serve it, and play it: 41 checks
```

Publishing is `docs/HUMAN_TODO.md`, section 4.0: turn GitHub Pages on and run
the deploy workflow once by hand. It publishes the build at `solo/`.

### How it is put together

`docs/DESIGN.md` section 1 has the picture and the decision log has the
reasons. In short:

- The client is built to call an address that cannot exist. On the page,
  `fetch` and `WebSocket` are replaced for that one host with versions that
  post to the worker (`packages/solo/src/page.ts`, `workerLink.ts`).
- In the worker, the server's rooms are joined through the library's own
  `connectClientToRoom` with a client object that answers over `postMessage`
  (`host.ts`, `loopback.ts`, `worker/serve.ts`).
- The server's database is the same `Store` on SQLite compiled to WebAssembly
  (`sqlite.ts`), saved whole to IndexedDB (`worker/saved.ts`).
- The few Node modules the server imports have browser stand-ins
  (`src/node/`), and the build refuses any other.

Three seams were cut in the server to allow it, none of which changes how it
runs on a machine: the database driver is behind an interface
(`db/store.ts`), settings can come from a global instead of the process
environment (`config.ts`), and the rooms and their wiring to the world are
separate from the code that binds a port (`rooms/definitions.ts`,
`rooms/wiring.ts`).

### Measurements

Headless Chromium with software rendering, on this machine.

| | Single-player build | A server on localhost |
|---|---|---|
| Server step rate (30 asked) | 30.1 a second here. On GitHub's runners, timed by the page as this then was: 25.2 on run 67, 30.0 on runs 70 and 71, 25.1 on run 72. Timed by the server's own clock: 30.0 on run 73, the one reading so far | 30.0 a second |
| Server step, mean / p99 | 0.125 ms / 0.6 ms | 0.195 ms / 0.52 ms |
| Link time shown on the glass | 161 ms | 235 ms |
| Client frame rate | 22 a second | 22 a second |

The link time is mostly this machine's 22 frames a second and the server's
step and patch rates, in both columns: it measures an input going out and its
acknowledgement coming back in a state patch, so it is never near zero even
with no network. What the comparison shows is that the worker adds nothing:
it reads lower than a real socket to the same machine. On hardware that draws
60 frames a second both figures should be well under these; that has not been
measured.

| | |
|---|---|
| A new world, as bytes | 208 kB |
| Copying it out to save | 0.3 ms (median of 20) |
| The site, without source maps | 3.7 MB in 44 files |
| The worker's code | 0.84 MB of JavaScript and 0.69 MB of WebAssembly |
| The client built for a server | 1,327.90 kB (405.41 kB gzipped), up 2.29 kB from 1,325.61 kB |

### Verification

| Check | Result |
|---|---|
| `pnpm check` | typecheck and lint clean; 1,021 tests in 57 files: 754 before this work, 64 new, and the server's 203 run a second time on the WebAssembly store |
| `pnpm play:solo` | 41 of 41 on the final code here, on three runs in a row, and again with every page six times slower (`-- --slow 6`) |
| `pnpm play:new` | 14 of 14, and again at six times slower |
| `pnpm play:late` | 29 of 29 |
| `pnpm verify` | passed: two browser clients on one server |
| `pnpm verify:authority` | 6 of 6 |
| `pnpm verify:persistence` | 6 of 6 |
| `pnpm verify:travel` | 6 of 6 |
| `pnpm verify:trade` | 8 of 8 |
| `pnpm verify:yard` | 24 of 24 |
| `pnpm verify:bourse` | 17 of 17 |
| `pnpm verify:convoy` | 25 of 25 |
| `pnpm verify:standing` | 11 of 11 |
| `pnpm verify:mining` | 21 of 21 |
| `pnpm verify:boarding` | 26 of 26 |
| `pnpm verify:loss` | 16 of 16 |
| `pnpm verify:orders` | 24 of 24 on three runs made alone. 18 of 24 on the one run in the sequence, made while a browser session was using the same machine: see known issues |
| `pnpm verify:range` | 16 of 16 |
| `pnpm verify:admin` | 13 of 13 |
| `pnpm verify:seizure` | 17 of 17 |
| `pnpm sim` | worst p99 server tick 0.62 ms against a 4 ms budget; no tick over 33 ms; every client stayed matched |
| `pnpm shots -- --only title,settings,register,register-phrase,register-refused,boot-unreachable,staple,port-hub,admin` | 9 of 9 captured. The title, Settings, the Register and the boot screen were looked at and are unchanged against a server |
| `pnpm build` | client 1,327.90 kB (405.41 kB gzipped); server builds |
| `pnpm build:solo` | builds here and in CI |
| The Pages workflow's layout step | run by hand for both cases: with a server URL and without |
| CI on GitHub | run 67 green on all six jobs. Its single-player job passed 41 of 41, landing on one press of L. Run 64 had passed it too; runs 65 and 66 failed it at the voyage's old hand-flown landing, which the helm landing replaced |

Not run again for this work: the full `pnpm shots` sweep of 47 screens and
`pnpm arena`. Neither is touched by it. The only change to a screen of the
game played against a server is the Register's notice line, which shows only
to a device the server does not recognise. The Register without it is among
the captures above and is unchanged; the line itself was captured from the
single-player build and looked at.

### Known issues

- **Nothing here has been played by a person, or in Firefox or Safari.**
  Every check ran in headless Chromium. The APIs used (module workers,
  WebAssembly, IndexedDB, Web Locks) are in all three current browsers, but
  that is their documentation and not a run.
- **Whether the server in the worker keeps its rate on a slow machine is
  not settled, and what this report said about it was wrong twice.** It
  shares the machine with the client. Here it holds its 30 steps a second,
  with the page six times slower and with eight busy processes competing for
  four processors as well, and the longest it goes between two steps is
  66 ms, which is two steps' length.
  On GitHub's runners the session read 25.2 on run 67 and 25.1 on run 72,
  and 30.0 on runs 70 and 71. This report put the low reading down to the
  runner having two cores. Nobody had read that off a runner: asked, on run
  72, it said four processors, drawing in software, which is what this
  machine says of itself. And the readings were timed in the page, by when
  each answer was heard, so a busy page's delay was counted as the server's.
  Put side by side here, the same two readings came to 28.9 a second by the
  page's clock for a room at 30.0 by its own. The session goes by the
  server's clock now and prints the page's beside it when they differ.
  On run 73, the first timed that way, it read 30.0 with a longest gap of
  66 ms, and the page's clock agreed to within half a step. That runner was
  not one of the slow ones: its session took 111 seconds, where run 72's,
  which read 25.1, took 151. So it does not say whether the two low readings
  were the server's or the page's. The next slow runner will, because the
  session prints both clocks when they disagree.
  What a real shortfall would be: the fixed timestep makes up steps that are
  late, five to a callback, and drops what is over, so a room loses steps
  only when its thread goes unserved for more than a sixth of a second at a
  stretch. The session prints the longest gap between two steps for that
  reason. On a phone it would be felt as a hitch, and it has not been
  measured on one; `docs/HUMAN_TODO.md` 3c says what to look for. A real
  server has a machine of its own.
- **The world stops when the tab closes.** A real server's economy keeps
  moving overnight; this one resumes where it was. Prices drift only while it
  is open.
- **Nothing that takes two captains can be tried**: trades between captains,
  convoys, shared commissions.
- **The whole database is rewritten to storage on every save.** With a hull
  in the sky that is about every two seconds, 208 kB at a time for a new
  world. It grows with the ledger. Fine for testing sessions; a world played
  for months would want the save made incremental (`docs/DESIGN.md`, the
  sql.js decision).
- **A hard close can lose what was not yet saved.** The window is about 150
  ms after a transaction plus the time the browser takes to store it, and up
  to two seconds of flight path. The hook that starts the save has a unit
  test; how long the browser then takes to store it has not been measured.
- **The browser may clear the world** when the device is short of space. The
  page asks for persistent storage, which a browser can decline without
  saying so.
- **The published page includes the server's code**, minified, with source
  maps. The repository is public, so nothing is shown that is not already
  readable, and there are no secrets in it.
- **`?marks=` only applies when a captain is first entered**, and `?speed=`
  applies to the visit it is on, not to the kept world.
- **The Pages workflow has not run.** It needs Pages turned on, and then to
  be started by hand: this repository's only branch is its default branch and
  there is no `main` for the workflow's push trigger to fire on. An earlier
  version of this report said the branch had to be merged to `main` first,
  which was an assumption nobody had checked. The workflow's layout step was
  run locally for both cases, with and without a server URL.
- **A landing was reported as taking two presses of L on a slow page. Part
  of that was the game and part was the session's own count; both are
  changed.** As first written here: with every page six times slower, one
  press of L was not enough in the single-player session. The panel went
  from "too fast to come alongside" to empty, and a second press landed
  her. What made the helm let go was not captured.
  *The game's part, found in the touch work below.* The phone voyage caught
  a refusal, "too fast to be taken alongside": the client asked for the
  berth by the speed of the hull it draws, and the berth judges by the
  server's, which is still the faster while she slows. The client asks by
  the faster of the two now.
  *The session's part, found after that.* Run 71 on GitHub, on a runner
  that took twice as long over the session as run 70's, reported two presses
  of L again with that fix in: nothing on the panel before the second, and
  no refusal. Tried here, one press brought her alongside ten times out of
  ten, pressed from at once to 2.5 seconds after the engine was let go, five
  of them with every processor loaded. What did show up, in a run made to need two
  presses, was a third that nothing needed. The session looked for the
  berth's screen and then, as a separate read, at the travel panel. A hull
  that came alongside between the two had no panel; the session took that
  for an empty one, pressed L at the berth, and counted it. A keyboard
  always has an L to press. The phone's Berth button goes with the sky, so
  the phone voyage could not make this mistake, and never reported it. The
  session now goes by one look at the page, presses only when that look
  shows the sky with no helm on her, and waits for the game to answer one
  press before it considers another.
  *What is not known:* whether every earlier report of two presses was that
  miscount. The first one, quoted above, began from "too fast" and may have
  been the game's refusal, the miscount, or both. If a landing takes two
  presses again, the session prints what the glass read at each change from
  the first press on, which says which it was.
- **`pnpm verify:orders` is sensitive to a busy machine.** It failed 18 of 24
  once, when it ran at the same moment as a browser session rendering in
  software on every core, and passed 24 of 24 on three runs alone. Its world
  runs sixty times faster than the clock, so a server starved for a second
  sees a simulated minute go by in one step, and the short it opens close to
  its margin is closed out before the harness has looked at it. Nothing in
  the order or exchange code changed in this work beyond an import path. It
  is the harness that needs a clock it controls; until then, run it alone.
- **`pnpm test` takes about twice as long** (31 s here, was 16 s), because
  the server's tests run on both database drivers.
- **Under a content security policy without `unsafe-eval` the game does not
  run**, in either build: PixiJS generates code at run time and SQLite is
  WebAssembly. GitHub Pages sends no such policy. A host that does would need
  PixiJS's `unsafe-eval` module and a non-WebAssembly SQLite, neither of which
  is here.

---

## Touch flight and a phone HUD — 2026-11-29

The owner wants to play the single-player build on a phone, and chose, of
four scopes offered: on-screen flight controls and a phone layout of the
flight instruments, with every other screen made to fit by scrolling. This
is the record of building that. Spec section 16 listed "Mobile or touch
support" as a non-goal; it is lifted to this extent and the spec says so.

**None of it has been on a phone.** It was built and checked on Chromium
made to look like one: a phone's viewport and real touches. That finds a
control that cannot be reached and a screen that cannot be left. It does not
find anything Safari on an iPhone does differently, and it says nothing
about how the stick feels. `docs/HUMAN_TODO.md` section 3c is the list for a
real phone.

### What is now playable

The game, on a phone held sideways, with no keyboard.

- **A helm on the glass.** A stick under the left thumb: push it where she
  should point and she comes round to it; push it to its rim and she burns.
  It comes up wherever the thumb lands in the lower left of the screen, and
  a thumb that lands and rests has pushed it nowhere. Under the right thumb,
  Guns, Brake and Mark, and Racks on a hull that has them. Along the bottom
  between them, Berth, Chart, and Spool once a course is plotted; Board when
  something is adrift alongside. Every one of them works while the other
  thumb is on the stick. Berth is the same helm L is: from anywhere, it
  flies her to the nearest berth and brings her alongside, and a thumb still
  resting on the stick does not take her back until it moves.
- **Instruments that fit.** Speed, the three gauges, the purse, the system,
  the scope, the mark and the travel line are all there, closed up along the
  top edge, and the world is drawn at 0.43 of its desktop size on a 343-pixel
  screen so there is sky round the hull to fly by. A notice goes along the
  top, stays as long as it takes to read, and stands down. What is said in
  chat goes there too, the last two lines of it.
- **Every screen can be reached and left.** The berth scrolls with Chart,
  Settings and Launch always on the glass. The Staple, the Factor's board,
  Offers, Convoy, the Moorings, the Bourse and the chart each fit by
  scrolling, with the control that leaves them kept in view. The Yard's
  editor is the desktop's, slid under the glass, with its way out pinned in
  the corner: it can be read and left, and has not been made to draw a hull
  by touch. Held upright, the title, the Register, Settings and a berth lay
  out as one column, and the sky asks to be turned.
- **It comes on by itself.** Where a device's main pointer is a finger the
  helm is drawn and the layout is the small one. Settings → On the glass
  turns it on or off anywhere.
- **It puts up with a phone.** Locked or put behind another app, the hull
  lets go of every control; the sound is started again by the next press;
  and a sky whose pictures the phone threw away is built again.
- **It can go on the home screen**, where the browser's bars are not in the
  way. Not tried on a phone.

It is in both builds. Nothing on the wire changed, and the server cannot
tell a thumb from a key.

### What changed for a captain with a keyboard

Listed in full, because the design is mine to account for.

- **A landing asked for once is given once.** L from open space, or inside
  a berth's roads while still slowing, was sometimes refused as too fast and
  had to be pressed again. The client asked as soon as the hull it draws was
  slow enough; the berth judges by the server's hull, which while she is
  slowing is still the faster. It now waits for both. The "too fast" line on
  the glass goes by the same figure.
- **Leaving the tab lets go of the controls.** A hull went on burning,
  turning and firing with whatever was held when its page was hidden, for as
  long as it stayed hidden: a hidden page draws no frames, and a room
  repeats the last input it was sent. Every control is let go now and the
  room is told at once.
- **The first press anywhere starts the sound.** It was started in the sky.
  Buttons on the title, the Register and Settings now tick from the second
  press on, where they were silent until the first flight or stamp.
- **The volumes that were set are the volumes after a reload.** A fault that
  was already there: the volumes were given only to a mix that existed when
  Settings were applied, which at start-up is never. Music turned off came
  back on every time the page was opened, until a slider was next moved.
- **The travel line names the key that is bound.** It said L, B and J
  whatever they had been rebound to.
- **At a berth, Chart, Settings and Launch are always on the screen.** On a
  window 900 pixels high or less they were not: the terminal is 942 pixels
  tall, those three buttons are its last row, and nothing scrolled. The list
  of services scrolls inside its panel now, with a fade at its foot when
  there is more, and the three buttons stay. This was so before this work.
- **A screen taller than the window scrolls.** The Register, Settings and
  the credits were cut off at the foot of a short window. So was the chart,
  whose three buttons went off the bottom. The page scrolls down and never
  across.
- **A system on the chart is easier to press.** Its reach is larger than its
  dot. Its look is the same.
- **The sky is built again if the browser takes its graphics away.** It came
  back as stars and a hull, with no worlds. Rare on a desktop; a phone does
  it to a page left in the background.
- **A window under 520 pixels on either side gets the phone's layout**, and
  one under 600 on its short side draws the world smaller. No ordinary
  desktop or tablet window is that small.
- **Settings has a new block, On the glass**, and its panels now narrow to
  fit a window under 396 pixels wide, where they ran off its side.
- **The page does not rubber-band, and a sideways swipe on a trackpad does
  not take the browser back a page.** `overscroll-behavior: none` on the
  page. It was put there for a thumb, and it holds for a trackpad too.
- **The page cannot be pinched larger, or zoomed by two quick presses.** On
  any touch screen, a laptop's included. Safari on a Mac sends the same
  event for a pinch on its trackpad as an iPhone does for two fingers, so it
  should hold there too; that is from how Safari is documented and was not
  tried. A page pinched larger at a berth stayed larger in the sky, where
  nothing could undo it. The interface scale in Settings is the way to make
  things larger. This was in the decision log and the owner's list and had
  been left out of this one.

Everything else on a desktop is meant to be exactly as it was, and the full
desktop sweep was run and looked at to check: see Verification.

### How to run it

```
pnpm play:phone                 # build the single-player site and fly it by touch: 30 checks
pnpm play:phone -- --shots      # and keep a picture of each stage, in artifacts/phone/
pnpm shots -- --phone           # every screen as a phone sees it, into artifacts/shots-phone/
```

On a desktop, to see it without a phone: Settings → On the glass → On, and
make the window short. On a phone: publish the single-player build
(`docs/HUMAN_TODO.md` 4.0) and open its address.

### How it is put together

`docs/DESIGN.md` has the decisions; `docs/ART_DIRECTION.md` section 3 has the
rules for the helm and for a small glass.

- `flight/touch.ts` is the third input beside the keyboard and the pad. It
  turns where the stick is into the same turn, burn and brake a key gives,
  using the steering function the NPCs fly by. `hud/TouchHelm.tsx` draws it
  and reports the thumbs.
- `flight/edges.ts` counts presses that act once, for all three inputs.
- The root element says two things, `data-touch` and `data-glass`, and every
  stylesheet answers to those.
- `flight/camera.ts` has `glassFit`, the one function that draws the world
  smaller on a small glass.
- `hud/notice.ts` is how long a notice stays on a small glass, and how the
  same words said twice are known to be two notices.
- `tools/play/src/hands.ts` is how a scripted session presses things: with
  keys, or with touches sent through the browser one finger at a time.

### What the checks found

Each of these was found by a tool, a picture or a second reader, and not by
my reading my own code. Nine are about the tools and one is about these
docs. The last three rows were found after the work was pushed, from CI's
logs.

| Found | By | What was done |
|---|---|---|
| The first Berth was refused as too fast and had to be pressed again | The phone voyage, which counts presses | The client was asking by the speed of the hull it draws; the berth judges by the server's, which is the faster while she slows. It asks by the faster of the two now, on every device |
| 4 of 47 screens could not be driven at phone size: two of the Yard's, the Bourse's orders, and the Moorings | The first phone sweep | Three were controls off the glass. The Yard is three columns the glass slides along now, and the Bourse one column that scrolls. The fourth was the capture's own fault, further down |
| The Yard's way out could not be pressed | The same sweep | It was pinned inside a panel with clipped corners, and a clipped panel takes no press outside its outline. It is a button of its own now, outside every panel |
| The Staple's Buy and Sell lay under the berth's three buttons; the chart's three buttons were below the fold; the Register and Settings were cut off at the foot with nothing to scroll | Looking at that sweep's pictures | The berth's buttons no longer stand over a counter; the chart's reading scrolls and its buttons stay; the page scrolls |
| The brake could not be held while the stick was | The two-thumbs check | The tool, not the game. The browser's protocol lifts the finger an end event names, and the tool was naming the ones that stayed |
| Three rows of the feedback table had no sound mapped | `pnpm check`: the unit test that reads the table out of the art direction | Mapped, to the sounds of what each control does. The helm has no voice of its own |
| The press on Settings after scrolling the berth did nothing | `pnpm play:phone` started with no flags, at both speeds | The tool, not the game. Its scroll was a flick, and a tap that lands while a flicked list is coasting stops the list and presses nothing, on any phone. Six earlier runs had all been started with `--shots`, whose picture gave the list time to stop. Measured: lifted 41 ms or less after its last move a drag coasts, at 61 ms and more it does not. The scroll rests 250 ms before it lifts now |
| The Moorings could still not be captured after the layouts were fixed | The second phone sweep | The capture, not the game. It left the Yard by a button it found by where it stood in the page, and that button had moved. It finds it by what it is called now |
| A scrollbar could not have been seen in any picture | Reasoning about the capture browser, which hides them | `pnpm shots` now measures how far each screen reaches past its window and says so. Making the page scroll down had also made it scroll across, which the body used to cut off; it is cut off again |
| Mark, Berth, Chart, Spool and Board did nothing while the stick was held | A second reader, given the code and none of my conclusions; then a page that listed what a button received | A browser makes a click out of a lone finger only. The buttons act when the pointer comes up |
| A thumb resting in the corner of the glass was read as a hard push | The second reader; then the phone voyage against the old code, where the stick showed "burn" four pixels in from the corner | The stick's centre is where the thumb landed, and only its drawing is kept on the glass |
| Berth pressed with a thumb still on the stick was taken back on the next frame | Following from the two above; then the phone voyage with the fix removed, where Berth was pressed 71 times and she never came in | A stick that has not moved since the helm was given away is not steering |
| A phone locked in the middle of a burn would burn on | The second reader, from the server's own code | Every control is let go when the page is hidden and the room is told at once |
| The phone voyage's last step failed twice at full speed and never when slowed | The final sequence | The check, not the game. It reloaded the page straight after launching and then looked only for a sky. Whether the launch had been written down by then depended on the machine, and when it had not she came back alongside, as she should. The check takes either, and launches from a berth by a tap |
| Planets, rings and the nebula gone after the graphics context was lost and given back | The second reader, from memory; then tried, and true | The sky is built again when the context is restored |
| The check written for that failed on its first run, and the rest of the run went wrong behind it | The final sequence | The check, not the game. It asked for the context back from inside the event that says it is lost, which a browser refuses, and left the page with no graphics. It asks a task later now |
| On a phone a notice would have sat over the scope for minutes | Looking at the final phone sweep, then reading how a notice is cleared | I had assumed a notice is up for seconds. On a small glass it now is |
| On a phone chat ran down over the travel line, one sentence across another | The same sweep, in a capture that happened to have a mark up while somebody spoke | Chat goes along the top there. A capture of chat at rest was added, so the sweep is 48 screens |
| Settings held upright ran past the side of the glass: 3 px at 393 wide, 36 at 360 | The second reader; then measured | A Settings track is never wider than its page |
| Music turned off came back on at every reload | Reading how the mix is built, while changing when | The volumes are kept for the mix and given to it when it is built |
| One capture, `posted`, could not be driven in the last desktop sweep | That sweep | The capture's gunner, not the game. It stopped inside its own aiming tolerance, held the trigger and missed for a minute. It now watches whether its rounds are landing and aims tighter when they are not |
| On a 900-pixel desktop window a berth's Chart, Settings and Launch were off the bottom of the screen | The final desktop sweep's picture of a berth; then the commit before this work, built and measured: the buttons at 914 to 942 | The list scrolls in its own panel and the buttons stay: 848 to 876 at that size, 716 to 744 at 768 |
| On a phone the tail of a chat line showed under a short notice, and the berth showed as slivers of words round a counter | The same sweep, at phone size | What stands in a notice's strip waits while it is up; the ground behind a counter is solid on a small glass |
| "L pressed 2 times" on CI run 71, with the fix for the refused landing in | That run's log; then a run here made to need two presses, which reported three | The session's count, not the game. It looked for the berth's screen and then, as a separate read, at the travel panel. A hull that came alongside between the two had no panel, and L was pressed at the berth and counted. It goes by one look at the page now, and waits for the game to answer a press before it considers another. One press brought her alongside ten times in ten here, five with every processor loaded |
| The docs gave GitHub's runner two cores | Run 70's log, where the check that had read 25.2 steps a second read 30.0; then the runner, asked | The docs, not the game. The count was assumed on 2026-11-20 and had been copied into four places. A session prints what the page says its machine is beside anything it measures there, and on run 72 the runner said four processors, drawing in software |
| The server in the worker read 25 steps a second on two of GitHub's runs in four | Runs 67 and 72; then both clocks side by side here | The measure, at least in part. It divided the server's count of steps by time on the page's clock, read when each answer was heard, so a busy page's delay came out as the server's: 28.9 for a room at 30.0. The server's metrics carry its own clock now, and the longest it went between two steps. By them run 73 read 30.0 with a longest gap of 66 ms, on a runner that was not one of the slow ones; which the two low readings were waits for a slow one |

The phone voyage has four new checks for these and one changed, which is
how it went from 26 to 30. Three of the five (the thumb in the corner,
Chart with the stick held, and Berth pressed with the stick held, which is
the changed one) were each run once against the fault they are for, with
the fix taken out, and failed, before they were trusted. The other two (the
page put away, the graphics taken away) were not run that way; what they
look for was seen to be wrong by hand before the fix and right after it.

### Verification

Everything below was run on the finished tree, after the last change, one
check at a time: two browser runs on this machine at once give false
failures. The browser is headless Chromium throughout.

| Check | Result |
|---|---|
| `pnpm check` | typecheck and lint clean; 1,067 tests in 63 files: 1,021 before this work and 46 new |
| `pnpm play:phone` | 30 of 30, twice running. Berth pressed once at both berths. At full speed the reload at the end brings her back alongside and she is launched by a tap; slowed, it brings her back to the sky |
| `pnpm play:phone -- --slow 6` | 30 of 30. Berth pressed once at both berths |
| `pnpm play:solo` | 41 of 41, and again with every page six times slower; L pressed once in both |
| `pnpm play:new` | 14 of 14, and again at six times slower |
| `pnpm play:late` | 29 of 29 |
| `pnpm verify` | passed: two browser clients on one server, drift 0.0000 on both |
| `pnpm verify:travel` | 6 of 6 |
| `pnpm audio` | passed: all twelve sounds a scripted session can cause were heard |
| `pnpm shots -- --phone` | 48 of 48 at 734 by 343. Larger than the window, so scrolling: Settings, the credits, the Register's two pages, the admin page, the two screens about a failed link, and the two developer hull sheets. Not the sky, a berth, a counter or the chart |
| `pnpm shots` | 48 of 48 at 1440 by 900. Larger than the window: Settings, and the two developer hull sheets. Not the sky, a berth, a counter, the chart, the title, the Register or the credits |
| `pnpm build`, `pnpm build:solo` | both build. The client's script is 1,340.80 kB (409.79 kB gzipped), 12.90 kB more than before this work (4.38 kB gzipped), and its stylesheet 116.67 kB (18.11 kB gzipped). The single-player site is 3.8 MB in 49 files without source maps; five of the files are the manifest and the icons |
| By hand, in the same browser | The sky, a mark, a landing and a berth at 667 by 320. The title, the Register, the recovery phrase, the turn notice and Settings held upright at 393 by 760, and Settings at 360 by 740. A berth at 1440 by 900, 1366 by 768 and 1920 by 1080, on this tree and on the commit before the work. The sky before and after its graphics context was taken away and given back |
| CI on GitHub | run 70, on `c8809b0`, the last commit of this work: green on all six jobs. Its single-player job ran `pnpm play:solo` (41 of 41, L pressed once, the server in the worker at 30.0 steps a second) and then `pnpm play:phone`, for the first time on GitHub's runner: 30 of 30, Berth pressed once at both berths, no key pressed, in 2 minutes 28 seconds. This is the same Chromium on another machine; it is not a phone either |

After that table was written the tools changed three times more, each from
reading CI's logs: a session prints what machine it measured on, the
scripted landing goes by one look at the page, and the server's step rate
is timed by the server's own clock, for which its metrics gained two
figures (the last three rows of what the checks found). Nothing a player
sees changed. These were run on the changed code, one at a time:

| Check | Result |
|---|---|
| `pnpm check` | typecheck and lint clean; 1,079 tests in 65 files: the 1,067 there were, and six new ones for the metrics on each of the two database drivers |
| `pnpm play:solo` | 41 of 41, and again six times slower, and again with eight busy processes on four processors; L pressed once in all three. The server stepped at 30.1, 30.0 and 30.4 a second by its own clock, with a longest gap of 66 ms each time, on four processors drawing in software |
| `pnpm play:new` | 14 of 14, and again six times slower; L pressed once in both |
| `pnpm play:phone` | 30 of 30, and again six times slower; Berth pressed once at both berths in both |
| The landing routine against a landing made to need two presses | three runs: each reported two presses, and what the glass read between them |
| `pnpm perf` | run after the first two changes and not after the third. Its report names the processors beside the renderer: 7.2 frames a second at 1920 by 1080 with eight hulls in the sky, in software on four processors |
| CI on GitHub | Runs 71, 72 and 73, each green on all six jobs. Run 71, on the docs commit after `c8809b0`, was on a runner that took twice as long over the session: `play:solo` 41 of 41, reporting the two presses of L that the landing row is about, and `play:phone` 30 of 30 in 3 minutes 53 seconds. Run 72, with the machine line and the one-look landing, was on a runner as slow: 41 of 41 with L pressed once, 30 of 30, and the runner said four processors, drawing in software. Run 73, with the server's clock: 41 of 41 with L pressed once, 30.0 steps a second by that clock, 30 of 30. Berth was pressed once at both berths in all three |

Pictures looked at from the two final sweeps, against `docs/ART_DIRECTION.md`.
At phone size: the sky at rest and under burn, a mark, a fight, a seizure's
notice, a posting's notice, chat at rest and with the composer open, the
ticket, a hint, a lane spooling, the range, the berth, the Staple. At
desktop size: the sky, the ticket, a fight, a seizure's notice, chat at
rest, the chart, the berth, the Staple, the Yard, Settings top and foot.

Not run for this work: the fourteen `verify:<area>` checks that drive the
server through bots with no browser (authority, persistence, trade, yard,
bourse, convoy, standing, mining, boarding, loss, orders, range, admin,
seizure), `pnpm sim`, `pnpm arena` and `pnpm perf`. Nothing under
`packages/server`, `packages/shared` or `packages/solo` changed, and none
of the tools those checks are made of did either: `git status` shows it.

### Known issues

- **Not run on a phone, and not in Safari.** Stated above; it is the main
  uncertainty. The specific things most likely to be wrong on an iPhone are
  listed in `docs/HUMAN_TODO.md` 3c with what I would change for each: a
  dark bar each side of the sky from the notch, the bottom row of buttons
  near the home bar, frame rate on an older phone, a callout on a long
  press, Safari's edge swipe, and whether Safari starts the sound on the
  presses the page offers it.
- **What the second reader said about Safari is from search results and
  memory.** It could not open WebKit's own pages from here either. I acted
  on each claim where the change is harmless if the claim is wrong, and
  checked in Chromium everything Chromium could show.
- **Frame rate on a phone is unmeasured.** This machine draws in software
  at about 20 frames a second whatever the size. On a touch device the sky
  is drawn at two device pixels to one, not three, to make it cheaper; I do
  not know that it is cheap enough.
- **By what the page uses it needs iOS 16.4 or later.** Worked out from the
  features, not tried.
- **On a phone a notice that has stood down cannot be read again.** What it
  said that lasts is on the identity plate. The idea for bringing it back is
  in `docs/IDEAS.md`.
- **On a phone, chat is not shown while the ticket or the range's bar is
  up**, because they stand where it does.
- **The Yard is not a phone screen.** It opens, slides and closes. Placing
  a fitting by touch has not been designed or tried.
- **Chat cannot be written on a phone.** The composer opens on Enter. Lines
  from others are shown.
- **Flight held upright is a notice, not a layout.** With the phone's
  rotation lock on, the notice is all there is; it says so.
- **Turning the helm off on a phone leaves nothing to fly with.** Settings
  allows it, because a tablet with a keyboard may want it. The way back is
  a reload, which comes up at the title, where Settings is. The scripted
  session does exactly that.
- **The first screens of the Bourse show two notes in a row** to a new
  captain, the Bourse's and then the Register's. That is how it has always
  been; on a phone each covers most of the glass until it is noted.
- **A world on the home screen is not the world in the browser.** An iPhone
  keeps them apart.
- **A refusal that was cleared by nothing can come back.** A board, scoop or
  mark that the server refuses is kept by the flight session until the hull
  is lost, and shows again whenever no newer notice is up. That was so
  before this work, on every glass, and is not changed by it; on a phone it
  now stands down like any other notice.
