# NEXUS AI upgrade notes

This document records the v2 upgrade applied to the original single-page prototype, the v3 3D-map visual overhaul, the v4 distributed-architecture upgrade, the v5 physical-world/mission-AI upgrade, the v6 reusable drone-system extraction, the v6.1 performance/accessibility pass, the v6.2 scene-realism pass, the v6.3 street-and-block pass, the v6.19 AI-assistant pass, the v6.20 conversational-assistant pass, the v6.21 interface pass, the v6.21.1 dossier release, the v6.22 full-screen simulator, the v6.23 visual/motion polish, the v6.24 mission-dossier redesign with live 3D drones, the v6.24.1 header capsule fit and the v6.24.2 header capsule overflow fix. The app remains dependency-free at runtime: plain JavaScript, local fonts, a locally vendored Three.js r128 + GLTFLoader and one bundled CC BY 4.0 drone model.

The full engineering interpretation of the distributed work is in [`ARCHITECTURE.md`](ARCHITECTURE.md). The live simulator exposes its core state in the **Distributed architecture** strip below the metrics.

## v6.24.2 — header capsule overflow fix

Fixes the remaining "out of frame" header button at intermediate desktop widths.

- **Version pill removed from the header flow** — the small `v6.24.x · interactive`
  pill was the main source of overflow and could still appear just above the old
  breakpoint. The version is already shown in the hero eyebrow and footer, so
  the pill is now hidden at every width to leave reliable slack for different
  system font metrics.
- **Earlier nav collapse** — the full navigation now folds into the menu button
  below 1260 px (previously 1060 px), before the nav links plus **Launch
  simulator** CTA can exceed the capsule's inner width.
- **Tighter, safer spacing** — the capsule gap is 12 px, nav links use 10 px
  horizontal padding and the capsule reserves 18 px on the right, so the CTA
  stays well inside the rounded end at all widths from 390 px to 2560 px.

## v6.24.1 — header capsule fit

A small layout fix for the floating header on narrower desktops. No simulation
or content changed.

- **No more overflow** — the nav capsule could spill past its rounded edge at
  narrower desktop widths, pushing the **Launch simulator** button outside the
  capsule. The button now sits 16 px inside the capsule's right edge so it
  clearly clears the rounded end.
- **Comfortable slack** — the header gap and nav padding were trimmed slightly
  and the version pill is hidden below 1600 px, leaving enough room for
  different font metrics so the nav + CTA fit at every width from 390 px up.
- **Intermediate widths** — below 1200 px the brand tagline is hidden, and
  below 1060 px the links collapse into the existing menu button (instead of
  waiting until 900 px) so the capsule never clips or overflows.

## v6.24.0 — mission-dossier redesign, live 3D drone and storm lighting

A visual overhaul of the whole site rather than a palette swap. Simulation
logic, the drone-system API and the public run links are unchanged.

- **Floating glass capsule header** — the nav sits in a rounded frosted capsule
  that tightens its border on scroll, with the progress line tucked under it,
  pill nav links and a pill mobile menu.
- **Blueprint atmosphere and ghost numerals** — a fixed grid, corner aurora and
  vignette sit behind alternating diagonal-hatched section bands. Each section
  head carries an oversized outlined numeral that follows the CSS counter and
  inherits the section accent.
- **Bento cards and accent channels** — every section gets its own accent
  colour consumed by icons, eyebrows, hover glows and card top-rules. Process
  steps become a 3 + 3 + wide-strip bento, applications a 6-column bento, and
  storage, security, supervision, roadmap and prototype panels get glass
  surfaces, consistent radii and depth shadows.
- **Cinematic hero** — a horizon line with perspective floor grid, two timed
  lightning bolts and a live 3D drone stage with scan line, orbit rings and
  HUD callouts. The animated SVG mesh remains as a backdrop and no-WebGL
  fallback.
- **Realistic 3D drone model** — the procedural quadcopter is replaced by the
  locally bundled "Folding Camera Drone" GLB (CC BY 4.0, see
  `THIRD_PARTY_NOTICES.md`). One cached template is cloned for the hero and all
  simulator maps; the runtime dresses the PBR hull, adds emissive lamps,
  spinning rotor blur discs, status LEDs, red/green/white navigation lights and
  a blinking tail strobe, and preserves the procedural airframe as a fallback.
  The loader is the locally vendored Three.js r128 `GLTFLoader`.
- **Relighting and storm lightning** — deeper dusk sky gradient and environment
  cube, refogged scene, warm key + cool fill + cyan rim lights, an orange
  flicker point light on fire/hotspot features, per-situation exposure/background
  balance, and double-flicker lightning in rain situations: a jagged sky bolt
  redraws on every strike while the directional light, hemisphere light, fog
  and sky flash together. Hero bolts flash on a slow cadence. Reduced-motion
  and low-power modes suppress the storm flashes.
- **Full-screen simulator clean-up** — global scrollbars become thin rounded
  translucent pills; in full screen the side columns and stage hide their native
  scrollbars entirely, fade the lower edge as a scroll cue and reserve bottom
  padding so the last panel stays readable; the window-filling fallback hides
  the floating site header so it cannot cover the ops bar. The simulator shell
  gets a framed glass border and canvas vignette.
- **Motion and power** — all new animation respects `prefers-reduced-motion`
  and low-power mode (the hero drops to a static 1x frame and hides scan/bolt
  decoration); tests cover the new hooks, assets and attribution.

## v6.23.0 – visual polish and smoother motion

A design pass across the proposal page: fix the broken map labels, make the
navigation feel alive, and take weight off the scroll animations. No simulation
logic changed.

- **Map labels fixed** – the observation sub-labels (`confirmed 2s ago`,
  `source D04`, `relayed · 14s`, `last seen 46s ago`) were SVG `<small>`
  elements, which browsers do not position as text; they collapsed into one
  overlapping row at the bottom of the map. They are now proper `<text>`
  elements in faint mono type under each observation.
- **Sliding nav underline** – one gradient indicator glides between the active
  and hovered nav links instead of an underline popping on and off.
- **Smoother scrolling** – reveal animations no longer pin `will-change` on
  every block (less GPU memory on a 16,000 px page), use a softer ease-out
  curve with a shorter travel, and stagger at 45 ms.
- **Smooth mobile menu** – the menu now fades and slides in and out with
  visibility transitions instead of toggling `display: none`.
- **Hover polish** – the primary button gets a slow light sweep; the hero
  gradient drifts gently; content cards lift with a soft cyan glow.
- **Header transitions** – the scrolled header now animates its shadow along
  with the blurred background and hairline.

## v6.22.0 – full-screen simulator

The command center can now take over the whole monitor. Simulation logic and
public APIs are unchanged.

- **Full screen button** – the ops toolbar has a **Full screen** control that
  puts the live command center (`#ops`) into the browser's native full screen
  and fills the display edge to edge. The fleet and fault panels, outcomes,
  event log and metrics stay available and scroll inside their own columns.
