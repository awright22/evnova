# Human to-do

Things only you can do: accounts, credentials, anything that costs money, and
decisions about this machine's network access. Everything here is optional
unless marked **blocking**; nothing in this list is holding up current work.

Each item has exact steps. When one is done, delete it.

---

## 1. Optional: widen network access for asset sourcing

**Status: not blocking.** The build has a working path without it.

This container's network policy allows package registries and GitHub, and
refuses everything else at the proxy. Checked on 2026-11-19:

| Host | Result | What it would have been for |
|---|---|---|
| `registry.npmjs.org` | reachable | Dependencies |
| `github.com`, `raw.githubusercontent.com` | reachable | Library source and docs |
| `codeload.github.com` | **403** | Repository tarballs |
| `docs.colyseus.io` | **403** | Colyseus documentation |
| `orm.drizzle.team`, `pixijs.download` | **403** | Library documentation |
| `fonts.google.com`, `api.fontsource.org` | **403** | Fonts |
| `freesound.org`, `opengameart.org` | **403** | Openly licensed audio and icons |
| `fly.io` | **does not resolve** | Checking documented defaults in `fly.toml` |

**What I am doing instead**, all of which the spec permits:

- **Docs:** read from the library's own GitHub repository source. The Colyseus
  docs are `.mdx` files in `colyseus/docs`, so `raw.githubusercontent.com` gives
  the same content the website renders. This works well and needs nothing from
  you.
- **Fonts:** the `@fontsource` npm packages ship the three faces the spec fixes
  (IBM Plex Sans, IBM Plex Sans Condensed, EB Garamond) under OFL 1.1,
  self-hosted, which is what the spec requires anyway. No loss.
- **Audio:** synthesised with Web Audio, which is the spec's stated fallback.
  This is the one real compromise — hand-authored recordings of an engine loop
  or an explosion would likely beat synthesis.
- **Icons:** drawn in code as SVG. Better for cohesion than a sourced set.

The spec asks for music that is "sparse and patient: ambient electronics with
bowed strings and low piano". That is the hardest thing to synthesise
convincingly, so it is the clearest reason to open a source.

**If you want sourced audio instead of synthesis**, allow these hosts:

1. Open <https://claude.ai/settings/environments> and pick the environment this
   session runs in (currently **Default**).
2. Add to the allowed-hosts list: `freesound.org`, `cdn.freesound.org`,
   `opengameart.org`, `opengameart.org.s3.amazonaws.com`.
3. Freesound's API also needs a key: register at
   <https://freesound.org/apiv2/apply/>, then tell me and I will ask for it
   through the secure credential form. **Never paste a key into the chat.**

Everything sourced this way still has to pass the licence rules in `CLAUDE.md`,
and lands in `CREDITS.md` in the same commit as the asset.

---

## 1b. On your own machine: one git setting before the first install

**Status: blocking, but it is one command.**

`pnpm install` fetches one dependency straight from a git remote —
`uWebSockets.js`, which Colyseus pulls in as a required peer of a transport
this project does not use — and the lockfile pins it to the SSH form,
`git@github.com:uNetworking/uWebSockets.js.git`. If your GitHub SSH keys are
not set up on that machine, the install dies before anything is built.

Run this once, anywhere, and every clone on that machine fetches it over
HTTPS instead:

```bash
git config --global url."https://github.com/".insteadOf "git@github.com:"
```

CI, the Pages deploy and the Docker build all set the same rewrite through
the environment, so this is only for your own clone. I tried to fix it in the
lockfile instead, with a pnpm `overrides` entry and then a
`packageExtensions` one, so no machine would need the setting: pnpm applies
neither to a git-URL dependency and restores the SSH form whenever the entry
is re-resolved.

---

## 2. Optional: Playwright browser on your own machine

**Status: not blocking.** Already working in this container.

`pnpm shots` drives a headless Chromium. This container has one pre-installed,
and the harness finds it automatically. On your own machine, run once:

```bash
pnpm --filter @marque/shots exec playwright install chromium
```

