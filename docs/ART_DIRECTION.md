# Art direction

**Direction: working spacecraft.** Industrial and instrument-like. The interface
reads as avionics and shipping manifests; the ships read as machines somebody
maintains. Information density is a feature.

The setting is *Marque*: paper is power. Ledgers, share certificates, court
rulings and letters of marque matter more than guns. The interface is the
instrument panel of a working hull, and the documents it displays are the
instruments of the institutions that own everything.

Palette and typefaces are **fixed by spec section 4**. The hues below are the
spec's. Where a value failed AA contrast as text, lightness was raised and the
hue held; each such change is logged in the table. Tokens here are mirrored as
CSS custom properties in `packages/client/src/styles/tokens.css`. Never
hard-code a colour or a duration in a component.

---

## 1. Colour

A deep, desaturated navy-charcoal base. **Amber is the one signal colour** for
the player and for interactive elements. Cool white carries data. Red is danger
and loss. Green is gain.

### Base and text

| Token | Value | Spec value | Use |
|---|---|---|---|
| `--void` | `#070A10` | as specified | Space itself; the backdrop behind every screen |
| `--panel` | `#0E131B` | as specified | Panel background |
| `--raised` | `#161D28` | as specified | Raised panel, table header, active row |
| `--rule` | `#273244` | as specified | 1px rules and panel borders |
| `--text-primary` | `#DDE3EC` | as specified | Headings, primary data |
| `--text-secondary` | `#8D98A9` | as specified | Body copy, descriptions |
| `--text-muted` | `#788597` | **raised from `#5C6777`** | Labels, units, annotation |

`#5C6777` reaches only 2.95:1 on a raised panel, which fails AA for text. It is
lightened to `#788597` (4.51:1 on raised, 5.28:1 on void) with the hue held at
215° and saturation unchanged.

### Signal

| Token | Value | Spec value | Use |
|---|---|---|---|
| `--amber` | `#F2A33A` | as specified | Player ship, focus ring, primary action, interactive |
| `--danger` | `#E64F54` | **raised from `#E5484D`** | Hostiles, posted status, alerts, market loss |
| `--gain` | `#62C462` | as specified | Market gain |

`#E5484D` reaches 4.33:1 on a raised panel. It is lightened to `#E64F54`
(4.52:1) with hue held at 358°. Danger and loss share one red, as the spec
specifies: a falling price and an incoming missile are both bad news, and the
game does not need two vocabularies for it.

Derived shades, for fills and de-emphasis only — never for text:

| Token | Value | Use |
|---|---|---|
| `--amber-bright` | `#FFBE63` | Hover, engine core, bloom source |
| `--amber-dim` | `#A06A1E` | Available-but-inactive, chart axis emphasis |
| `--amber-wash` | `rgb(242 163 58 / 12%)` | Selected row, active tab |
| `--danger-dim` | `#8E2E32` | Damaged-module overlay, depleted bar track |
| `--danger-wash` | `rgb(230 79 84 / 14%)` | Alert banner, negative candle body |
| `--gain-wash` | `rgb(98 196 98 / 14%)` | Positive candle body, positive row |
| `--hover` | `#1D2838` | Row and control hover |
| `--active` | `#243141` | Pressed |
| `--inset` | `#05080D` | Wells: fields, grids, charts |
| `--rule-strong` | `#3A4961` | Section divisions, table head rules |
| `--rule-faint` | `#1A2230` | Interior grid lines in dense tables |
| `--text-disabled` | `#4E5A6B` | Disabled controls (never carries meaning alone) |
| `--text-on-amber` | `#140E03` | Text on an amber fill |

### Status

| Token | Value | Use |
|---|---|---|
| `--shield` | `#5E9FD4` | Shield bars and impact ripples |
| `--hull` | `#C3CCD6` | Structure bars |
| `--caution` | `#D9A441` | Non-critical warnings |

### Livery

One colour per chartered company, used on hull bands, seals and port chrome.
The Unlettered carry no markings at all, which is how you recognise them.

| Company | Token | Value |
|---|---|---|
| Kessler & Daughters | `--livery-kessler` | `#E9E2D0` ivory |
| The Thirty | `--livery-thirty` | `#3A6FD8` cobalt |
| The Reprisal Company | `--livery-reprisal` | `#2FA596` verdigris |
| The Unlettered | `--livery-unlettered` | `#4A525E` bare gunmetal, no markings |

Cobalt reaches 3.58:1 on a raised panel: enough for a hull band, a seal or a
3px livery stripe, not enough for text. Livery colours never set type.

### Region nebulae

Always dark and low in saturation, so they never compete with the signal
colours. One hue per region: a screenshot says where you are.

| Region | Token | Value |
|---|---|---|
| The Home Roads | `--nebula-home-roads` | `#5E86B8` |
| The Concessions | `--nebula-concessions` | `#96586C` |
| The Marque | `--nebula-marque` | `#2F7F76` |

### Colour-vision-safe option

A settings toggle that replaces the gain/loss pair with blue `#5AA9D6` for gain
and orange `#D8853A` for loss, adds a direction glyph to every colour-coded
market cell, and switches hostile markers from colour alone to a filled triangle
against the player's hollow diamond. Colour never carries meaning by itself.

---

## 2. Type

Three roles, all self-hosted from `@fontsource` packages, all OFL 1.1. Licences
confirmed at the registry on 2026-11-19 and recorded in `CREDITS.md`.

| Role | Face | Package |
|---|---|---|
| Interface text and data | **IBM Plex Sans** | `@fontsource/ibm-plex-sans` |
| Headings, labels, ship names | **IBM Plex Sans Condensed** | `@fontsource/ibm-plex-sans-condensed` |
| In-world documents only | **EB Garamond** | `@fontsource/eb-garamond` |

EB Garamond is reserved for in-world paper: the Gazette, commissions, charters,
court notices, share certificates. It never appears in chrome, controls or
instrument readouts. Seeing a serif means you are reading a document somebody
issued.

Tabular figures are mandatory on anything numeric: `font-variant-numeric:
tabular-nums`. A price column that reflows as digits change is a bug. IBM Plex
Sans carries tabular figures; EB Garamond's are used only in document body text,
where columns do not align.

### Scale

Sizes in px / line-height in px. 8px grid, dense by intent.