- **Shift+F** – same action from the keyboard; `F` still toggles focus mode.
  `Esc` (handled by the browser) or the button leaves full screen.
- **Graceful fallback** – browsers without the Fullscreen API, or a refused
  request, fall back to focus mode with a short toast.
- **Resize on entry and exit** – the 2D/3D canvases and the telemetry chart
  re-measure on `fullscreenchange`, so the stage stays sharp at any resolution.
- **No default change** – the page layout is untouched; full screen only runs
  when the visitor asks for it.

## v6.21.1 – project dossier on the site

The 4-page project dossier is now published with the project. No simulation
code changed.

- **Dossier download** – the hero's document note and the footer's Proposal
  column link to [`dossier/NEXUS-AI-projet-arabe.pdf`](../dossier/NEXUS-AI-projet-arabe.pdf):
  four 16:9 pages covering NEXUS AI, three comparable companies (Shield AI,
  Anduril Industries, Auterion), a SWOT of Shield AI and a synthesis with
  sources.
- **Editable source** – the print-ready HTML and its two illustrations live in
  `dossier/source/`, so the PDF can be re-rendered from Chrome without extra
  tooling.
- The PDF is entirely in Arabic, right-to-left, with the same navy/cyan visual
  language as the site.

## v6.21.0 – a calmer, more honest interface

The simulator worked, but its default view showed every diagnostic at once and
some of its wording overstated privacy. This release is a UX and accessibility
pass; the simulation, seeds, scenarios and drone-system API are unchanged.

- **Simple view by default** – the distributed-architecture strip and the
  telemetry history now sit behind an **Advanced** toggle in the live-ops
  toolbar, so the default stage shows the map, meters and outcomes only.
- **Plain-language tooltips** – lease and quorum, epoch, the split-brain guard,
  witnesses and the S/T/B channels are explained on hover or keyboard focus,
  with a one-line glossary under the strip.
- **Honest privacy copy** – the "no data leaves the page" claims now hold only
  for **Local (offline)** mode. A warning beside the API key field says a
  connected model receives messages and a fleet snapshot, and the key is kept in
  `sessionStorage` so it disappears with the tab instead of persisting.
- **Shortcuts yield to typing** – global keys (Space, R, F, T, 1–4, 0, +/−,
  arrows, Escape) are ignored while an input, textarea, select or contenteditable
  element has focus, and while a modifier is held. The documented `T` task
  shortcut also works again.
- **Clear empty states** – the outcomes panel shows "run a scenario" and
  "no hazards" instead of bare em-dashes.
- **One navigation list** – Security appears in the desktop nav, matching the
  mobile nav and footer.