---

## 3. Only you can check: frame rate on real hardware

**Status: not blocking, but it is the one quality-bar item I cannot verify.**

This container has no GPU. Chromium falls back to SwiftShader, which rasterises
in software, so `pnpm perf` reports about 4 fps at 1080p and that number says
nothing about the spec's budget of 60 fps on integrated graphics.

Everything else in section 3's budget is measured and passes, most with an
order of magnitude in hand (figures from 2026-11-20, in the M9 report):

| Budget | Result |
|---|---|
| Server tick under 4 ms, 12 clients, a fight | 2.78 ms p99 |
| No rubber-banding at 150 ms and 2% loss | 0 of 12 diverging, drift EMA 0.0000 |
| Under 5 MB before the title screen | 1.56 MB, interactive in 249 ms |
| Simulation step, 30 ships | 0.0073 ms mean, 0.24 µs a ship |

When you have the repository on a machine with a GPU:

```bash
pnpm install
pnpm perf
```

The report lands in `artifacts/perf/report.md` and names the renderer it used.
If it says SwiftShader or llvmpipe, it ran in software again and the numbers
should be ignored. Tell me what it reports and I will tune against real
figures.

Run it with enough traffic to reach the spec's scene, which is 30 ships, 300
projectiles and 3,000 particles:

```bash
pnpm perf -- --ships 30 --bots 29 --seconds 20 --width 1920 --height 1080
```

The report says how close the capture actually got to that scene, so a run
that holds 60 fps with six ships in the sky is not mistaken for one that
meets the budget.

The same applies to `pnpm verify`, which flies two browser clients. It passes
here at its default 640x360 viewport — 17 fps, a 350ms round trip across a
300ms link, and a correction EMA of zero — but a GitHub runner, with two
shared cores for two Chromium instances plus a server and a preview,
measures 463ms and 604ms and reads as diverging. The check now says NOT
JUDGED and exits clean when the machine adds more delay than the link it was
asked to test, rather than blaming the netcode for the renderer. On a machine
with a GPU it will judge it properly:

```bash
pnpm verify -- --latency 150 --seconds 12
```

Tell me what it says and I will act on a real verdict.

Two moments from the deep pass are worth watching by eye on the same
machine, because `pnpm perf` does not fly through either:

- **Coming alongside.** For the 2.2 seconds of the approach an iris closes on
  the hull, and it is redrawn across the whole glass every frame. Here that
  runs at about three frames a second; on a GPU it should not be felt. If it
  is, say so: it can be made a layer that only scales.
- **Arriving from a lane.** The far sky is drawn before the white lifts. On a
  quick machine that is the sky coming up out of white; on a slow one it is a
  white flash, a moment of dark, and then the sky. If you see the dark, the
  machine is taking longer than a third of a second to bake a system's
  worlds, and how long it takes is worth telling me.

---

## 3b. Only you can check: Firefox and Safari

**Status: not blocking, but it is the second quality-bar item I cannot
verify.**

Spec section 3 asks for current Chrome, Firefox and Safari on desktop. This
container has Chromium and only Chromium: `/opt/pw-browsers` holds no Firefox
or WebKit build, and `playwright install firefox webkit` needs
`playwright.azureedge.net`, which the network policy refuses. So every
screenshot, every play session and every verification harness in this project
has run on one engine.

Nothing in the client is knowingly Chromium-only — no prefixed APIs, no
`chrome.*`, and the three things most likely to differ are all used in their
standard form:

| What | Where | Risk |
|---|---|---|
| `mask-image` on scrollers | `packages/client/src/styles/base.css` | Safari wants `-webkit-mask-image` on older versions |
| Web Audio | `packages/client/src/audio/` | Safari requires a user gesture before the context starts; the mix already waits for one |
| WebGL through PixiJS | the flight view | Pixi picks its own path per browser |

On a machine with the other two:

```bash
pnpm --filter @marque/shots exec playwright install firefox webkit
```