| Token | Face | Size/Leading | Weight | Treatment |
|---|---|---|---|---|
| `--type-display` | Plex Condensed | 32/36 | 600 | Title, port name |
| `--type-h1` | Plex Condensed | 24/28 | 600 | Screen heading |
| `--type-h2` | Plex Condensed | 19/24 | 600 | Panel heading |
| `--type-h3` | Plex Condensed | 16/20 | 600 | uppercase, `0.06em` |
| `--type-body` | Plex Sans | 14/20 | 400 | Descriptions, prose |
| `--type-body-sm` | Plex Sans | 13/18 | 400 | Dense tables, tooltips |
| `--type-label` | Plex Condensed | 12/16 | 500 | uppercase, `0.08em`, muted |
| `--type-data` | Plex Sans | 14/20 | 500 | tabular, primary |
| `--type-data-lg` | Plex Sans | 20/24 | 600 | tabular, headline figures |
| `--type-micro` | Plex Condensed | 11/14 | 500 | uppercase, `0.1em`, units and stamps |
| `--type-doc` | EB Garamond | 16/26 | 400 | In-world document body |
| `--type-doc-head` | EB Garamond | 21/28 | 600 | Document title, issuer line |

Interface scale multiplies every size by 0.875, 1, 1.125 or 1.25, rounded to the
nearest whole pixel.

---

## 3. Space and shape

**Spacing.** An 8px grid with 4px and 12px as permitted half-steps:
`--space-0-5: 4px`, `--space-1: 8px`, `--space-1-5: 12px`, `--space-2: 16px`,
`--space-3: 24px`, `--space-4: 32px`, `--space-6: 48px`, `--space-8: 64px`.

**Panels.** Squared, with a small chamfer cut from the corners — an actual
diagonal cut via `clip-path`, never a border radius. At 6px the cut was
invisible in capture; `--chamfer-lg` is `10px` and `--chamfer-sm` is `4px`.
Border width is 1px throughout.

**Elevation.** No soft drop shadows. Depth is the surface ramp plus a 1px
lighter top edge. The only shadow in the game is the hard 1px offset behind the
focus ring.

**Controls.** Minimum 28px tall, 24px in dense tables. Rectangular with
`--chamfer-sm`. Every interactive element has hover, focus, pressed and disabled
states; focus is a 2px amber ring at 1px offset, on keyboard focus only.

**Framing.** In flight the HUD is a cockpit overlay: readouts anchored to the
screen edges, nothing floating in the middle. Landed, every screen is the ship's
terminal connected to the port, with one persistent header carrying port name,
marks, Propellant and standing.

**Icons.** One set, drawn in code as 16px and 24px SVG on a 2px stroke grid,
square caps, no filled glyphs except status dots. Emoji are never icons.

### The helm on the glass

Where a device is worked with a finger the helm is drawn on the screen
(`hud/touch.css`). It is the one part of the interface sized for thumbs, and
it keeps the rest of these rules.

- **Where.** The stick is the lower left of the glass, the buttons held in a
  fight are the lower right, and what is asked for once (a berth, the chart,
  the lane, a boarding) is a row along the bottom edge between them. Nothing
  that is only read stands in a bottom corner while the helm is drawn.
- **The stick.** Round, because it is a dial, as the scope is: a well, a 1px
  rim, four ticks, a dashed ring where turning ends and burning begins, and a
  40px knob. It rests at 60% opacity in the corner and comes up under the
  thumb wherever the thumb lands in its part of the glass. What it says is
  measured from where the thumb landed, so a thumb at rest says nothing; it
  is drawn with all of it on the glass, which in a corner is not quite under
  the thumb. It is the only round control in the game.
- **Buttons.** Squared with `--chamfer-sm`, labelled with one word in the
  condensed face, uppercase: Guns, Racks, Brake, Mark, Berth, Chart, Spool,
  Board. Never an icon alone. At least 44px on the short side; Guns and Brake
  are 72 by 60. Each keeps its seat when a neighbour is absent, so the guns
  are where they were on the last hull.
- **Only what can be used.** A hull with no racks has no Racks button. Spool
  is drawn once a course is plotted, Board while something adrift is
  alongside.
- **Amber means now.** A button is filled `--amber` when pressing it at this
  moment does the thing the captain is waiting to do: Berth inside the roads
  and slow enough, Spool with a course plotted. The stick's rim and knob go
  `--amber` while it is out where the engine is asked for. A held button is
  outlined `--amber`. Nothing else on the helm is amber.
- **Elsewhere.** With the helm on the glass every `.button` is at least 36px
  tall, eight more than for a pointer. Not the 44 a control standing alone is
  given: these stand in rows, and at that height a berth is three screens
  long on a phone.

### A small glass

A screen under 520 CSS pixels on either side is a phone, and is laid out as
one (`data-glass="small"` on the root).

- **In flight** the instruments are two columns' worth along the top edge,
  closed up: plates are solid `--panel`, cut at 6px, and carry no label that
  repeats what its figure already says. The world is drawn smaller, 0.43 of
  full size on a 343px glass, so there is sky to fly by. The travel line
  keeps to the width between the stick and the guns.
- **A notice** stands along the top, solid, and does not stay: it is up for
  as long as it takes to read (70ms a character, never under four seconds or
  over eighteen) and then fades in 160ms. A short one stands between the
  plates and the scope. One of 140 characters or more is set across to the
  edge of the glass. Whatever it stands over is not drawn while it is up:
  the ticket, the range's bar, what is being said, and under a long one the
  scope. What a notice said that lasts is already on the identity plate.
- **The travel line is solid** on a small glass, as the plates are. A
  bearing's label can lie under it.
- **What is said in chat** goes in the strip along the top between the
  plates and the scope: the last two things said, whole, and nothing of what
  came before them. It is not shown while the ticket or the range's bar has
  that strip.
- **Alongside**, a screen that does not fit scrolls, and the control that
  leaves it never scrolls away: it is pinned to the foot or stands in a
  gutter of its own. Panels lose their outer margin and keep their rules,
  and the ground behind a counter or the chart is solid `--void`: through a
  veil, at a margin eight pixels wide, the berth behind showed as slivers of
  words along the panel's edges.
- **Type does not shrink.** The sizes in section 2 are the sizes on a phone.
  What gives is space and repetition, not legibility. A field's text is at
  least 16px on a device pointed at with a finger, because a phone's browser
  zooms the page in on anything smaller and does not zoom back.
- **Held upright**, a berth and its counters are one column. The flight view
  is not laid out upright; it asks to be turned.

### Seals

Every company and institution has a seal: procedurally drawn, geometric and
heraldic, struck rather than illustrated. One construction system so they read
as a set:

- A circular rim, 1.5px, in the issuer's livery colour.
- An inner geometric device on a 6-point radial grid — lozenge, chevron, bar,
  ring — unique per issuer and derived from a seed on the issuer's id, so the
  same institution always strikes the same mark.