- **Accessibility** – a polite live region narrates network state ("Main AI
  failed, Backup took over, 11/12 connected"); live, delayed and stale markers
  differ in shape as well as colour; reduced-motion also removes the decorative
  SMIL packet animations.
- **Touch and battery** – a "tap to interact" lock keeps the 3D canvas from
  hijacking page scroll on touch screens, and a low-power toggle drops the
  decorative layers and render resolution.
- **Clearer links** – the `t` URL parameter is labelled beside the timeline, and
  "Copy run link" says what it captures.

## v6.20.0 – a real conversation, with drone orders inside it

v6.19 could turn one plain-language order into a drone task. This release makes the assistant a conversation: it keeps context across turns, answers questions about the live simulation, and can carry several actions in a single reply while still tasking the real fleet.

- **Chat transcript** – the console is a scrollable conversation with operator and assistant bubbles, small step notes, a typing state and a **New chat** button. Replies are rendered with `textContent`, so model output cannot inject markup.
- **Provider presets** – **Assistant settings** offers Local parser, OpenAI, OpenRouter, Groq, Google Gemini, local Ollama and a custom OpenAI-compatible endpoint. The provider fills in its default model and endpoint; the key, model and endpoint persist in this browser only. Disconnect returns to local mode and clears them.
- **No request until configured** – local mode is the default and makes no network call at all. A hosted provider is contacted only after the operator saves it and sends a message. **Test** checks the connection and reports the model and round-trip time.
- **Live, multi-turn context** – every hosted turn sends recent conversation plus a snapshot of the current map, situation, features, drone batteries, positions, missions and task state. The assistant is told never to invent drone ids, feature ids, batteries or positions.
- **Conversation and actions in one reply** – the model returns `{reply, actions}`. The reply is added to the transcript; each action is normalised through the same local order path and dispatched through `droneSystem.dispatchTo()`. Actions can chain, and an action can name exact aircraft (`droneIds: ["D04"]`). Aliases such as `inspect`, `recon`, `RTL` and `sitrep` normalise to the local intents.
- **Better offline conversation** – local mode answers greetings, help and fleet questions directly, including “what's happening”, “how many drones do we have”, “battery level” and “tell me about the fleet”. Orders still run through the deterministic parser, and a failed hosted request falls back to this local conversation instead of losing the message.
- **Broader order parser** – natural phrasing such as “bring the drones home”, “return all drones to base”, “stop and come back”, “find the survivors”, “fly to the northwest”, “spread out and search” and named aircraft (“drone 4” → `D04`) now resolves to real orders.
- **Verification** – a new `tests/assistant-chat.test.mjs` boots the page with a controllable `fetch` stub and covers local chat, a hosted turn with an action, fallback on network failure, payload parsing, action normalisation and a local fleet question. `tests/orders.test.mjs` and `tests/wiring.test.mjs` cover the expanded parser and chat controls. `npm run verify` passes all tests, and a browser check of local mode plus a mocked hosted turn reports zero console warnings or errors.

## v6.19.0 – AI assistant tasks the drones

The operator-facing AI is now an assistant that works with the simulation instead of a parser label. Give it a plain-language order and it tasks the live drones; ask for fleet status and it reads the current simulation state back.

- **AI assistant panel** - the console above the command center is labelled **AI ASSISTANT**, with a live-link badge, assistant wording and suggestions that send real orders to the fleet.
- **Orders become drone missions** - `runOrder()` still dispatches through the same `droneSystem.dispatchTo()` mission API as click-to-task, so task queues, obstacle avoidance, survey holds and local safety behave identically. The reply names the aircraft that were tasked.
- **Live fleet status** - `fleet status` (or "how is the fleet") reports linked aircraft, tasked aircraft, low-battery count, map and situation without tasking anything.
- **Optional hosted model** - the assistant settings can connect an OpenAI-compatible endpoint for free-form wording. The deterministic local parser remains the default and automatically takes over if the hosted request fails; no request is made unless the operator saves a key.
- **Verification** - `tests/chain.test.mjs` proves a plain-language order tasks real drones and that status does not, while `tests/orders.test.mjs` covers status parsing. `tests/wiring.test.mjs` checks the assistant panel and its controls.

## v6.18.0 – one order, several steps

One order used to mean one intent, so "scan the fire then resume routes" took
two trips to the console. This release lets a single order carry a sequence and
releases it to the fleet step by step.

- **Chained parsing** – `parseOrder()` splits on `then`, `and then`,
  `after that` and `followed by`, parses every segment with the same rules and
  returns `steps` in run order. Top-level fields still mirror the first step, so
  a single-intent order reads exactly as before. A step that cannot be parsed
  names itself ("Step 2 — …") in the note.
- **Sequenced dispatch** – the console dispatches step 1 immediately and holds
  the rest. A step's aircraft report completion when their survey rotation or
  scan hold finishes (`operatorTask.done`), and only then does the next step
  run: recall and resume act on the fleet, and later scans prefer the aircraft
  that are free again. A 75-second safety timeout keeps one stuck aircraft from
  stalling the order.
- **Visible progress** – the reply line shows the plan and every step
  (`Order "…" → 2 steps: Fire 1 → resume. Step 1/2: Dispatched …`), the event
  log records each step, and the chain closes with `Chain complete`.
- **Replay-safe** – each step's dispatch is recorded as a `task` input at the
  step it happened, so a rewind or a shared moment replays the chain exactly.
- **Headless coverage** – `tests/chain.test.mjs` runs both example orders on the
  production step loop and asserts that step 2 waits for step 1.

## v6.17.0 – tell the fleet what to scan

The fleet could be tasked by clicking a point on the ground, which meant the
operator had to find the target first. This release adds a Mission AI console:
type an order in plain language and the page parses it into drone tasks.

- **Mission AI console** – a single input above the command center with one-
  click suggestions for the current map's features. It dispatches through the
  same `dispatchTo` mission API as the click-to-task flow, so task queues,
  obstacle avoidance, sensor survey holds and local safety all behave the same.
- **Rule-based intent parser** – `parseOrder()` in `assets/drone-system.js`
  recognises `scan`/`inspect` orders for a named feature (`scan the fire`,
  `inspect survivor 2`), a compass sector (`scan the north-east`), the whole
  arena (`scan the whole area`) or the map centre, plus `recall`, `resume` and
  `help`. It handles plain numbers and number words (`with two drones`), spreads
  multi-aircraft orders around the target, prefers un-tasked aircraft nearest the
  target, and never touches the network: no model, no API key, no data leaves
  the page.
- **Reproducible orders** – every dispatched aircraft is recorded on the run
  tape as a `task` input at the step the order was issued, so a rewound run or a
  shared moment replays the order exactly like a click does.
- **Operator visibility** – the console echoes what it parsed (`Parsed “…” →
  Scan · Fire 2 · 2 aircraft. Dispatched D04, D07…`), and the order is written to
  the event log and the signed audit trail as `MISSION-AI`.
- **Headless coverage** – `tests/orders.test.mjs` asserts feature, sector,
  count, recall/resume/help and unknown-order parsing, and that a parsed order
  actually marks the chosen aircraft as tasked.

## v6.16.0 – coverage gaps you can see

A gap was a number in the outcomes panel. This release turns the sweep into
geography: the ground each aircraft has looked at stays lit while it is fresh,
fades to amber as it ages, and disappears once the observation TTL has passed.

- **Swept-coverage grid** – a 48×48 grid over the arena. Every 0.25 simulated
  seconds each healthy aircraft stamps the cells inside its 8.6 m sensor range
  and 110° forward cone, so the layer follows the actual lanes and turns with
  each aircraft rather than drawing a disc under it. Stamping runs inside the
  fixed step, so a rewind or a shared moment replays the same sweep.
- **Decay to the shared map's own clock** – a cell keeps its last-swept time and
  is coloured cyan while fresh, blends to amber after ~7 s, and vanishes at the
  30 s observation TTL, the same rule the hazard pins use. A lane that stops
  being flown leaves a visible cold wedge behind the fleet instead of a count.
- **3D terrain** – the grid is painted into a 48×48 canvas and mapped onto a
  terrain-following plane built from the live height field, drawn just above the
  surface with transparency and no depth write, under the links and aircraft.
- **2D topology** – the abstract hop layout has no geography, so the topology
  view gains a compact top-down coverage inset with both outposts marked; in the
  2D command fallback the layer rides the existing ground projection.
- **Layer control** – **Sensor coverage** is now on by default in the layer
  list, and turning it off removes both the field and the inset. Reset and map
  changes clear the grid.

## v6.15.0 – run the scenarios against a pass mark

A scenario run looked like a success whenever the page still drew something.
This release gives each guided scenario explicit criteria, shows the verdict
next to the outcomes, and asserts the same criteria in a headless suite.

- **`SCENARIO_CHECKS`** – three named criteria per scenario, reading the same
  state the panels read: *Cut the mesh* (partition visible, fleet airborne, no
  split-brain promotion), *Fail the Main AI* (Backup took authority, new term and
  epoch, no aircraft lost), *Lose a drone* (D07 down and landed, the other eleven
  flying, the shared map still has fresh cover), *Comms blackout* (only the
  injected aircraft lost, interference and partition visible, records buffering).
- **A checkpoint, then a frozen verdict** – criteria are evaluated at T+00:45 and
  captured once, so restoring the network afterwards cannot rewrite a run that
  already passed or failed. The panel reads `checks at T+00:45` until then and
  `3/3 passed` after, with one ✓/✗ line per criterion.
- **`tests/scenarios.test.mjs`** – boots the app in the existing VM sandbox,
  applies the production scenario faults from one seed, steps 46 simulated
  seconds at the fixed step and asserts every criterion for all four scenarios.
  A dynamics or routing change that turns a scenario into a failure now fails
  `npm test` instead of quietly degrading the demo.

## v6.14.0 – rewind a run, share a moment

A run is deterministic, but the only moment it could reproduce was T+00:00.
This release records the operator's inputs against the fixed step and replays
them, so a run can be rewound and a link can open at an exact instant.

- **The run tape** – every fault, task, resume and restore is recorded as
  `{step, kind, arg}` at the step boundary where it happened, with the drone or
  link it resolved to (a random fault pick is stable on replay). Nothing else is
  stored: seed, map, situation and scenario are already in the URL.
- **`seekToStep()` re-runs the run** – from T+00:00 it replays the scenario and
  re-applies each tape entry at its step. Replaying the same fixed steps keeps a
  rewind bit-identical to the live run, and avoids snapshotting state that has to
  stay in sync with the drone system. UI refreshes are suspended during the
  replay and the result is drawn once; seeks are capped at 15 simulated minutes.
- **Timeline scrubber** – the run bar gains a slider over the recorded run with
  its own clock. Dragging previews the time, pauses at a debounced interval and
  commits on release, so a run can be rewound without resetting it. A new input
  after a rewind drops the old future, the same way a timeline editor forks.
- **`&t=` and `&ops=` deep links** – `Copy link` now carries the moment
  (`t=47.5`) and the operator inputs that led to it (`ops=...`), so the link
  reopens the same instant instead of just the same starting conditions. A link
  opens paused at its moment, and the URL keeps updating as the run is scrubbed.

## v6.13.2 – the pan follows the cursor

Right-drag moved the map, but not by what the drag asked for: a 126 px drag
shifted the ground under the stage centre by about 4.5 m against the ~19 m the
pan scale implied, and most of the motion arrived as a sideways shear.

- **The right vector had its z sign flipped.** The pan slid the rig along
  `(cos yaw, 0, +sin yaw)` instead of `(cos yaw, 0, -sin yaw)`, which leaves only
  `cos(2·yaw)` of the drag on the intended axis — about 27 % at the default
  yaw of −0.65 — and pushes the rest into the perpendicular one, so the terrain
  crawled under the cursor at an angle.
- **The screen scale was a tuned constant** (`dist / 540`) that matched the
  camera at no zoom level. The pan now takes its right and up axes straight from
  the camera's world matrix and sizes the step from that camera's vertical FOV
  and the distance the target is actually viewed from, so a drag covers the same
  ground however far the view is pulled back.
- **Measured in the page**: the ground point grabbed at the centre lands under
  the cursor — 99 px of scene movement for a 100 × 30 px drag at `dist` 70 and
  98 px at `dist` 40 (before: 32 px across and 18 px the wrong way vertically) —
  and a 126 × 42 px drag moves the centre ground point 23.7 m instead of 4.5 m.
  Left-drag still orbits (37.8° for a 60 px drag), right-drag still never orbits,
  and both canvases still show the crosshair while a task is armed.
- The target is clamped to the arena and to 0–60 m altitude, so a long diagonal
  drag can no longer walk the rig out of the map on the vertical axis.

## v6.13.1 – right-button controls

The stage's mouse handling kept one shared `dragButton` that was never reset,
set pointer capture without a guard and never called `preventDefault`, and gave
the right button no behaviour of its own once a pan ended.

- **Right-drag pans** on a gesture button that belongs to the pointer that went
  down first, so a second finger, a pinch or an earlier click can no longer
  relabel a pan as an orbit. The button resets when the last pointer lifts.
- **Capture is guarded**: `setPointerCapture`/`releasePointerCapture` are wrapped
  so a pointer that is already gone cannot abort the handler before the drag is
  tracked, and `pointerdown` now calls `preventDefault()` so the browser cannot
  start a text selection or native drag in the middle of a pan.
- **Right-click is the cancel gesture**: it drops a pending task (with a toast)
  or, if nothing is armed, clears the selection. A right *drag* never dispatches
  or selects.
- **Crosshair fix**: tasking only added `is-tasking` to the 3D canvas, which sits
  under the 2D one, so the cursor never changed. Both canvases are marked now.

## v6.13.0 – who is off their lane

Tasking an aircraft gave it a new mission, but nothing said it had left the
fleet's planned coverage — the fleet list still read `G2 · delayed` or `2 hops`,
and the inspector tag still said `MESHED`.

- **`d.operatorTask`** on each aircraft records `{ mission, featureId }` while it
  is on an operator task. `setMission` clears it, so resuming, re-planning or
  reassigning a lane removes the mark automatically; `buildFleetSummary` exposes
  it for the export.
- **Fleet list**: a tasked aircraft is labelled `tasked` in cyan, ahead of the
  leader/group/hop labels and behind `offline`.
- **Inspector**: the tag reads `TASKED` (cyan) and a `Lane · off route · tasked by
  operator` row appears under `Mission`, which also turns amber.

## v6.12.0 – operator tasking

Until now the operator could only break things: recall, isolate, fail, restore.
The fleet always chose its own missions, so the page was a film you could stress,
not a console you could fly.

- **Task a named aircraft** from the inspector (`Task…`, or <kbd>T</kbd> with a
drone selected), then click a hazard or the ground in the 3D command view. Esc
cancels. Only the aircraft you picked moves.
- **`dispatchTo(d, target, feature)`** on the sim routes through the same
`setMission` API the planner uses, so the task queue, waypoint logic and local
safety behave exactly as on a planned route. A hazard target becomes a `survey`
waypoint with its `featureId` — the aircraft holds over it and keeps refreshing
the observation; bare ground becomes a hold-and-scan station. A parked aircraft
takes off first.
- **Click targeting**: the terrain mesh is raycast to a world point, and a click
within a hazard's radius snaps to that hazard rather than the ground beside it.
- **`Resume route`** rebuilds the aircraft's own lane plan (`missionPlanFor` with
its index), so a task is reversible without resetting the fleet.
- Every task/resume is logged, audited as `OPERATOR`, and leaves the aircraft
selected so the inspector shows the new mission and waypoint.