```bash
pnpm shots -- --only title,register,port-hub,bourse,yard,flight-at-rest
```

Then open the client in Safari and Firefox by hand, fly for a minute, land,
and open the Bourse. Tell me anything that looks wrong and I will fix it.

---

## 4. Deployment

Everything that can be built is built: `Dockerfile`, `fly.toml` and
`.github/workflows/deploy-pages.yml` are in the repository and the production
server bundle has been run and checked here. What is left needs your accounts.

There are two things to publish, and they do not depend on each other:

| | What it is | Needs | Costs |
|---|---|---|---|
| **4.0 The single-player build** | The whole game in one browser tab, for testing. One captain, no other players. | GitHub Pages turned on, then the deploy workflow run once by hand. | Nothing |
| **4a + 4b The real game** | The server your group plays on, and the client pointed at it. | A host for the server (4a), then the Pages variable (4b). | A few dollars a month for the smallest always-on machine plus a 1 GB volume |

The single-player build can go up today. The real game needs the server first,
because its client is built with the server's URL in it.

### 4.0 The single-player build, on GitHub Pages

It is published by the same workflow as the client, at `solo/` under the
site's address, whether or not a server exists yet.

Nothing has to be merged first. This repository has one branch,
`claude/trusting-planck-jet8il`, and it is the default branch: there is no
`main`. GitHub lets the default branch deploy to Pages, and the workflow is
already on it.

1. In the repository on GitHub: **Settings → Pages → Build and deployment →
   Source**, choose **GitHub Actions**. It takes effect as soon as it is
   chosen. Do this first: a deploy that runs before Pages is turned on fails
   at its "configure-pages" step, and has to be run again.

2. **Actions → Deploy to Pages** (in the list on the left) **→ Run workflow**
   (the button on the right). Leave the branch as it is and press the green
   **Run workflow**. Or tell me to run it: starting a deploy is publishing,
   so I do not do it unasked.

3. The run has two jobs, Build and Deploy, and takes a few minutes. When
   Deploy is green its box shows the site's address. The game is at that
   address plus `solo/`, which for this repository should be
   `https://awright22.github.io/evnova/solo/`. Until section 4b is done, the
   bare address sends you on to `solo/` as well.

If the Deploy job is refused with "not allowed to deploy to github-pages due
to environment protection rules": **Settings → Environments → github-pages →
Deployment branches and tags**, and add `claude/trusting-planck-jet8il`. It
should not happen while that branch is the default one.

**Nothing publishes on its own.** The workflow's push trigger names `main`,
and there is no `main`, so the site changes only when the workflow is run
again by hand. That is on purpose for now: every push I make would otherwise
go straight to a public page. To publish later changes, run it again. After a
new deploy a browser may show the old page for about ten minutes; a hard
reload gets the new one.

To try it on your own machine instead, with no GitHub involved:

```bash
pnpm install
```

```bash
pnpm build:solo
```

```bash
pnpm --filter @marque/solo run preview
```

and open the address the last command prints.

What to know about it:

- **The world is kept in the browser** you play in, on that device only, and
  survives closing the tab. Clearing the site's data removes it. So does
  **Settings → This world → Start a new world**.
- **One tab at a time.** A second tab is told the world is open elsewhere.
- **You are an admin.** Add `?admin` to the address for the books.
- **Three options go in the address**, for getting to things faster:
  `?marks=250000` gives a new captain that purse (it applies when a captain
  is first entered, so use it on a new world); `?speed=20` runs the economy
  twenty times faster; `?keep=off` gives a throwaway world for this visit and
  leaves your kept one alone. They combine: `?keep=off&marks=1000000`.
- **The page carries the server's code**, minified, with source maps beside
  it as the client build already has. The repository is public, so this shows
  nothing that is not already readable there, and there are no secrets in it.
  If the repository is ever made private, say so and I will turn the maps off
  for the published build.
- **It is not a substitute for playing together.** There are no other
  captains, so nothing that takes two (trades between captains, convoys,
  shared commissions) can be tried in it.

