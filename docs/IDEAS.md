# Ideas

Parked ideas that are outside `docs/SPEC.md`. Nothing here gets built without a
scope decision from the owner; the spec as written comes first. Ideas that would
add a faction, an institution, a currency or a tonal register are not parked —
they are out, because section 19 fixes those.

Each entry says what it is, why it is tempting, and what it would cost.

---

## Economy and the Bourse

**Underwriters' Hall prices risk per captain.** The insurer currently charges a
flat premium baked into the hull cost. It could rate on your actual loss history
and the security of the regions you fly in, so the Marque feels expensive in the
wallet rather than in a tooltip. Fits the setting exactly: the insurer is a
listed company that would obviously do this.
*Cost: a rating table and a premium recalculation on each build. Small.*

**Bottomry loans.** Borrow against a hull for a voyage, repay on return, lose
nothing but the hull if you are written off. The word is already in the spec's
port-name bank, and it is the period-accurate financing instrument for exactly
this game.
*Cost: medium. A loan ledger, a default path, and care that it cannot be used
to launder marks past invariant 4.*

**Published company accounts.** A periodic statement per listed company, in the
Gazette's voice, itemising the earning events the exchange already tracks. Pure
presentation over data that exists, and very much the setting's register.
*Cost: small. Mostly writing.*

---

## World and content

**Demurrage.** Ports charge by the hour for a berth held too long. A small sink
that rewards decisiveness and is named for a port already in the bank.
*Cost: small, but it risks punishing a player who walks away mid-session.
Would need a generous free window.*

**Salvage rights as paper.** A wreck is not just cargo: the right to salvage it
could be a document, issued by the Prize Court and tradeable between captains.
Leans hard into "paper is power".
*Cost: medium. Needs the wreck persistence below, plus a transfer path.*

**Wrecks that persist.** A written-off ship leaves a scannable hulk for a while,
with a chance of salvage. Reinforces that violence here is an insurance event
with a paper trail.
*Cost: small on top of M2's debris work, but it needs a scanning verb.*

**Consignments drawn from the berth.** A commission's goods are conjured when
it is taken and vanish when it is delivered, as settlement always made them
vanish. Taking them out of the posting berth's stock and putting them into the
destination's would make a captain on the Factor's work part of the Reach's
freight, and a berth that is short would post work to be supplied.
*Cost: small to medium. A berth with nothing on the shelf could post nothing,
and a destination at capacity would have to refuse or overflow.*

**Passengers take up room.** Assessors, crew and yard hands are carried for
nothing: no hold, no bunk. A passenger commodity that cannot be bought or sold
would make "cargo that complains" literal.
*Cost: medium. Cargo is keyed by commodity everywhere; a second kind of thing
in a hold touches the Staple, boarding, canisters and the hold readout.*

**The starter on the books.** The first purchase a captain can make is a whole
hull at about 35,000 marks, because the starter is a catalogue draught and
cannot be refitted: one more cargo bay is quoted as a new hull. Entering it on
the captain's books as a hull of their own would let a first evening buy a
bay for about 1,600. Its gift value would have to be kept out of insurance
claims and refit refunds, or stripping it or losing it mints marks.
*Cost: medium, and all of it in the exploits.*

**A world that settles before it opens.** A new world's stockpiles open
leaning and freight spends the first hours evening them out, which shows on
the Bourse as an opening spike in whoever makes the goods being moved
(Reprisal Ordnance nearly doubled in the first hour of an idle world and came
back). Running the economy for a day before the first captain arrives would
open it at rest.
*Cost: small.*

---

## Ships and combat

**Arriving with way on.** A hull comes out of a lane at rest. Carrying some of
its speed in along the heading would suit the lane's picture.
*Cost: small. The captain's row has no velocity; it would ride the join.*

**A camera that widens for a fight.** Engagements now happen at 250 to 580
units and the glass shows 640 across at rest. Easing the zoom out while a
hostile is within reach would keep both hulls in frame.
*Cost: small.*

**A patrol at every berth.** Patrols stand over a system's first berth only.
A second berth ten thousand units off is never scanned, so the monopoly rule
catches only the captain who does not know that.
*Cost: small in code; a balance question for smuggling.*

**Freighters that carry what a berth made.** A company freighter's consignment
is conjured when it spawns. Debiting it from the producing berth would close
the last fountain: sinking freighters in the Marque is cargo from nowhere.
*Cost: small to medium.*

**Module wear.** Modules degrade with use and need servicing, not only repair
after damage. Would make the Yard a routine stop rather than an emergency one.
*Cost: medium. Risks feeling like a chore; would need to be cheap and batched.*

**Draught versioning.** Keep a history per draught so a captain can diff and roll
back a refit.
*Cost: small, once draughts are stored.*

---

## Social

**A fleet's common purse.** Fleets could hold a shared account with per-member
draw limits, for groups saving toward a Capital Charter.
*Cost: medium, and it needs care to stay inside invariant 4.*

**Commissions posted between captains.** Post a haul, another captain fills it,
the Factor escrows the payment. A real player-to-player economy that does not
need both online.
*Cost: medium-large. Escrow, expiry and abuse handling.*

---

## Tooling

**Colyseus Vite plugin for development.** Would give hot module replacement for
room code instead of a process restart. Rejected for the foundation because it
would make the dev topology differ from production (see `docs/DESIGN.md`), but
it could be a dev-only option later if server restarts become annoying.
*Cost: small, with a config risk.*