## v6.11.0 – outcomes panel

The sim counted observations, expiries, epoch rejections, traffic conflicts and
RTL events, but nothing turned them into a verdict: the counters only appeared
in the exported CSV, so a run had numbers without a conclusion.

- **`outcomes(state)`** on the sim returns the run's state as one object: hazard
  count, how many are live / stale / lost, coverage ratio, mean observation age,
  coverage gaps (anything no longer live), and the five counters. The view
  renders it rather than recomputing, so the panel and the run export agree.
- **Outcomes panel** at the top of the right column: a verdict chip — `full
  coverage`, `holding` (≥ 75 % live), `degraded`, `blind`, or `no hazards` —
  over eight tiles (live hazards as `n/total`, mean observation age, coverage
  gaps, observed, expired, stale rejected, conflicts, RTL events). Live and gap
  counts colour amber/red as coverage falls; so do the cost counters once they
  have fired.
- **Footnote** breaks the gaps down as `live · stale · lost · gaps to
  re-observe`, so it is clear whether an aircraft is looking at a hazard or the
  last report on it is simply aging out.

## v6.10.0 – a fixed timestep

The render loop called `updateSim(dt * state.speed)` with `dt` capped at 0.05 s,
so the integrator stepped with whatever the frame and preset happened to give:
up to 0.2 s at 4× on a 20 fps display, and 8.3 ms in slow motion. Separation
steering, the 0.45/0.8/1.0 lookahead probes, yaw-rate limits and the landing
flare all sample the world once per call, so the same manoeuvre could come out
differently depending on the speed button and the machine it ran on.

- **Fixed step** (`simStep` 1/60, `maxSubsteps` 12): `droneSystem.advance(dt,
speed, stepFn)` accumulates real time × speed and runs whole steps. 4× now buys
four times the simulated seconds instead of four times the timestep, and frame
rate no longer enters the physics.
- **Bounded catch-up**: one frame may run at most `maxSubsteps`; a stall or a
background tab drops simulated time rather than queueing a backlog that then
runs at once. 12 steps covers the 0.05 s `dt` cap at 4×.
- **Paused step** now advances exactly one fixed step (was 1/30 s).
- **Tests**: one second of wall time is 60 steps at both 30 fps and 144 fps, 4×
buys 4× the steps, a 5 s stall is clamped and leaves no backlog, 1× and 4× fly
a recalled aircraft to bit-identical positions/heading/mode, and 20 fps and
120 fps land it in exactly the same spot.