- A letter-less centre. No glyphs, no monograms, no text inside the rim.
- At document size the rim carries the issuer's name in `--type-micro` set on a
  circular path, in the livery colour at 70% alpha.

Seals appear on port chrome, hull decals and documents. Ships also carry a
livery band along the hull and a registry number in `--type-micro`.

### Documents

In-world paper renders as a dark panel — `--panel`, 1px `--rule-strong` border,
no texture — with EB Garamond body text at `--type-doc`, the issuer's seal in
the top-right, and a rule under the heading. Never parchment, never a paper
texture, never a cream background. The paper is dark because it is on a screen
on a ship.

### The stamp

Confirming a purchase, a build, a trade or a commission **stamps the document**.
This is the game's signature interaction and gets the most care of anything in
the interface.

The sequence, 260ms total:

1. **Press** (0–70ms) — the stamp control depresses 2px and darkens to
   `--active`; the document shifts 1px down. `--ease-exit`.
2. **Strike** (70–120ms) — the seal impression appears at 108% scale and 0
   alpha, settling to 100% and full alpha over 50ms on `--ease-emphasis`. A 1px
   amber rim flashes for one frame at the impression's edge.
3. **Settle** (120–200ms) — the document rises back 1px; the impression's edge
   softens by 1px as the ink spreads. A faint debossed shadow, 1px, appears
   under the impression.
4. **Rest** (200–260ms) — the confirmed row or line fades from `--amber-wash` to
   its resting surface.

Audio: a low thud on the strike frame, with 12ms of paper-and-mechanism noise
ahead of it, on the interface bus. Under reduced motion the press and the 1px
document shift are dropped; the impression still appears, as a 120ms fade, and
the thud still plays. The stamp is never skipped: it is the confirmation.

---

## 4. Motion

| Token | Duration | Use |
|---|---|---|
| `--motion-instant` | 80ms | Hover, focus |
| `--motion-quick` | 120ms | Button press, chip toggle, tooltip |
| `--motion-base` | 160ms | Panel open, row expand, tab change |
| `--motion-slow` | 200ms | Screen transition, modal |

| Token | Curve | Use |
|---|---|---|
| `--ease-standard` | `cubic-bezier(0.2, 0, 0.2, 1)` | Most transitions |
| `--ease-exit` | `cubic-bezier(0.4, 0, 1, 1)` | Leaving the screen |
| `--ease-emphasis` | `cubic-bezier(0.2, 0, 0, 1)` | Arriving content, the stamp strike |

Nothing appears or disappears without a transition. Screens cross-fade with a
4px vertical offset; panels wipe open from their header edge.

**Reduced motion.** No camera shake, no screen offset, no scaling entrances, no
parallax response. Opacity fades remain at `--motion-instant`. Gameplay motion —
ships, projectiles — is never reduced.

---

## 5. Space, ships and effects

### Backdrop

`--void` with, back to front:

1. **Nebula, far** — a fragment shader's fBm (five octaves, domain-warped,
   periodic so it tiles) run once into a 1024px texture in the region hue and
   tiled at 0.03 parallax. Never a linear gradient, and never run per frame.
2. **Nebula, near** — the same, a second field at 0.09 parallax, with dark
   lanes cut through it so the sky has depth rather than a wash.
3. **Stars, three depths** — soft points, the nearest with a faint cross
   flare, at 0.08, 0.18 and 0.35 parallax.
4. **Motes** — 48 points near the camera that draw out into short streaks
   along the hull's velocity: what says the hull is moving when there is
   nothing else on the glass. Still under reduced motion.

The system's star tints all scene lighting and casts a directional rim on every
hull from the star's actual position.

### Ships

The module grid is the ship's mechanics, not its look. A blueprint's cells are
its hitbox, its mass and the thing module damage lands on; none of that shows.
What a captain sees is a sculpted, lit hull from above, the way a pre-rendered
model reads, and someone who has never opened the Loft should not be able to
tell it was laid out on squares.

**Skin.** The blueprint's occupancy becomes a mask, the mask becomes a
smoothed distance field, and the outline is a level set of that field — never
the cell edges. Stair-steps become a chamfer on each outer corner and a
fairing in each inner one, so a run of single steps reads as one raked line.
A cell that sticks out on its own becomes a pod on a short neck. The drawn
hull may stand a little proud of its cells; hits still resolve on the grid.

**Depth.** Height comes from the distance field: a bevelled edge, a slope up
to a deck, and a spine along the long axis. The surface normal is the gradient
of that height, which on the hull is the distance gradient. Fittings stand on
top of it — barrels, turret housings, container bulges, nacelles — and carry
their own height, so they cast short shadows on the hull and sit in a ring of
occlusion where they meet it.

**Shape by role.**

| Fitting | Drawn as |
|---|---|
| Bow | The forward end tapers: heavier chamfers on every forward-facing corner |
| Engine | A nacelle ending in a bell nozzle that stands proud of the stern, hot throat |
| Thruster | A small jet set into the hull side, not a tile |
| Gun | A barrel on a mount, laid along the hull and out past the bow |
| Turret | A round housing on top of the hull with its barrel forward |
| Missile rack | A launcher box with its tube mouths forward |
| Beam, mining rig | An emitter housing ending in a lens |
| Point defense | A low dome with a stub barrel |
| Cargo | Raised container bulges with ribbed ends |
| Bridge | Glazing on the forward face, lit from inside |
| Reactor, tank, shield, hull, armour | Not drawn as themselves: vents, hatches and conduits on the plating |
| Wedge, nose, fin | Whole cells to the simulation; to the eye, a raked corner, a prow, a swept blade |

**Light.** Each hull is lit from its system's star, wherever the star actually
is relative to that hull and whichever way the hull is turned, with the star's
tint. A cool rim lifts the edges turned away from the star off the void, and
a warm rim catches the edges turned toward it. Seams and recesses darken.
Panel lines follow the hull's contours — offset outlines of the skin and
breaks across them — and never the cell grid. Glazing and nozzle throats are
the only things that light themselves.

The bake is once per blueprint and produces the hull's material, not a lit
picture: colour, height and normal, occlusion, and which pixels are metal,
paint, glass or glow. The light is applied as the hull is drawn, because a
picture lit once would carry its highlight round with it as the ship turned.

**Paint.** The hull is neutral metal, plate by plate a shade lighter or darker.
Livery is bands across the hull, stripes along it and the seal — about a fifth
of the surface, never a flood. Captains' hulls take their two paint colours
— chosen at a Yard from the yards' twelve paints, which are kept clear of the
charters' liveries so a free captain is never taken for a company hull — and
a registry number. The first colour goes on the bands, the second on the
stripe and the stencil. Company freighters take their charter's livery and
seal; the Prize Court's patrols take the Court's seal on registry white. The
Unlettered carry no markings at all, on darker gunmetal, which is how you
recognise them.