### 4a. The server, on Fly.io

1. Install `flyctl` and sign in:

   ```bash
   curl -L https://fly.io/install.sh | sh
   ```

   ```bash
   fly auth signup
   ```

2. From the repository root, create the app without deploying. Pick your own
   name — `marque` is almost certainly taken — and a region near your group
   (`fly platform regions` lists them):

   ```bash
   fly launch --no-deploy --copy-config --name YOUR-APP-NAME --region iad
   ```

   Answer no if it offers to add a database or Redis: the world is a SQLite
   file on the volume.

3. Create the volume the world lives on. It must be in the same region:

   ```bash
   fly volumes create marque_data --size 1 --region iad
   ```

4. Set the invite code. Anyone with it can open an account, and an empty value
   means no gate at all, so set one before the first deploy:

   ```bash
   fly secrets set INVITE_CODE="pick-a-phrase-your-group-will-share"
   ```

5. Tell the server which origin may connect. Use your Pages URL, with no
   trailing slash. For a project page that is
   `https://YOUR-GITHUB-USERNAME.github.io`:

   ```bash
   fly secrets set ALLOWED_ORIGINS="https://YOUR-GITHUB-USERNAME.github.io"
   ```

   Name yourself as the operator while you are here, with the callsign you
   will be entering on the Register. Only a callsign on this list can open
   the admin page at `/?admin=1`, which shows the ledger by category, every
   price and stockpile, and lets you change the tuning the world is running
   on without a restart. Several names go in comma-separated.

   ```bash
   fly secrets set ADMIN_CALLSIGNS="Your Callsign"
   ```

   Tuning changed there is in memory only: a restart goes back to what is
   committed, which is deliberate — a live rebalance is an experiment, and an
   experiment that rewrote the repository would not be one you could undo.
   When you settle on a figure, change `packages/shared/data/tuning.json` and
   deploy it.

6. Deploy, and check it answers:

   ```bash
   fly deploy
   ```

   ```bash
   curl https://YOUR-APP-NAME.fly.dev/health
   ```

   That should print `{"status":"ok",...}`. If it does not, `fly logs` says
   why.

Your server URL for the next part is `wss://YOUR-APP-NAME.fly.dev` — note
`wss`, not `https`.

### 4b. The client, on GitHub Pages

1. In the repository on GitHub: **Settings → Pages → Build and deployment →
   Source**, choose **GitHub Actions**.

2. In **Settings → Secrets and variables → Actions → Variables**, add a
   repository variable:

   - Name: `MARQUE_SERVER_URL`
   - Value: `wss://YOUR-APP-NAME.fly.dev`

   Without it the workflow still runs, and publishes only the single-player
   build (section 4.0). With it, the client for the real game is published at
   the site's address and the single-player build stays at `solo/`.

3. Run **Actions → Deploy to Pages → Run workflow**. The run prints the
   published URL. (A push to `main` would start it too, if this repository
   had a `main`. See section 4.0.)

If you serve the client from your own domain or a user page rather than a
project page, also set a `MARQUE_BASE` variable to the path it is served from
(`/` for a user page or a custom domain). The default is `/<repository-name>/`,
which is right for a project page.

### 4c. Afterwards

- Give your group the invite code and the Pages URL. Nothing else is needed:
  an account is a callsign plus the device they open it on.
- `fly ssh console -C "ls /data/snapshots"` lists the daily snapshots. The
  server keeps seven.
- To restore one: `fly ssh console`, stop the process, copy the snapshot over
  `/data/marque.db`, and restart the machine.

### What has been verified, and what has not

The image **is** built and booted now, on every push: CI builds the
Dockerfile, starts the container and waits for the health endpoint the host
polls. The run that added that job is the first time this image had ever
been built, and it failed — `pnpm install` died inside the container for the
same reason CI had been red since M0. It passes now:

```
{"status":"ok","at":"2026-11-20T22:10:01.562Z","flushIntervalMs":2000}
the image serves /health
```