## v6.9.1 – a parking plan on the pads

A full recall used to spread aircraft over a 3.6 × 3.6 m box around each post,
so the diagonal spots sat 2.55 m from the centre — past the 2.05 m pad — and some
of the fleet settled on the ground beside the deck. Two aircraft could even share
the same offset.

- **Planned slots** (`parkTarget`): each aircraft owns one of six slots on one
  pad, on a ring of `parkRadius` 1.62 m inside the deck, 1.62 m apart. Six slots
  per pad covers the twelve-aircraft fleet exactly, so no two aircraft converge
  on the same spot.
- **Deck-edge clearance**: the arrival switches from tracking to approach at
  `padApproach` 0.4 m instead of 0.8 m, so the touchdown point stays well inside
  the pad and `landingSurface` always reports the deck.
- **Formation heading**: a landing aircraft yaws nose-out onto its slot, so the
  parked fleet reads as a formation rather than a pile.
- **Comms mast** moved from the middle-left of the deck to just off its rim: it
  occupied a slot position and would have clipped parked rotor guards.

The guard rings of neighbouring aircraft still graze by a few centimetres at
full occupancy — a 4.1 m pad cannot hold six 2.1 m-wide airframes with air
between every rotor. Removing that would need a ~6.4 m pad.

## v6.9.0 – a real landing

RTL and emergency descent used to fly down at the descent rate until the
airframe hit the clearance, then flip straight to hold. This release gives the
last few metres a landing.

- **Flare** (`land`): below `flareHeight` (2.2 m) the requested sink falls off
linearly from `descentRate` to `touchdownSink` (0.3 m/s), so the aircraft
kisses the pad instead of arriving at cruise descent speed.
- **Touchdown** (`touchDown`): contact at the clearance levels the airframe
(zero bank/pitch), zeroes residual velocity, and records a `touchdown` impulse
that decays over a few tenths of a second.
- **Pad-aware rest height** (`landingSurface`): the outposts stand on raised
pads, so the landing surface inside `padRadius` is the terrain plus `padTop`
(0.18), and `landingClearance` is the skid height (0.28). A parked airframe now
sits on its skids on the pad instead of inside it, and takeoff starts from the
same height.
- **Skid dip**: the 3D model drops `0.07` by `touchdown` and recovers, reading as
gear compression rather than clipping through the pad.
- **Downwash dust**: `downwash` scales with descent rate and proximity, and
drives a soft dust sheet that sits on the landing surface (pad top or ground)
and expands and fades as the props unwind.
- **Prop spin-down**: rotor speed and disc opacity now ease to zero once the
aircraft is parked or failed, and spin back up when it is re-tasked off the pad
(`setAutonomyMode` clears `landed` on departure).
- **Parked state**: `obstacleState` reports `parked`, and a failed aircraft now
lands through the same flare path instead of a separate hard-coded descent.

## v6.8.1 – airframes fly their attitude

v6.8.0 computed bank and pitch but the models still leaned from per-frame
position deltas and ignored heading, so pitch never reached the screen.

- **Attitude from the flight model**: each airframe group now takes
`rotation.y` from `d.heading`, `rotation.x` from `d.pitch` and `rotation.z`
from `d.bank`, with `YXZ` Euler order so yaw, then pitch, then roll compose
cleanly. The nose (+z in model space, where the gimbal camera sits) points along
the velocity vector, pitches nose-down under forward acceleration and leans into
lateral acceleration.
- **Navigation lights corrected**: with the nose at +z, port is +x and
starboard is −x, so the red lamp moved to port and green to starboard to match
their comment.
- **Removed the decorative stand-ins**: the idle sine yaw, the position-delta
tilt and the per-view `bankX` / `bankZ` / `prevX` / `prevZ` smoothing state are
gone, so there is one source of truth for attitude. The sensor cone still hangs
vertically from the airframe, as a gimbal-stabilised camera would.

## v6.8.0 – flight dynamics and drone reactions

The simulator always moved aircraft along a path. This release gives them mass,
inertia and a reaction lag, so the screen shows flight rather than sliding
markers.

- **Acceleration-limited velocity model** (`applyFlight`): guidance now produces
a velocity setpoint instead of a per-frame position step. Each airframe can only
change velocity at `maxAccel` (2.8 m/s², the range of a small quad's
`MPC_ACC_HOR`) up to `maxSpeed`, and yaw is rate-limited to 2.1 rad/s.
- **Cascaded guidance with a braking curve**: distance to the waypoint becomes a
speed request that falls off as `sqrt(2·a·d)`, the P-position → velocity →
acceleration structure used by PX4. Arrivals decelerate instead of overshooting
and circling back.
- **Coordinated-turn attitude**: bank follows lateral acceleration
(`atan(a_lat / g)`, filtered) and pitch follows longitudinal acceleration; both
are written to `d.bank` / `d.pitch` for the HUD and fleet summary.
- **Lookahead obstacle avoidance** (`pathBlockedAhead`): three probe distances
ahead replace the single 1.6-unit test, and steer-to-avoid picks the smallest
heading change that clears the structure, remembering the chosen side so a
detour is committed instead of oscillated.
- **Traffic deconfliction** (`separationSteer`): aircraft inside a 2.8 m keep-out
ring push each other apart, with lower index having right of way for
deterministic splits. A pass inside 1.35 m commits a 1.1 s evasive turn,
increments `trafficConflicts`, audits `DRONE/evade`, and reports
`traffic give-way` in the obstacle row.
- **Gusts and turbulence** (`gustVector`): the scenario wind is now a gusted mean
vector plus three-octave per-airframe turbulence, so the fleet no longer sways in
lockstep.
- **Load-dependent endurance**: battery drain scales with airspeed squared and
climb rate, so a return to base reflects how hard the aircraft was flown.
- **Settling on stop**: hold, landing and emergency descent coast to a stop
instead of freezing mid-air.
- Inspector and `buildFleetSummary` now report airspeed, bank angle and traffic
conflicts.

## v6.7.0 – readability and finish pass

Presentation only. Simulation, seeds, drone logic, the drone-system API and the camera are unchanged.