**The grid shows in two places.** The Loft, which is where it belongs, and a
faint overlay on a targeted or damaged hull, so a captain can read which
module took the hit. Damage otherwise draws over the hull — scorch at 50%
module health, a blown panel and venting at 0% — without re-rendering it.

**Working numbers.** Baked at 64 texture pixels a cell, mipmapped, so a hull
is sharp at the camera's closest zoom (54 screen pixels a cell). Section: a
chine 0.12 cells wide and high, a side rising 0.24 over 0.62, a crown of 0.3
toward the keel. Light 38° above the plane; ambient is a little of the
region's nebula over a dark neutral; the cool rim is the nebula's hue.
Livery is sized to 20% of the bare hull. The Unlettered's gunmetal is the
metal multiplied by (0.62, 0.66, 0.72). Judge a change on the hull sheet
(`/?hulls=sheet&zoom=1` and `&zoom=3`, captured by `pnpm shots` as
`hulls-1x` and `hulls-3x`), never from the code.

### Effect recipes

Every particle is a textured sprite from one atlas drawn in code (soft glow,
spark, three smoke puffs, ring, four debris chunks, flame, two scorches,
canister, shield crescent), additive for light and normal for smoke and
debris, from a pool of 3,000. Graphics quality thins the counts and never
changes what happens.

**Engine plume.** One flame to a nozzle: an envelope in `--amber`, a hot core
inside it toward white at 62% of its length, and a glow at the throat that
never quite goes out. Length `18 + 46 × throttle`, with a 12Hz flutter of 6%
and a slower breath of 3%. Additive, drawn under the hull so the nozzle
overlaps it.

**Rounds.** A glint at the head and a short streak behind it in the weapon's
colour. A missile leaves a hot point cooling into a thread of smoke. The
first frame a round is seen, a muzzle flash where it left: a glow and one
fast spark along the bearing, with a puff of smoke for a heavy gun.

**Shield hit.** Nothing is drawn while a shield is merely up. Struck, a
crescent flares across the stretch facing the round and a faint shell shows
round the rest, falling away over 260ms, with a glow at the contact and a few
sparks thrown *along* the shield, not out from it: the round did not get
through. All `--shield`.

**Hull hit.** A white flash, sparks fanned along the surface normal, a wisp of
smoke. The module that took it keeps a scorch for as long as it is hurt,
darker and wider the worse it is, with an ember under it when it is nearly
gone; a hull with a module out vents smoke from it as it flies.

**Explosion, by stages.** Flash (white, 1.6× hull radius) → fireball
(`--amber-bright` cooling through an ember orange to a dark cinder, then
smoke) → sparks → tumbling debris that keeps the wreck's momentum → a thin
shockwave ring → smoke. Scale durations by `0.8 + 0.4 × hullSize`. **Fire
cools to ember, never to `--danger`:** that red is a signal and means a
hostile, and a fireball in it read as pink.

**Beam.** A line from the muzzle along the mount's bearing for as long as the
trigger is down. A core of 1.9px at full level in the weapon's colour mixed
toward white, over three surround passes of 8px/6%, 4.5px/11% and 2.6px/28% —
drawn, not blurred, because a blur pass per beam costs a render target. Energy
runs along it as a ±9% wander in width and ±27% in alpha, travelling at about
one length a second. Where it lands, two brighter discs. It rises over
`--motion-instant` on `--ease-emphasis` and falls over `--motion-quick` on
`--ease-exit`, in alpha and width only: **the length is never animated**, since
a growing line reads as a round travelling, which is the one thing a beam must
not look like. Colour follows allegiance and adds red for a hostile, unlike a
round — a round is on screen for a tenth of a second, and a beam held on you is
the most important thing in the view. Under reduced motion the wander freezes
and the standing shape remains.

**Point-defense intercept.** Where a round is shot down: an 80ms flash and five
radial sparks at 0.35–0.8px over 80–120ms, in `--shield`. Blue because blue
already means "something stopped it", and because it must never be mistaken for
damage landing — it is shorter, smaller and radial where a hull hit is fanned
along a normal, and **it never shakes the camera**, since a shake is precisely
what says the hull took it.