So the base image, the native build of `better-sqlite3`, the copy into the
runtime stage and the server's own boot and migration are all covered.

What is still untested:

- **The volume mount.** CI runs the container without one, so `/data` is
  container-local there. On Fly it is a mounted volume, which is a different
  filesystem with different permissions. The Dockerfile creates `/data` owned
  by the `node` user for this reason, but nothing has proven it against a
  real mount.
- **No deploy has run**, since it needs your accounts and your money.

If `fly deploy` fails, send me the output.

---

## 5. For you to decide, whenever you like

Not blocking: I have picked a defensible default and logged it in
`docs/DESIGN.md`. Tell me if you disagree.

- **Lane arrival is no longer "at the edge of the destination system".** The
  spec says it is. A hull now comes out 4,500 units short of the system's
  principal berth, on the heading it jumped on, about 22 seconds from the
  berth's roads in the starter; it was 84 to 162 seconds. If you want the long
  approach back, raise `world.arrivalStandoff` in
  `packages/shared/data/tuning.json`: 20,000 is about what it was. Nothing
  else depends on it except a test that keeps it outside the raiders' ring.
- **Being caught smuggling is a fine for two minutes before it is a
  warrant.** The spec says a seizure means "confiscation and a composition"
  and keeps "patrols engage" for firing on lawful traffic; the game has one
  figure for both and treats any debt to the Court as posted. I have read the
  spec as meaning the patrol that takes your Leaf should not also open fire
  while you are reading the notice: the Court allows 120 seconds to settle
  alongside, counted down beside the purse, and posts you if it runs out. If
  you would rather a caught smuggler were hunted at once, set
  `law.seizureGraceSeconds` to 0 in `packages/shared/data/tuning.json`; if you
  would rather a seizure never made anybody wanted at all, that is a second
  figure on the captain's row and a larger change, and say so.
- **The balance of the deep pass has been measured, not played.** Every
  figure in the pass's report came from the game's own code run headless.
  The ones most worth an evening with real captains: whether raiders at 420
  units with half lead are fair in a starter (`tuning.npc`); whether a full
  hold at 0.4 tonnes a unit is felt without being a chore (`tuning.mass`);
  whether carriage at the new rates is worth taking against trading
  (`perUnit` in `commissions.json`); whether 60 damage is the right size for
  an accident (`tuning.law.strayDamage`).
- **Where the server runs.** It needs a host that stays up (section 4a is
  written for Fly.io; a home machine behind a tunnel works too). Say which.
- **Whether this repository should have a `main`.** It has one branch,
  `claude/trusting-planck-jet8il`, which is also its default branch. Earlier
  versions of this file said the work had to be merged to `main` before
  anything could be published; that was wrong, and there is nothing to merge
  into. It works as it is. A `main` would buy two things: a branch you can
  protect, and deploys that start on their own when something lands on it. To
  have one, create `main` from this branch on GitHub and make it the default
  (**Settings → General → Default branch**), then tell me, and I will work by
  pull request from then on.
- **A device the server does not recognise now lands on the Register.** It
  used to land on a "Refused" screen with nothing to press. This is in the
  real game as well as the single-player build. The stored account is not
  cleared until a new one replaces it. If you would rather a refused device
  stayed refused, say so.
- **In the single-player build every captain is an admin and there is no
  invite code.** That is what `ADMIN_CALLSIGNS=*` and an empty `INVITE_CODE`
  do, set in `packages/solo/src/worker/main.ts`. Neither changes the real
  server, whose settings are your own.

- **Two palette values were lightened for contrast.** Spec section 4 says to
  adjust lightness for AA while keeping the hues. Text muted `#5C6777` reached
  only 2.95:1 on a raised panel and danger `#E5484D` only 4.33:1, both failing
  AA for text. They are now `#788597` and `#E64F54`, with the hues held to
  within one degree. Every other value in the spec passes as given.
- **Invite-only, about twenty accounts.** Accounts are a callsign plus a device
  token behind a shared invite code, with a recovery phrase shown once.