- **Scenario notes fill their row** – the four guided-scenario notes sat on a fixed three-column track, so "Comms blackout" was left alone in a row with two empty cells. The track is now auto-fit, giving four columns on a wide screen, two in the middle and one on a phone.
- **Header no longer ghosts** – the fixed header's scrolled background was translucent enough that a section heading scrolling underneath showed through the navigation. It is now near-opaque with a soft drop shadow, so the header stays legible over any section.
- **Live state values are no longer clipped** – the distributed-architecture strip rendered each value on one nowrap line with an ellipsis, which cut off the fourth responsibility level and the bulk-channel timing. Values now wrap, so the full state stays readable.
- **Telemetry history reads as a chart** – buffered records and packet rate are bursty by nature; one raw sample every half second drew as dense vertical noise in a 280 px panel. Those two series are now plotted through a short moving average, the connected series gets a soft gradient fill, and line joins are rounded.
- **Hero depth** – a very faint survey grid is masked behind the hero copy, and the four hero statistics are separated by hairlines on wide screens instead of floating in one loose row.
- **Card finish** – storage tiers and the two storage detail cards now share the lift-and-glow hover the other card grids use.

## v6.6.0 – layout and polish pass

Presentation only. Simulation, seeds, drone logic, drone-system API and the camera code are unchanged.

- **Editorial section headers** – on screens 1024 px and wider each section header is a two-column split: eyebrow and heading anchor the left column, the lead paragraph sits in the right one with a hairline rule under it. Previously the lead was capped at 660 px and every section opened with a large dead area on the right. The nested header inside the shared-map column keeps the stacked layout.
- **Read-progress hairline** – a 2 px gradient line on the bottom edge of the fixed header tracks how far through the proposal you are. It fades in once the header gains its scrolled background and is driven from the existing scroll `requestAnimationFrame` loop with one CSS variable, so no new listener or layout read was added.
- **Telemetry panel title fixed** – the chart glyph inside the "Telemetry history" heading was a block-level SVG under the global `svg { display: block }` reset, so it rendered on its own line and overlapped the first letters of the title. It is inline again.
- **Honest hero HUD** – the decorative hero illustration no longer claims "drag to orbit · scroll to zoom" (it is a static SVG); it reads as a mesh visualiser instead. The footer and pill version strings now match the shipped version.

## v6.5.1 – right-drag pan follows the cursor on both axes

One interaction fix on top of v6.4. Seeds, maps, scenarios, situations, drone behaviour and the drone-system API are unchanged. Left-drag orbiting is untouched.

- **The right-drag axes were coupled** – panning slid the target across the ground plane. Because the camera keeps its pitch, a vertical drag then moved the whole ground plane toward or away from the viewer: the horizon stayed put and the terrain fanned out from the vanishing point, so features left and right of centre slid sideways. That is why a vertical drag felt like it was moving the map left and right. Panning now moves the rig along the camera's screen-right and screen-up vectors, so drag right → map right and drag down → map down at any pitch. Target height is clamped to keep the camera above the terrain.
- **Left-drag still orbits** – the orbit gesture, its signs, the pitch clamp, the arrow keys, the `1`–`4` presets, wheel zoom and click-to-inspect are unchanged from v6.4.

## v6.4 – full-map scan lanes and camera drag

Two behaviour fixes on top of v6.3. Seeds, maps, scenarios, situations and the drone-system API are unchanged.

- **The fleet scans the map, not a line** – the old planner put every aircraft on one post-to-post corridor: even drones patrolled the same backbone with a few metres of lateral spread and odd drones bounced off it to individual features. The post-to-post axis is now divided into one longitudinal slice per aircraft and each drone mows its slice from one side of the arena to the other and back, so twelve strips together cover the whole battlefield. The sweep is uniform by design: an earlier cut gave some lanes feature dwells, the formation drifted apart, and the mesh collapsed from 12 connected aircraft to 0 within twenty seconds. With identical shapes and no dwells, neighbouring slices stay in mesh range and the MAIN → BACKUP chain never opens.
- **Camera drag follows the cursor** – horizontal drags turn the view the way the cursor moves instead of the opposite way, and vertical drags tilt on every drag. The old code discarded pitch whenever a drag was mostly horizontal, so diagonal drags felt like they changed only one axis.
- **Verification** – the drone-system test now asserts that every drone owns a lane and that the lanes span more than 30 units, so a corridor regression fails the suite.

## v6.3 – street and block detail pass

A focused pass on the two hand-built environments. Seeds, maps, situations, scenarios, fleet behaviour and the drone-system API are unchanged; only the 3D dressing of industrial warehouses and urban apartment blocks changes.

- **Warehouses are worksites** – a muted masonry plinth, a canopied loading dock with support posts, a yard-side personnel door, skylights, an HVAC plant and roof vents. Each site gets a compatible service apron, stackable containers, pallets, drums, a fence, a street light, a small parking bay and an occasional delivery truck.
- **Apartments are city blocks** – rooftop water tanks, antenna masts and stair bulkheads, plus a sidewalk with kerbs and paving joints, a street light, a bus shelter, planters, a hydrant and parked cars. Overlapping aprons use a tiny deterministic height offset so neighbouring slabs cannot z-fight.
- **Placement respects the map** – sampled clearance tests keep yards, parking bays, street furniture and parked vehicles off the asphalt ribbons and out of neighbouring footprints. A deterministic per-map generator makes the prop mix repeatable for the same seed.
- **Detail stays cheap** – every box and cylinder prop is accumulated into material-keyed instanced batches and flushed once after the building pass. A fully dressed street costs a handful of draw calls instead of hundreds of individual meshes.
- **Staggered relays** – each relay now flies its own offset track off the straight backbone, so the corridor formation spreads into a staggered patrol instead of a single line.
- **Verification** – `tests/wiring.test.mjs` fails if the yard/frontage helpers or their instanced batches are removed. The eight-map browser sweep still reports zero console errors or warnings.

## v6.2 — scene realism pass

A modelling pass on the 3D battlefield: seeds, maps, scenarios and simulation rules are unchanged, and the extra detail is batched into instanced meshes so the frame cost stays close to v6.1.

- **Trees are real geometry** — crossed alpha cards are replaced by merged, flat-shaded 3D models: four overlapping cone tiers on a tapered trunk for conifers, a clustered faceted crown for broadleaf trees. Each tree is one instance with baked vertex shading and per-instance hue, plus instanced understory scrub. A dense forest is two or three draw calls instead of hundreds of billboard planes.
- **Buildings read as structures** — wall boxes rescale their box UVs so brick, siding, stucco and concrete keep a constant real-world size on every footprint. Windows now wrap all four facades and are collected into three instanced batches (dark frame, reflective glass, lit pane), so glazing is cheaper than the old single-face boxes. Apartments gain parapets, balconies with railings, rooftop HVAC and entrance canopies; warehouses gain roller doors with ribs, hazard trim, dock bumpers, wall-pack lights and roof vents; cabins and houses gain gutters, downspouts and porch canopies; towers gain a guard-railed observation deck, a dish and a base lamp; tanks gain a catwalk and riser; bridges gain guard rails and lamps. Every building also gets a soft contact-shadow decal.
- **Drones gained airframe detail** — a moulded hull seam, canopy, gimballed camera with bezel and side IR sensor, GPS puck, underslung battery tray with heatsink fins, arm fairings, motor bells, propeller guard rings, red/green navigation lights and a white tail strobe that blinks in flight and dims when the link is lost. Static detail is merged into one mesh per material and only the structural parts cast shadows, so the extra modelling costs fewer draw calls than the old airframe. The invisible pick sphere is now parented to the airframe, so 3D selection follows the drone instead of sitting at the world origin. On the industrial map at 900×700 the average animation-frame callback is **10.3 ms**, down from **14.0 ms** before the pass.
- **Tests** — `tests/wiring.test.mjs` fails if the instanced geometry, facade window pass or strobe wiring is removed.