**Hyperjump.** Four beats.
*Spool* (4s, the server's own progress): an amber ring closes on the hull from
3.4× to 1.2× its size with sixteen ticks turning round it faster as it goes,
and thirty streaks fall inward from every side. The camera leans in 7%.
Another captain's spool shows the ring only.
*Release* (the last tenth): the whole view stretches along the heading and
goes to `--text-primary`, instruments and all.
*The lane* (at least 700ms, however fast the link): the hull steady in the
middle on the heading it jumped on, the sky drawn out into lines along that
heading in three depths, tinted toward the nebula of the region ahead, with
the destination named where the spool's bar stood. Under reduced motion it
is one still frame.
*Arrival*: the far sky comes up out of the same white over 320ms. The cover
is held shut until the scene has drawn a frame with the hull in it, so it
never lifts onto an empty sky; the white is a layer over a dark one and
stands 350ms before it goes, so a machine that is still baking the far
system's worlds waits in the dark. The same holds off a berth and onto the
link: the iris and the dark wait for the sky too. With motion held back there
is no white anywhere in the sequence, only fades from `--void`.
Seen from outside, a lane taking or releasing a hull is a hard white point, a
ring opening off it and light drawn out along the heading, in white and
`--shield`: never amber, which is something the captain themselves is doing.

**Landing and launch.** Taken alongside (2.2s): the camera leans in 30%, the
hull is drawn going down onto its berth's world — eased across to the middle
of it and to about half size — and an iris closes on it to `--void`. Off a
berth, an iris opens from the hull and the hull is drawn coming up off the
world over 900ms. Other hulls do the same, fading into the world as they go
down. Each berth's **roads** are a hairline ring of 96 dashes at the landing
range, `--rule` until the captain's hull is inside them and `--amber` then.

**Bearings.** A chevron for each berth, the marked hull and anybody sailing in
convoy, on a ring round the hull (33% of the glass wide, 26% high, clear of
every corner panel), only while its subject is out of sight, with a name and
a two-figure range. `--text-muted` for a berth and `--text-secondary` for the
nearest, `--amber` for a mark, `--danger` for a hostile mark, `--amber-dim`
for a convoy. Two that would be printed on the same ground are stepped a row
apart, the nearer keeping its place. None are hung on the range, which stands
twenty thousand units from any berth on purpose.

**A composition allowed time.** Where the posted chip stands beside the
purse, in `--amber` and not `--danger`: "Composition", the sum, and "posted
in" with the time left as a clock, counting down by the second. It is the
only clock in the game a captain races, and it turns into the posted chip
when it runs out.

### Camera

Smooth follow, 120ms time constant. Velocity look-ahead of `velocity × 0.35s`,
clamped to 220px. Zoom eases 1.0 at rest → 0.82 at top speed, and leans in 7%
through a spool and 30% through a landing. Impact shake peaks at 6px decaying
over 220ms. Shake and lean are both off under reduced motion.

### Worlds, rocks and port vistas

**Worlds.** Each berth stands on a world of one of five kinds, set in data with
how much of its night side is lit and whether a habitat ring circles it:
*terra* (seas, coasts, relief shaded from the terrain's own gradient, cloud),
*arid* (strata and dune fields), *ice* (fracture lines), *gas* (banded, with
storms) and *moon* (cratered, airless). One fragment shader over 3D noise on
the sphere, lit from the system's star where it actually lies, with an
atmosphere at the limb where there is one and town lights on the dark side
where the berth is inhabited. The axis is leaned 55–80° toward the viewer: a
world seen from above its orbital plane would be seen pole-on, with a gas
giant's bands as rings round a centre. Run once into a texture when a system
opens and drawn as a sprite. A berth's world is the same on every client and
after every restart: everything about it comes from its data and a seed on
its id.

**Rocks.** The same approach at their own scale: an irregular lit body with
facets and craters, ore-dark or ice-pale by what it holds, dulling and
shrinking as it is worked.

**Port vista.** The berth's own world from close above, through the same
shader looking at a stretch of its limb, under its region's sky, with the
terminator across it. The gantry and the star's glare are drawn over it.

**The title.** The Bourse's world in the Home Roads with a convoy under burn
crossing in front of it, drawn by the flight view's own shaders in three
layers (sky, world, convoy) that drift at different rates. The doors do not
wait for it, and it holds still under reduced motion.

Never a photograph, anywhere.

---

## 6. Audio

Web Audio throughout, with positional panning and distance falloff. Every file
is loudness-normalised to **-23 LUFS** with a -1 dBTP ceiling.

**Buses.** master → {music, effects, interface}, each with its own volume
setting. Music ducks 6 dB under alerts over 120ms, recovering over 400ms.

**Engine.** A loop whose playback rate follows throttle 0.82 → 1.18 and whose
gain follows it 0.15 → 0.7, both smoothed over 80ms.

**Distance model.** Inverse falloff, reference 400 units, max 6000, rolloff 1.1.
Stereo pan from the camera-relative x offset, clamped to ±0.85.

**Music.** Sparse and patient: ambient electronics with bowed strings and low
piano. One bed per region, plus a combat layer crossfading in over 1.5s when a
hostile is within 2500 units and out over 4s once clear. No orchestral bombast
and no sea shanties.

A bed is four layers, generated rather than looped so it never arrives at the
same bar twice:

- **Drone.** Four detuned sawtooths on the root, the fifth and the octave,
  through a lowpass breathing on a 23-second LFO. Continuous, and most of what
  a captain hears.
- **Bowed strings.** A sawtooth pair six to seven cents apart through a
  bandpass, two seconds of attack, five to nine seconds long, one note at a
  time from the region's scale, two or three octaves above the drone. They do
  not resolve.
- **Low piano.** A sine fundamental with two quiet partials and a filtered
  noise hammer, struck an octave above the drone, rarely, and never in a
  rhythm.
- **Combat layer.** A minor second held against the root, a low pulse at 76
  beats a minute, and the drone's own filter opened to 2.2× its cutoff. No
  drum kit: a fight reads as pressure, not as percussion arriving.

| Region | Root | Scale | Cutoff | A bow every | A strike every |
|---|---|---|---|---|---|
| The Home Roads | A1, 55 Hz | minor with a major sixth | 460 Hz | 9–17s | 11–26s |
| The Concessions | G1, 49 Hz | Dorian | 380 Hz | 10–20s | 14–32s |
| The Marque | F1, 44 Hz | Phrygian | 300 Hz | 13–26s | 18–44s |

The Home Roads are settled and solvent and get the warmest of the three; the
Concessions are contested and arithmetical, with open fifths and nothing warm
in them; the Marque is darker, and its strings are further apart because there
is less out there. Arriving somewhere glides the drone and the filter over
four seconds rather than cutting: a region is a change of character, not a
change of track.

Audio sources are not reachable from the build environment (see
`docs/HUMAN_TODO.md`), so sounds are synthesised in Web Audio, which the spec
permits. That leaves nothing to loudness-normalise, so the measurement the
spec asks for is the other two: `packages/client/src/audio/log.test.ts` reads
the feedback table out of this document and fails if a row has no sound
mapped, and `pnpm audio` drives a scripted session in a real browser and logs
what the client actually played to `artifacts/audio.json`.

---

## 7. Feedback table

Every player action and world event, with its response in each channel. A blank
cell is unfinished work. Minimum two channels per row.

| Event | Visual | Audio | Motion |
|---|---|---|---|
| Thrust | Plume extends, engine glow blooms | Engine loop rate and gain rise | Camera zooms toward 0.82, look-ahead extends |
| Turn | Pale jets from each thruster, out of the side it pushes away from, for as long as the helm is over | Short thruster hiss, panned to the jet | The hull itself coming round |
| Fire gun | Muzzle flash where the round left, a glint and a streak in flight | Dry mechanical report | A restrained kick of the camera per volley |
| Fire turret | Barrel swings to lead, muzzle flash | Softer report, slight pitch variance | Turret rotation eased over 120ms |
| Fire missile | Rack door, launch bloom, thick trail | Rail clunk then a receding roar | 3px launch shove, rack count decrements |
| Hit dealt | Impact spark on the target, damage ticks | Confirming thud, pitched by damage | Crosshair pips flare outward 120ms |
| Hold a beam | Line from the muzzle, energy running along it, brighter where it lands | Continuous hum, gaining a rasp while it is on something | Rises over `--motion-instant`, falls over `--motion-quick`; length never animates |
| Cut into rock | The same line, ending on a rock; the rock dulls and shrinks as it goes | The held hum with its rasp open, as on any hull | Hold ring round the rock being worked |
| Point defense intercepts | 80ms `--shield` flash and five small radial sparks where the round was | Short dry snap, quieter than a gun | No shake: a shake says the hull took it |
| Hit taken on shields | A crescent flares across the stretch struck and falls away; sparks thrown along it | Resonant shield ring | 2px shake, shield bar pulses |
| Hit taken on hull | Sparks, white flash, a scorch on the module that took it that darkens as it worsens | Dull structural bang | 5px shake, hull bar pulses `--danger` |
| Module disabled | Its scorch at its darkest with an ember under it; it vents smoke as the hull flies | Power-down whine, warning chirp | Smoke trails off astern |
| Ship written off | Full staged explosion, debris, canisters | Layered boom by hull size, debris patter | 6px shake, 180ms slow-motion dip |
| Target acquired | Bracket snaps on, range and bars appear | Soft two-tone lock | Bracket scales 1.3 → 1.0 over 120ms |
| Jump spool | Amber ring closing on the hull, ticks turning round it, streaks falling inward; the bar and the destination's name | Rising harmonic spool, 4s | Ring closes and turns faster; camera leans in 7% |
| Jump | The view stretches along the heading into white; then the lane: the hull steady, the sky in lines, the destination named | Spool releases into a deep whump | Stretch over the spool's last tenth; lines run aft for at least 700ms |
| Arrival | The far sky comes up out of white, on the heading jumped on, the principal berth ahead. The cover is held until the sky behind it has been drawn; the white is a layer of its own that stands a third of a second and goes, so a machine still drawing the sky waits in the dark and not in glare | Arrival chime, ambience crossfades | 320ms fade, from white or from the dark, never onto an empty sky |
| Land | The hull drawn going down onto its berth's world; an iris closes on it; the berth, with its world behind it | Docking clamps, hull creak, ambience shift | Camera leans in 30% over the 2.2s approach |
| Launch | An iris opens from the hull, drawn coming up off the world | Clamps release, engine spins up | 420ms iris, 900ms lift |
| Make for a berth | "Making for", the berth and its range where the travel prompt stands; the roads light when she is inside them | Engine and thrusters, exactly as when flown by hand | The hull flies itself in and comes about in time; any helm key takes it back |
| Buy at the Staple | **The stamp** on the order; marks tick down | Paper, mechanism, low thud | Stamp sequence, 260ms; counter rolls |
| Sell at the Staple | **The stamp** on the order; marks tick up | Paper, mechanism, low thud | Stamp sequence; hold indicator shrinks |
| Insufficient funds | Marks readout flashes `--danger`, field outlines | Flat error buzz, no thud | Stamp control shakes 3px twice, 160ms |
| Order filled at the Bourse | Ticket collapses to a filled row; Gazette line | Crisp fill click | Row slides into the ledger, 160ms |
| Dividend received | Marks tick up; portfolio row shows a `+` badge | Soft three-note chime | Badge fades in 200ms, then out |
| Commission accepted | **The stamp** on the commission; objective docks | Paper, mechanism, low thud | Stamp sequence; objective slides in |
| Commission complete | Objective ticks; payment itemised, less the fee | Resolving two-note chime | Objective lifts out, marks roll |
| Chat message | Line appears in the overlay, tab marks unread | Quiet tick, interface bus | Line fades up 4px over 120ms |
| Player enters system | A lane's flash where they came out of it; radar contact; a bearing if they sail in convoy | Distant beacon ping | White point, ring and light drawn out astern, 460ms |
| A hold seized by a patrol | The notice in full on the glass, ruled in amber: what was taken, whose it was to carry, what the Court has entered and how long it allows. The composition and the time left in `--amber` where the posted chip would stand | Flat refusal buzz and no alert: nothing is hunting her yet | The clock counts down by the second and, unpaid, runs out into the posted chip |
| Posted by the Prize Court | Status chip turns `--danger`; composition shown | Low two-tone alert; music ducks | Chip wipes in from the HUD edge, 160ms |
| Cutting rock | Held beam on the rock, dust at the cut, rock wears | Low grinding hum, held | Rock shrinks and dulls as it is worked |
| Hold filled while cutting | The line says the bays are full; the beam runs on | The rig's hum, unchanged | Notice fades up 120ms |
| Boarding a prize | Prompt names the hull; lots listed as they come across | Hatch, boots, a crate landing, interface bus | Prompt wipes out, 160ms; cargo bar grows |
| Standing order left | Order enters the book below, marked waiting | **The stamp**: paper, mechanism, thud | Stamp sequence; row slides into the book |
| Standing order filled | Row shows what filled and what is still wanted | Crisp fill click | Figures roll; the row settles from the wash |
| Short sold | Position carried against the captain; margin line appears | **The stamp** | Stamp sequence; margin line fades up 120ms |
| Position closed out by the Bourse | Notice naming the listing and what it cost | Low two-tone alert, no thud | Row flashes `--danger` once, 200ms |
| Taken out on the range | Banner across the top; nothing is real | Nothing: the range makes no ceremony | Banner fades up 160ms |
| Taken apart on the range | The wreck, and the range's own line under the banner: who did it, and that she is handed back sound. No panel from the Hall: nothing was lost and nothing is being settled | The explosion, as anywhere | She is back at the centre in 2.5s, sound, with what is up against her stood off afresh |
| A claim settled | Panel with what the Hall paid and what went with her | Paper, a single low tone | Panel rises 160ms; figures roll |
| Push the on-screen stick | The stick comes up under the thumb at full strength; rim and knob go `--amber` past the burn line | Thruster hiss as she comes round, then the engine, exactly as from the keys | The knob follows the thumb; past the rim the whole stick follows it |
| Hold an on-screen button | The button darkens to `--active` and is outlined `--amber` for as long as it is held | What it does: the guns, the racks, the engine braking. No interface tick | None of its own |
| Press an on-screen button | The button darkens for the press; the travel line or the mark's plate says what happened | What it does: the lock tone, the spool, the clamps, the boarding. No interface tick | None of its own |
| Hover any control | Surface lifts to `--hover`, 1px edge brightens | Very quiet hover tick | 80ms fade |
| Press any control | Surface holds `--hover`; focus ring stays | A tick with a note under it, quieter than the stamp | 80ms hold |
| Confirm a destructive action | Dialog stating the consequence plainly | Lower, heavier confirm | 160ms modal rise |

---

## 8. Looks to avoid

Named so they do not get reintroduced as improvements. Add to this list by name
whenever an unintended look appears, then fix it.

**From the spec, never allowed:**

- Purple or indigo gradient backgrounds
- Cyan-on-black "hacker terminal" styling
- Glassmorphism blur panels
- Pill-shaped buttons
- Large rounded cards with soft drop shadows
- Emoji as icons
- Monospace type for labels or body text
- Default browser form controls or scrollbars
- Sprites from mixed sources with clashing styles
- Parchment or aged-paper textures
- Nautical or pirate props of any kind
- Skull motifs
- Ornate fantasy frames

**Also avoided in this project:**

- Ships that read as tile grids or floor plans. The grid is the ship's
  mechanics; a hull that shows its cells, steps along them or carries panel
  lines on them is a diagram of a ship, not a ship
- Hulls flooded with one livery colour. The hull is metal; paint is bands,
  stripes and the seal, about a fifth of the surface
- Decks that light the same from every side. A hull whose top is flat takes
  the star the same whichever way it lies; the section is a chine, a raked
  side and a crowned deck so the side turned to the star shows
- Engine nacelles drawn across the thrust axis, which read as tyres laid on
  the stern. A nacelle runs fore and aft, one to a bell
- Pods standing straight out from the hull like stalks. A pod is long along
  the flight axis, on a short pylon
- Panel seams as crazy paving. Seams near the edge follow the outline; on the
  deck they are frames and strakes square to the hull
- Containers laid one to a cell, or in lanes on the cell rows. Lanes are
  narrower than a cell and lengths never match one
- A prow that throws cells away. The rake never takes most of a cell and
  leaves alone a bow that is the hull's broadest part, so nothing that can be
  hit is drawn as empty space and nothing is left hanging off it
- Border radius above 0 anywhere; corners are chamfered or square
- Centre-floating HUD elements that obscure the flight view
- Neon glow on text; bloom belongs to engines, weapons and shields only
- Amber used decoratively, which dilutes it as the player's signal colour
- Livery colours setting type; they are for hull bands, seals and stripes
- EB Garamond anywhere outside an in-world document
- Sails, rigging, tricorns, compass roses, rope borders, wax-drip seals — the
  1600s are in the institutions, not the props
- A seal with a single device off the centre, which reads as an accident
  rather than as a die somebody cut. A device repeats two, three or six times
  on the grid, never once
- A seal struck small with its strokes scaled down with it: at thirty pixels a
  1.5px rim drawn in viewBox units is a quarter of a pixel and reads as a
  smudge. Strokes are in device pixels, whatever the size
- A seal whose device runs back to the middle. Three or six of them meet
  there, an inner ring goes round them, and the mark reads as a hub with
  spokes inside a rim: a ship's wheel, which is a prop and is already
  forbidden. The device sits between the inner ring and the rim, and the
  middle of a seal is empty
- An impression struck under the control beside it. A mark is on the paper,
  not behind it
- Animated gradients, shimmer or pulsing idle states on static elements
- A refusal left standing under a panel about something else. The flight
  view keeps the last refusal on screen, which is right while a captain is
  flying and wrong the moment something larger happens to them: the
  write-off capture photographed "The port declined that" sitting under
  "Written off at Parity". A state that takes over the screen clears the
  smaller notices it has made irrelevant
- Drop-shadowed text for contrast; fix the surface instead
- Icon-only buttons without a tooltip and an accessible label
- Tooltips that restate the visible label instead of explaining the value
- A block name another screen already owns. Every stylesheet in the client is
  global, so `chart`, `panel`, `card` and the like are one shared namespace. A
  collision does not fail loudly: the element silently takes the other
  screen's rules. It has happened twice, both times from the Bourse. Its
  ranking list called itself `register`, which the sign-up screen owns, and
  handed that screen `align-content: start` — so the Register sat at the top
  of the viewport with two thirds of the screen empty under it. There is a
  test for this now: `packages/client/src/styles/namespace.test.ts` fails
  with both file names. And its price chart called itself `chart`, which is
  the galaxy map's overlay — `position: absolute; inset: 0` with a 78% `--void`
  wash — so it left its column, drew itself over the figures, and hung a sheet
  over the whole panel that read as a colour problem. It cost a day. Name a
  block after its screen.
- A row action repeated down a list in amber. One amber button is the primary
  action of a screen; one per row is a column of amber, which is the same
  dilution as using it decoratively. Row actions are plain buttons, and the
  fill is kept for the single thing the screen is for.
- A note pinned to a corner that lands on the instruments. The ticket's card
  sat bottom left and went straight through speed, shield and hull — the
  three figures a captain is actually reading. A note goes where the screen
  is empty, and in flight that is below the link plate on the right.
- A note pinned to the top edge that covers the panel header of the thing it
  is explaining. The Staple's hint covered the word "the Staple". A note may
  cover rows, vista or empty sky, which come back when it is dismissed, and
  never a title or a control.
- A fixed-width panel holding a one-line empty state, which reads as a box
  with a sentence adrift in it. A panel sizes to what it holds.
- A board that draws the hull as a small patch in an empty field. The margin
  around a draught is somewhere to aim, not somewhere to finish.
- A sentence set in `.micro`. Uppercase at `--track-micro` over two lines
  turns an aside into a shout: "TO DEMURRAGE" is a sign over a door, and the
  line on a docket is prose. `.micro` is for labels and figures beside them;
  a sentence takes `--size-label` in sentence case.
- A selected state built only from `--amber-wash`. Twelve per cent over
  `--raised` is not a state: the Factor's two chain endings read as the same
  card in a capture, and the chosen one has to carry a full `--amber` rule
  and an inset bar as well as the wash. A selection that only a difference
  engine can see is not a selection.

**Found in captures and being fixed:**

- *The centred card in a void* — a single panel floating mid-screen against
  near-black, with no backdrop and no surrounding chrome. It is the default
  shape a web app falls into. Interface screens sit on the real star-and-nebula
  backdrop with terminal chrome around them, not in empty space. *(Seen in the
  first boot captures. Fixed when M1 lands the backdrop.)*
- *Timid chamfers* — at 6px the corner cut was invisible at normal viewing size,
  so panels read as plain rectangles and the shape language did not register.
  Raised to 10px, and judged from a capture rather than from the number.
  *(Fixed.)*
- *Sparse panels* — the first roster panel reserved a fixed minimum height and
  left half of it empty, which reads as an unfinished web layout rather than an
  instrument. Density is a feature: panels size to their content. *(Being fixed
  as real screens replace the scaffold.)*

- *Conversation over the instruments* — the chat overlay was anchored a fixed
  212px from the bottom and dropped to the view's padding when the composer
  opened, which put two lines of chat across the heading and structure
  readings. A captain flying must never have a gauge covered by something
  someone else typed. Anything anchored to that corner now clears
  `--hud-instruments-clear`, open or shut. *(Seen in the first chat capture.
  Fixed.)*
- *An empty detail panel* — the chart's right-hand column showed a system's
  name, a sentence and its berths, and then four-fifths of nothing. Density is
  a feature here too: it now carries the lanes out of the selected system, so
  a route can be read in one place. *(Seen in the first chart capture. Fixed.)*

- *Controls adrift of their row* — the Staple's Buy and Sell buttons sat
  outside the table's right edge, with each row's rule stopping short of them,
  because the cell holding them was given `display: flex` and left the table's
  layout. A control that acts on a row has to sit inside it. The flex belongs
  on a wrapper inside the cell. *(Seen in the first Staple capture. Fixed.)*

- *Posterised planets* — worlds drawn from a few flat bands of colour on a
  canvas, with a hard terminator. They read as clip art beside a lit hull.
  Worlds are shaded per pixel and baked. *(Deep pass. Fixed.)*

- *Flat-polygon rocks* — an asteroid as one filled outline. *(Deep pass.
  Fixed: a lit body, baked.)*

- *A permanent shield ring* — a circle round every shielded hull all the
  time, which read as a selection marker and hid the hull's own outline. A
  shield is drawn where and when it is struck. *(Deep pass. Fixed.)*

- *Primitive particles* — sparks as squares and explosions as flat circles.
  Every particle is a textured sprite. *(Deep pass. Fixed.)*

- *Fire in the danger colour* — a fireball cooling to `--danger` read as
  pink, and red means a hostile. Fire cools to ember and cinder. *(Deep pass.
  Fixed.)*

- *A clamped tile* — a tiling texture whose sampler was never told to repeat
  smears its edge pixels into streaks across the sky. A texture's style
  changed after it has been drawn into needs `style.update()`. *(Deep pass.
  Fixed.)*

- *Speed lines as rain* — too many motes, too long, at too high an alpha, fall
  across the glass like weather. Forty-eight, short and faint. *(Deep pass.
  Fixed.)*

- *A hull crowding a title* — the title's convoy drawn at flight scale times
  two filled the middle of the page and overlapped itself. Smaller than the
  world, and apart. *(Deep pass. Fixed.)*

- *An instrument on a blank sheet* — a notice headed "Refused" that was a
  dividend; a ticket's card and a chat box left standing on a whiteout. What
  is drawn over the sky is drawn over everything. *(Deep pass. Fixed.)*

- *A cover lifting onto nothing* — the white out of a lane faded from the
  moment the view was mounted, and the sky behind it was still being baked:
  on a slow machine the white went, an empty dark stood there, and the far
  system arrived all at once. A cover is held until what it covers has been
  drawn. *(Deep pass, from a recording. Fixed.)*

- *White held on the glass* — the first fix for that held the white instead,
  for as long as the sky took. A flash is a third of a second; anything that
  has to wait behind it waits in the dark. *(Deep pass. Fixed.)*

- *Two labels through each other* — two berths in a line from the hull share
  a bearing, and their names were printed on one spot. Labels that would
  share ground step a row apart, nearest in place. *(Deep pass. Fixed.)*

- *The real panel in the place where nothing is real* — a draught taken apart
  on the range raised the Hall's own panel, with a claim being read and a
  starter hull on its way, under a banner saying none of it was real. A place
  with its own rules says what happened in its own line. *(Deep pass.
  Fixed.)*

- *A plural's possessive with an s on it* — "Kessler & Daughters's". A name
  that ends in s takes the apostrophe alone. *(Deep pass. Fixed.)*

- *A way out pinned inside a cut panel* — the Yard's Close was fixed to the
  corner of the glass from inside a panel, and a panel's cut corners are a
  clip: the button was laid out in the corner and drawn nowhere. What is
  pinned to the glass is outside every panel. *(Touch pass, found by a tap
  that landed on nothing. Fixed.)*

- *A berth's buttons over a counter* — Chart, Settings and Launch, pinned in
  a gutter on a small glass, stood on top of the Staple's own Buy and Sell.
  A counter is drawn over the whole berth, its buttons included. *(Touch
  pass. Fixed.)*

- *A panel taller than the glass* — the chart grew to the height of the
  reading beside it and took Plot and Spool off the foot of a phone. A panel
  is the height it is given and what is in it scrolls. *(Touch pass. Fixed.)*

- *A label read through a plate* — a bearing's name passing under an
  instrument plate that lets a fifth of the sky through, and read as part of
  it. On a small glass the plates are solid. *(Touch pass. Fixed.)*

- *A label across the hull* — bearings hung toward the hull, to keep them out
  of the corners, ran over the hull itself. They hang outward on a ring drawn
  in. *(Touch pass. Fixed.)*

- *A figure broken across two lines* — "4 011 / 700" in a purse plate that
  had a fourth thing put in its row. A figure does not wrap; what does not
  fit beside it goes on a line of its own. *(Touch pass. Fixed.)*

- *The desktop's instruments on a phone* — every plate at full size on a
  glass a third the height, overlapping, with the ticket over the scope and
  the only control a key no phone has. *(Touch pass. Fixed.)*

- *Three things stacked where there is room for two* — a seizure's notice
  over the travel line over the helm's buttons, in a hundred and thirty
  pixels: the notice pushed the line down onto the buttons. On a small glass
  a notice goes to the top. *(Touch pass. Fixed.)*

- *A hull that jumps size between two views* — the lane drew the hull at the
  desktop's scale on a glass where the sky had just drawn it at under half
  that. What is carried from one view to the next keeps its size.
  *(Touch pass. Fixed.)*

- *Words drawn across words* — on a small glass the chat hung under the
  left plates, and with a mark's plate above it ran down over the travel
  line: one sentence set across another, neither readable. What is said goes
  along the top there. *(Touch pass. Fixed.)*

- *Half an instrument under the edge of a notice* — a notice set across the
  top of a small glass cut the scope in two and a line of its figures
  through the middle. A short notice stands beside the scope; a long one
  takes its place for as long as it is read. *(Touch pass. Fixed.)*

- *A notice left standing* — on a glass with room a notice stays until
  something clears it, which can be minutes, and covers nothing. Put where a
  small glass has to put it, the same notice sat over the ticket and the
  scope that long. It stands down once it has been read. *(Touch pass.
  Fixed.)*

- *The way out below the fold* — a berth's terminal ran 42 pixels past the
  bottom of a 900-pixel window, and the 42 pixels were Chart, Settings and
  Launch. Nothing scrolled. The control that leaves a screen is on the glass
  at every size; what gives is the list, which scrolls in its own panel and
  fades at its foot when there is more. *(Touch pass. Fixed.)*

*(Reviewed and extended after each screen is first captured.)*