**A replay recorder.** The input stream is already deterministic and buffered,
so recording inputs plus a seed would replay a whole session — useful for bug
reports and for capturing combat footage for the art-direction review.
*Cost: small, and it would pay for itself in debugging.*

## Hulls pass through each other

Two ships at the same point occupy the same space: there is no hull-to-hull
collision, so a close fight can draw one ship inside another. The spec does not
ask for collision and adding it is a real decision, not an oversight — it
changes how a fight is flown, makes the Unlettered's closing passes dangerous
to them, and needs a resolution rule that two clients predicting the same
contact can agree on.

If it is ever built: resolve it in `stepFlight` from the module grid both
sides already derive, as an impulse rather than a hard stop, and keep the
damage proportional to closing speed so a drift into a berth is not fatal.
Seen while looking at the M3 captures, where a capture that closed to 30 units
drew its mark overlapping its own hull.

## Ship systems the catalogue wants but the model cannot express

Found while authoring the forty-four-module catalogue for M5. Each of these is
a stat a module could plausibly sell that nothing in the simulation reads, so
no module claims it and no description hints at it. None is in the spec; they
are parked here rather than built.

- **A bridge with a stat of its own.** Mass, hit points and draw are all a
  bridge contributes, so a better bridge can only be tougher, lighter or
  smaller. Sensor range, target locks, a shorter jump spool or crew stations
  would each give the type something to trade.
- **Damage reduction on armour.** Armour is currently hit points per cell per
  tonne, which makes it a hull section with different ratios. "Plate stops a
  round a hull section would not" is unsayable.
- **Range falloff, and damage types.** Damage is flat from muzzle to maximum
  range, and a round does not distinguish shields from structure. A long gun
  is therefore strictly better at reach, held back only by rate of fire, hull
  length and price.
- **Fractional ammunition.** `ammoPerShot` is a positive integer, so no rack
  can be gentler on the magazine than one unit per shot.
- **Blended shield delay.** `deriveStats` takes the maximum delay over all
  generators, so pairing a short-delay generator with a large one throws the
  short delay away. That is defensible — the slowest system gates the rest —
  but it is invisible on the grid, and the editor's shield panel is the place
  it would have to be said.

## The single-player build, taken further

Found while building it (2026-11-29). None of these was asked for. The build
is a testing tool, and each of these would make it more than that.

- **Two captains in one browser.** The server could run in a SharedWorker
  instead of a dedicated one, so that two tabs join the same world as two
  captains. That would make the things that take two (trades between
  captains, convoys, shared commissions) testable without a server. It needs
  a way for each tab to hold a different captain, which the storage names do
  not allow today, and SharedWorker is missing from Chrome on Android.
- **Bots for company.** The bot client speaks the real protocol, and the link
  to the worker carries it. A few bots joined through that link would give a
  single-player world traffic that trades and fights like captains do. They
  would have to be bundled for the browser, which the bot tool is not.
- **The world as a file.** The world is already the bytes of a SQLite
  database. A button to download it and one to load one back would let a
  tester keep a world, hand it to someone else, or send in the exact state
  that shows a bug. It would also be a backup, which the browser's storage is
  not.
- **A clock that catches up.** The single-player world stops when the tab is
  closed, where the real one keeps trading overnight. The world service
  already takes elapsed time, so on opening it could be stepped through the
  hours it was closed. Whether a tester wants to come back to a changed market
  is a design question, which is why this is here and not built.
- **Offline, installed.** With a service worker caching the files, the
  single-player build would open with no connection at all and could be
  installed as an app. Nothing in it needs a network once it has loaded.

---

## On a phone

Parked from the touch pass of 2026-11-29. The owner asked for flight by
touch and a phone layout of the instruments; these are what that did not
include.

**A stick that steers the course.** The on-screen stick points the bow, and
the hull keeps whatever way she has on, as with the keys. The alternative
burns along whatever separates her velocity from the one the stick asks
for, the way the berth's helm already does, so "push where you want to go"
is the whole of flying. It would make travel on a phone much easier and
fights odder, because the bow would stop following the thumb.
*Cost: small to build, since `arriveAt` is most of it. The real cost is
two flight models: a phone captain and a keyboard captain would not be
flying the same hull.*

**Press a bearing to make for it.** The chevrons round the hull already name
each berth. Pressed, one could set the helm for that berth, where Berth
only ever means the nearest.
*Cost: small. The labels are 11px and would need a larger reach than they
have a look.*

**The Yard for thumbs.** The editor on a phone is the desktop's three
columns slid under the glass. A version made for one would pick a fitting
from a drawer and place it with a press, with the survey and the bill on a
second sheet.
*Cost: large. It is the most pointer-bound screen in the game.*

**The last notice, again.** On a phone a notice is along the top and
stands down once there has been time to read it, where a larger glass keeps
it up until something clears it. What it said that lasts is on the identity
plate, but the sentence itself is gone. A press on the identity plate could
bring the last one back for another reading.
*Cost: small. The words and their count are already carried to the HUD.*

**Chat without a keyboard.** Lines can be read on a phone and not written:
the composer opens on Enter. A button for it is small; a composer that
shares a sideways phone with its own keyboard is not.
*Cost: small for the button, medium to make it pleasant.*

**Flight held upright.** The sky over the helm instead of between the
thumbs. Plenty of phone games are played this way.
*Cost: medium. A third arrangement of every instrument, and a narrower sky.*

**The single-player build offline.** With a service worker the published
site would open with no connection at all: everything it needs is already
static, and the world is already kept on the device.
*Cost: small, plus the care any cache needs so an old build is not served
for ever.*