## v6.1 — performance and accessibility pass

A pass on the command center itself; seeds, maps, scenarios, simulation rules and the drone-system API are unchanged.

- **Off-screen rendering gate** — an `IntersectionObserver` on the canvas stage switches camera updates and drawing off while the simulator is scrolled out of view, then catches the view up on return. The simulation keeps running, so the clock and telemetry stay continuous. Measured in Chromium, the average animation-frame callback while reading the proposal fell from **8.8 ms to 0.26 ms**; the simulator view itself is unchanged at roughly 10 ms per frame.
- **Reduced motion** — the **Orbit** camera preset no longer auto-rotates when the system asks for reduced motion. The preset still frames the orbit view, and its toast explains why it stays still.
- **Keyboard navigation** — a **Skip to the proposal** link is the first tab stop and only appears on focus.
- **Screen-reader labelling** — the 2D fallback/topology canvas is announced as a network map instead of a 3D view.
- **Link previews** — Open Graph image width, height and alt text plus a Twitter summary card, so shared links unfurl correctly.
- **Tests** — `tests/wiring.test.mjs` now fails if the render gate, the reduced-motion guard or the skip link is removed.

## v6 — complete reusable drone system

The v6 upgrade extracts all drone behaviour into `assets/drone-system.js`, a standalone dependency-free module with a documented API (`docs/DRONE_SYSTEM.md`). The command center now delegates to this module instead of carrying a second copy of the logic.

- **Mission and task queues** — `missionPlanFor()`, `setMission()`, `enqueueTask()`, `nextTask()` and `clearTasks()` expose explicit routes and tasks. Every waypoint has a matching task record.
- **Autonomy state machine** — `updateAutonomy()` owns takeoff, route, survey, RTL, landing, hold and failed modes with battery, recall, lost-link and trust precedence.
- **Physical sensing** — `canObserve()`, `lineOfSightBlocked()` and `updateMapFeatures()` own range/FOV/LOS checks, onboard buffering, delayed routed delivery, stale/expired records and epoch rejection.
- **Radio geometry** — `radioLineBlocked()` shares terrain and building obstruction rules with the rest of the system.
- **Fault and export helpers** — `failDrone()`, `restoreDrone()`, `isolateDrone()`, `trustDrone()`, `recallAll()`, `releaseRecall()` and `buildFleetSummary()` are reusable outside the UI.
- **Verification** — `tests/drone-system.test.mjs` covers the standalone module; wiring tests confirm the live simulator loads and delegates to it. Export version advances to `6.0.0`.

## v5 — doubled world and mission-driven autonomy

The v5 upgrade makes the simulated world and the drones behave like a physical system rather than a moving diagram. Seeds, the eight maps, six situations, four scenarios and the twelve-aircraft fleet are unchanged.

- **One world descriptor** — `WORLD` defines the 2× scale, 78×78 extent, grid resolution, terrain segments, scatter density, camera distances/zoom clamps, fog, shadows, sky and rain coverage. Map feature tables stay authored in sector coordinates and are scaled once at load, preserving deterministic layouts.
- **Ground posts at the ends** — MAIN moves to `(-30, 30)` and BACKUP to `(30, -30)`. Terrain flattening, 2D pads, the 3D outpost installations, the corridor beam and radio ranges all use those same fixed positions. Post-to-drone links remain a distinct dashed connection type.
- **Consistent terrain and visuals** — 3D terrain is now 160×160 segments with tiled detail/normal maps; grid, rings, water, skirt, storm volume and 2D projection follow the shared extent. Buildings keep their authored footprints but gain scale-aware placement; vegetation density rises to fill the larger arena. Lighting uses a warmer key light, cooler bounce, wider shadow frustum, adjusted fog and denser rain. Industrial maps now use warehouse facades and urban maps use apartment blocks, with dedicated roofs, window grids, loading bays and flat roofs instead of generic low-profile boxes.
- **Mission routes instead of circles** — drones receive deterministic relay-corridor or feature-survey waypoint routes. They fly with a reported heading, cruise/climb/descent rates, wind drift correction, terrain clearance and building avoidance. Modes are takeoff, route, survey, rtl, landing, hold and failed.
- **Physical sensing** — feature detection now requires range, forward field of view and line of sight. Observations are buffered onboard when the route is down, then delivered after a sync tick plus latency/hop delay. Epoch-mismatched records are rejected; confidence and freshness come from the delivered record.
- **Safety precedence** — emergency landing, isolated hold, battery/lost-link/manual RTL always override mission progress. Reset, fault clearing and restore rebuild mission state and pending queues together.
- **Inspector, exports and tests** — the inspector shows mission, flight mode, waypoint, heading/FOV, obstacle state, delivery delay and onboard buffer. JSON/CSV exports include world geometry, per-drone flight data, observation counters and channel/epoch fields. Wiring and simulation tests cover the new tokens and behaviour; export version is now `5.0.0`.

## v4 — distributed architecture made explicit

The v4 upgrade turns the proposal into a set of visible, testable simulation rules without changing the deterministic seeds, eight maps or six situations.

- **AI responsibility levels** — drone, group, network and human levels are defined in `docs/ARCHITECTURE.md`, surfaced in the live strip and inspector, and included in JSON export. Local drone safety remains independent of any coordinator.
- **Split-brain-safe failover** — coordinator state now tracks heartbeats, a leader lease, term, epoch, quorum witnesses, command sequence and stale-command rejections. The Backup promotes only after the lease expires and a quorum is visible. An ambiguous heartbeat under interference arms the split-brain guard and blocks promotion; packets from an old epoch are dropped in flight.
- **Three communication channels** — safety/control, telemetry/coordination and bulk data carry separate load, latency and delivery counters. Packets are coloured by channel in 3D, command and topology views, so bulk traffic is visibly distinct from safety traffic.
- **Richer observations and sensor fusion** — every generated record has an ID, source drone, timestamp, position, confidence, data type, status and expiration. Two or more independent observers raise confidence. The inspector and exports expose the fields.
- **Independent safety layer** — drones show a local safety posture (nominal, isolated hold, battery-reserve RTL, lost-link RTL or emergency landing). Geofence, battery reserve, manual overrides and isolation counts are exported.
- **Zero trust** — each drone has a unique identity. A new **Isolate selected drone** fault revokes trust and removes the node's links while leaving its local safety active. Administrative actions, heartbeats, promotions and reclaims are written to a tamper-evident audit stream shown in the live strip and exported as JSON.
- **Privacy by design** — onboard processing, minimal payloads and a retention window are explicit state and export fields; the architecture document explains the operating rule.
- **Measured targets and roadmap** — proposed prototype targets (5 initial drones, 1–2 s status, sub-5 s failover, reconnection sync) are defined in code and documentation. The architecture roadmap is staged from simulation to a controlled hardware prototype.
- **Documentation** — the static architecture tabs now describe leases, epochs, sensor fusion, three channels, independent safety, zero trust and privacy. The run notes explain epoch-guarded failover.

At the time of v4, the export version remained `2.0.0`; new data was additive under `architecture`, `map.observations` and `audit`. v5 advances the version to `5.0.0` while keeping those fields and adding `world` and `fleet`. v6 advances it to `6.0.0` to mark the reusable drone-system extraction.

## v3 — full 3D map overhaul

The WebGL scene was rebuilt for believable materials, depth and situation-driven atmosphere. Everything still shares one deterministic terrain cache, so seeds and map switching behave exactly as before. All surface textures are generated procedurally into canvases at startup — still no image requests or runtime dependencies.

- **Materials** — colour maps, normal maps, roughness/metalness values and a generated environment cube replace flat Lambert colours. Ground, water, bark, foliage, grass, brick, stucco, concrete, wood, shingles, corrugated metal and asphalt are all synthesised locally.
- **Lighting & sky** — warm key light, cool fill light and hemisphere bounce, soft shadows, ACES tone mapping, sRGB output, a gradient sky dome and a sun sprite. Exponential fog and light temperature shift with the situation (blue-grey rain, violet night/blackout).
- **Terrain** — 120×120 hillfield (up from 90×90) with a repeating detail map, normal-mapped surface relief and a solid skirt so the map no longer floats. The terrain now receives shadows.
- **Water** — segmented surface with scrolling ripple normals, specular highlights and environment reflections; rain adds a higher water level and larger waves.
- **Forest & rocks** — trees use textured bark trunks and crossed, alpha-cut foliage cards (needle conifers and broadleaf clusters) with individual rotation and tint, plus grass tufts and soft contact shadows. Rocks are irregular normal-mapped stone.
- **Buildings** — distinct silhouettes per type with textured surfaces and real architectural detail: gabled houses/cabins with framed glass windows, doors and chimneys; towers with observation decks and antennas; tanks with domes, bands and ladders; bridges with asphalt decks and rails; plants with roof vents and pipework.
- **Drones** — each drone is now a quadcopter: flattened fuselage with glossy canopy, carbon spars, four motors, spinning props with soft rotor discs, landing skids, gimballed camera, antenna and status LEDs. Airframes bank into movement, props stop when a drone fails, and colours reflect connected/leader/unrouted/lost state. Every small drone also projects a rotating sensor cone and ground footprint so its scanned area is visible.
- **Roads** — UV-mapped asphalt ribbons with worn centre lines and soft shoulders follow the terrain instead of thin floating lines.
- **Coordinators** — MAIN and BKUP are fixed operator outposts at opposite ends of the map: a concrete pad, console, operator figure, sweeping comms dish and status beacon. MAIN sits at the map start and BACKUP at the far end; their coordinates were scaled in v5 to `(-30, 30)` and `(30, -30)`, and their heights follow the terrain. The simulation still uses the same deterministic endpoints and link ranges.
- **Command links** — post-to-drone traffic now uses its own animated dashed amber 3D channel instead of sharing the solid mesh-link line. The topology and 2D views use the same dashed style, so commands read as a separate connection type at a glance.
- **Rain scenario** — animated streaks drift across the scene, fog closes in, and lighting flattens; v5 expands coverage to 1,100 streaks across the larger arena.
- All new materials and geometries are disposed on map change; the shared texture atlas (glow, sky and procedural maps) is deliberately preserved.

## New simulator features

### 0.5× speed and single-step

- Added a **0.5×** preset beside the existing 1× / 2× / 4× controls.
- Added a **Step** button and `.` keyboard shortcut. It pauses the run (if needed) and advances exactly one frame, which makes fault timing easier to inspect.

### Comms blackout scenario

- Fourth guided scenario, available as a chip above the run bar and via `?scenario=blackout`.
- Stacks interference, a storm partition, a severed link and the loss of D05 so recovery and reconciliation are visible together.
- Included in the JSON/CSV exports and shareable URLs like the other scenarios.

### Telemetry history

- A rolling buffer records one sample every 0.5 simulated seconds and keeps the last 120 samples (60 seconds at 1×).
- The new panel plots connected drones, buffered records and packet rate on independent scales, with a legend and live endpoint dots.
- Samples are appended to `telemetry` in the JSON export. The app version in exports is now `2.0.0`.

### PNG snapshot

- **PNG** in the run bar exports the current command/topology view with a captioned header containing seed, clock, map, scenario and health state.
- WebGL canvases now use `preserveDrawingBuffer` so the 3D view can be captured reliably.

## Visual and mobile polish

- **Focus mode** (`F` or the Focus button) hides the proposal sections and expands the simulator to a near full-screen console. The same button becomes **Exit focus**.
- Focus-mode layout reflows both canvases after the transition so WebGL and 2D rendering stay sharp.
- Small-screen improvements: full-width top bar at narrow widths, centered icon buttons, horizontally efficient scenario chips, taller fault buttons for touch, and a shorter telemetry chart on phones.
- New local SVG symbols (`focus`, `step`, `chart`); no external icons or fonts were introduced.

## Code quality and testing

- Added `package.json` with `check`, `test`, `verify` and `serve` scripts.
- Added `scripts/serve.mjs`, a dependency-free static server with path-traversal protection and correct MIME types.
- Added a Node test suite (no npm install required):
  - `tests/wiring.test.mjs` checks that every DOM id, `data-action`, `data-scenario`, `data-camera` and map-layer hook referenced in JS actually exists in the HTML, plus self-contained-asset and CI smoke invariants.
  - `tests/simulation.test.mjs` runs the app's private helpers in a small browser-like VM sandbox to verify PRNG determinism, seed normalization, clock formatting, catalogue completeness, telemetry sampling/capping and export formatting. Production code is unchanged by the tests.
- CI now runs `npm test` and `npm run check` instead of an inline Python smoke script.

## Verification checklist

```bash
npm run check
npm test
npm run serve   # then open http://localhost:8080/
```

In the browser: run each of the four scenarios, toggle focus mode, drag the new telemetry panel into view on a phone-sized window, step a paused run, and export JSON, CSV and PNG.
