# TASKS

Interfaces: ARCHITECTURE.md section 5. Commands: see CLAUDE.md (filled in by T-001). Status flow: todo, in-progress, review, done, blocked (only game-reviewer sets done).

Plan overview (round 2 replan, 68 tasks): the campaign is 10-20 real hours (win window Day 140-220, median Day 175, about 15 h at the reference pace of 5.2 min per game day, GDD 4.9). Six tiers (GDD 4.6).

| Milestone | Scope | Tasks |
|---|---|---|
| M0 Skeleton | build, empty iso floor, loop, sim tick | T-001 to T-009 (9) |
| M1 Vertical slice | tier 1 ward playable, league (2 invented rivals), **save/load**, FI/EN, camera | T-010 to T-029, T-036, T-079 to T-082 (25) |
| M2 Progression systems and tiers 1-3 content | upgrades, hiring, specialists, research, automation, loans, tier 2 and 3 packs, full rival roster with stages, market events, UI for these (to about Day 75, 6.5 h) | T-030 to T-035, T-037 to T-039, T-041, T-060 to T-062, T-064 to T-066, T-073, T-076, T-077 (19) |
| M2b Long-arc content and balance | outpatient, contracts, accreditation, tier 4-6 packs, strategy panels, large-plan visuals, balance harness, win timing, soak | T-040, T-063, T-067 to T-070, T-071, T-072, T-074, T-075, T-078 (11) |
| M3 Polish | art, audio, settings, tutorial, perf, difficulty, release | T-050 to T-057 (8) |

Test tiers: `npm test` is CI-fast (short bot horizons, at most 30 days). Long-horizon suites are in `tests/**/long/**` and run with `npm run test:long` and `npm run balance` (ARCHITECTURE.md section 8).

## M0 Skeleton (project builds, empty ward renders, loop and sim tick run)

### T-001: Project scaffold and commands
- owner: engine-dev
- status: done
- depends: none
- files: package.json, package-lock.json, tsconfig.json, vite.config.ts, vitest.config.ts, index.html, src/main.ts, src/vite-env.d.ts, CLAUDE.md, .gitignore
- interfaces: none
- acceptance:
  - [x] `npm install` works. Dependencies: pixi.js, vite, typescript (strict), vitest, zod, playwright-core (dev)
  - [x] Scripts exist: `dev`, `build` (tsc --noEmit + vite build), `typecheck`, `test` (vitest run), `preview`
  - [x] `src/main.ts` shows a placeholder Pixi canvas (solid colour) in `#app`. `npm run build` passes
  - [x] CLAUDE.md **Commands** section filled with exact install, dev run, build/typecheck, tests, and (marked "added by T-004") smoke/screenshot commands. The rest of CLAUDE.md is untouched
  - [x] `.gitignore` gets `node_modules/`, `dist/`, `artifacts/`, `*.log`, `.vite/`, `coverage/` appended. Existing entries are kept
  - [x] A trivial Vitest test passes
- notes: strict TS (`noUncheckedIndexedAccess` on). Path alias not required. Dev server port 5173, `--host 127.0.0.1`.

### T-002: Shared contracts and config types
- owner: engine-dev
- status: done
- depends: T-001
- files: src/engine/contracts/**
- interfaces: implements ARCHITECTURE.md section 5 verbatim, fills the elided `*Config` types
- acceptance:
  - [x] Files: types.ts, snapshot.ts, commands.ts, events.ts, sim.ts, view.ts, engine.ts, config.ts, save.ts, index.ts (barrel)
  - [x] Includes market/league types (`MetricId`, `Metrics`, `RivalStrategy`, `RivalStageConfig`, `RivalConfig` with `stages`, `LeagueEntry`, `MarketSnapshot`, `MarketConfig` with per-tier finance arrays), the long-arc types (`Role` with specialist and technician, `Zone`, `SlotKind` incl. lab/theatre/rehab/clinicRoom, `SpecialtyId`, `ModifierId`, `TierConfig`, `ProgressionConfig`, `UpgradeConfig`, `ResearchConfig`, `ContractConfig`, `AccreditationConfig`, `AutomationConfig`, `FinanceConfig`, `HiringConfig`, `WardEventConfig`, `MarketEventConfig`, `OutpatientConfig`), the M2 snapshot parts, all `Command` and `SimEvent` variants, `StepConfig.staff`, `Lang`, `Translate`, `SimOptions`, `AudioCue`, the iso `RenderConfig` keys (zoomMin 0.35), and the save types (`SaveEnvelope`, `SaveSlotId`, `SaveSummary`, `ISaveStore`, `UiApi.saves`)
  - [x] Contains no runtime code except type-only exports and tiny constants (`SIM_VERSION`, `SAVE_VERSION`, `KNOWN_MODIFIERS`)
  - [x] Every numeric config field has a JSDoc unit. Typecheck passes
  - [x] Any deviation from section 5 is listed in the report so the planner can update the doc
- notes: after done, changes go through the planner. Contract extensions for the whole long arc are in from the start so later tasks do not churn contracts.
- review: PASS 2026-11-27. typecheck/test/build exit 0. Reviewer added `EconomyConfig.dailyGrant` (tier-1 grant, GDD 4.5; mirrors SimConfig.debtLimit) so tier-1 defaults need no hard-coded value. Planner follow-ups listed in the review report (section 5 doc sync, market formula constants, tierRateMult vs TierConfig.arrivalMult, staff idle/corridor positions).

#### Parallel batch M0-A (after T-002)
T-003, T-004, T-005, T-006, T-009, T-010 can run in parallel (disjoint files). T-007 needs T-003 (RNG/event bus), and T-008 comes last in M0. (T-010 is an M1 task listed here because it only needs T-002.)

### T-003: Engine core: loop, RNG, event bus, state machine
- owner: engine-dev
- status: done
- depends: T-002
- files: src/engine/core/**, tests/engine/core/**
- interfaces: implements IGameLoop, IRng, IEventBus (contracts/engine.ts, sim.ts)
- acceptance:
  - [x] `GameLoop` has fixed step `tickSec`, a speed multiplier (0, 1, 2, 4 gives 0, 10, 20, 40 steps/s), a max of 8 steps per frame, and an injectable clock/scheduler for tests
  - [x] `Rng` (mulberry32): deterministic, `fork(label)` gives an independent stream, `weighted` and `int` are correct, **`state()` and `setState()` restore a stream exactly** (test: save state mid-sequence, restore into a new Rng, same continuation, including forks). Tests include a fixed-seed sequence
  - [x] `EventBus<E>` typed, `on` returns an unsubscribe function
  - [x] `StateMachine` with a transition table and illegal-transition errors, plus tests
  - [x] Unit tests for the loop accumulator (simulated 1 s of frames gives the right step count, with no spiral of death)

### T-004: Headless smoke harness and layer check
- owner: engine-dev
- status: done
- depends: T-001
- files: scripts/smoke/**, scripts/check-layers.mjs, package.json, CLAUDE.md, vitest.config.ts, vitest.long.config.ts
- interfaces: expects `window.__game` debug hook (ARCHITECTURE.md section 5, Composition) once T-008 lands
- acceptance:
  - [x] **Test tiers** (added in the round 2 replan, edits T-001's `vitest.config.ts` after T-001 is done): `npm test` excludes `tests/**/long/**`, a new `vitest.long.config.ts` includes only `tests/**/long/**` (15 min timeout, thread pool), script `test:long` runs it, and a trivial test under `tests/long/` proves the split. CLAUDE.md Commands lists both
  - [x] `npm run smoke`: builds, starts `vite preview` on a free port, launches Playwright Chromium (existing cache, swiftshader flags), loads the page, fails on `console.error` or `pageerror`, and writes `artifacts/screenshots/boot.png`
  - [x] If `window.__game` exists, advance 600 ticks and write `playing.png`. If it is missing, log a note (not a failure) until T-008
  - [x] `npm run check:layers` fails if `src/gameplay` imports from graphics/ui/audio/app, or if graphics/ui/audio import from gameplay/app. Passes now
  - [x] CLAUDE.md Commands gets the two commands. The CLAUDE.md edit is limited to appending those lines, and this is done by the T-004 agent in its report if T-001 is not yet merged
- notes: package.json script entries are added by T-004 (T-001 must be done first, so there is no overlap). package.json is therefore also in this task's files.
- review: PASS 2026-11-27. npm test runs 2 files (long excluded); test:long runs only tests/long/tiers.test.ts; smoke exits 0, writes boot.png, prints the __game note, and leaves no vite/chrome process; check:layers catches import type, multiline/dynamic import() and export-from, and passes on engine/contracts imports. playwright-core 1.65.1 exact. Nits (non-blocking): the preview child's piped stdout/stderr is never drained, and server errors are not surfaced.

### T-005: Isometric renderer skeleton, projection helpers and floor
- owner: graphics-dev
- status: done
- depends: T-002
- files: src/graphics/index.ts, src/graphics/PixiRenderer.ts, src/graphics/iso/**, src/graphics/floor/**, src/graphics/dev/**, src/graphics/camera/index.ts, tests/graphics/iso/**, tests/graphics/floor/**
- interfaces: implements IRenderer (view.ts); iso helper signatures in ARCHITECTURE.md section 5 and 6c
- acceptance:
  - [x] `src/graphics/iso/`: `worldToScreen`, `screenToWorld`, `depthKey`, `tileAtScreen` per ARCHITECTURE.md section 4/5, using `RenderConfig` (tile 64x32, elevation 24). Unit tests: round-trip over a 72x40 grid and random points (tolerance 1e-9), known values (tile (0,0), (1,0), (0,1), (1,1)), depth-key ordering (agent on a bed sorts after the bed, diagonal neighbours, ties)
  - [x] `PixiRenderer.init(host, config, t)` creates the Pixi application in `host`, a `world` container (camera target), layers in the order of section 6c (floor, back walls, depth-sorted layer, overlay), `resize` fitting the plan in view, and `setTranslator`
  - [x] Draws the floor as diamond tiles tinted per room (baked once, not redrawn per frame), low back walls on the N and W room edges, and room labels from `labelKey` through `t` (locked rooms hidden), all from `LayoutConfig`. The plan bounds are read from the layout (so a larger plan at later tiers needs no code change)
  - [x] A reusable `DepthLayer` (add, remove, markDirty, sort only when dirty) with unit tests for the sort order. `render(snapshot)` works with a mock snapshot (`src/graphics/dev/mockSnapshot.ts`) and draws one coloured marker per patient and staff at the right projected position, diffed by id (no per-frame allocation churn)
  - [x] `src/graphics/camera/index.ts` is a stub with the interface `ICameraController { fitToView(): void; readonly transform... }` and an identity implementation. T-026 replaces it. `resetCamera()` calls it
  - [x] Pure functions (acuity to shape/colour, room tint) have unit tests. Smoke screenshot shows the isometric empty floor
- notes: patients/staff/furniture visuals are finished in T-019. Keep the marker drawing here minimal and in `src/graphics/dev/`.

### T-006: UI shell, bilingual i18n and mock HUD
- owner: ui-audio-dev
- status: done
- depends: T-002
- files: src/ui/*.ts, src/ui/shell/**, src/ui/i18n/index.ts, src/ui/i18n/format.ts, src/ui/i18n/strings/common.ts, src/ui/i18n/strings/world.ts, src/ui/input/**, src/ui/style/**, tests/ui/shell/**, tests/ui/i18n/**, tests/ui/input/**
- interfaces: implements IUi (including `t` and `onLanguageChange`), uses UiApi (view.ts), `Lang`, `Translate`
- acceptance:
  - [x] `DomUi.mount` builds containers: top bar, left panel, right panel, bottom log, overlay layer, over a canvas host region (CSS grid, canvas area in the middle). Other UI tasks mount their content into named slots exported by `src/ui/shell/slots.ts`
  - [x] Top bar shows hospital name, day/clock, funds, supplies, reputation, strain bar, speed buttons and a **FI/EN language switch** from a snapshot (speed buttons call `dispatch(setSpeed)`). The league rank badge slot is left for T-029
  - [x] i18n core (`src/ui/i18n/index.ts`): `t(key, params)` with `{param}` interpolation, current `Lang`, `setLang`, default from `navigator.language` (fi if it starts with "fi", else en), persisted via `settings` key `lang`, `onLanguageChange` event, DOM text re-rendered on switch
  - [x] String tables are one file per module in `src/ui/i18n/strings/<module>.ts`, each exporting `{ en, fi }`, and merged by `import.meta.glob` (eager) so later tasks (including gameplay-dev content packs) add their own file without editing shared files. T-006 provides `common.ts` (buttons, speeds, units, language names, hospital default name) and `world.ts` (room labels `room.<id>` for the 7 tier-1 rooms, the 4 starter conditions `condition.<id>`, roles, acuity names, posts)
  - [x] **Parity test** fails on any key present in one language but not the other, any empty string, and any `{param}` set mismatch between en and fi. A missing-key lookup returns the key itself and logs once in dev
  - [x] `format.ts`: locale-aware `formatMoney` (euro: fi `1 234 €`, en `€1,234`), `formatClock` (24 h), `formatPct`, `formatDuration` (minutes to "12 h 40 min" / "12 t 40 min" for play time), with unit tests for both languages
  - [x] Keyboard map (Space, 1/2/3, L, F, A, Tab, Esc) in `src/ui/input/**` tested as pure mapping functions
  - [x] Style: CSS variables for the palette, minimum font 14 px, focus outlines visible, layout tolerates about 30% longer Finnish strings (no fixed-width labels, tested in the smoke screenshot with `?lang=fi`)
- notes: no hard-coded player-facing strings in components. Rival names, staff names and the hospital name are proper nouns, not keys.
- review: PASS (game-reviewer). 38/38 ui tests, typecheck, check:layers OK; parity test mutation-checked (missing fi key, empty string, {param} mismatch each fail); happy-dom smoke of DomUi mount/update/lang switch/dispose OK. Reviewer fixed fi `common.quitToMenu` -> 'Palaa päävalikkoon', `panel.left` -> 'Sairaalapaneeli'. Follow-ups: strain thresholds duplicated from config/strain.json; persisted `lang` overrides `?lang=`; add happy-dom DOM tests; rival.<id>.desc strings missing.

### T-007: Simulation core skeleton
- owner: gameplay-dev
- status: done
- depends: T-002, T-003
- files: src/gameplay/sim/core/**, src/gameplay/sim/market/types.ts, config/sim.json, tests/sim/core/**
- interfaces: implements ISimulation and SimFactory (sim.ts), uses IRng, IEventBus; module registry and modifier registry (ARCHITECTURE.md sections 3 and 6)
- acceptance:
  - [x] `createSimulation(config, seed, opts?)` returns an ISimulation and stores `opts.hospitalName` (default: the string "Hospital", the UI always supplies the real default). The snapshot carries `hospitalName`, an empty-but-valid `market` (league of the player alone until T-028), and valid empty defaults for the M2 snapshot parts
  - [x] `core/module.ts` (`SimModule`), `core/pipeline.ts` (collects `../*/module.ts` via `import.meta.glob` eager, sorts by `order`, rejects duplicate id or order, routes commands to the module declaring them, fails if a command type has no handler), `SimState.ext` for module-private serialisable state with `init` defaults
  - [x] `core/modifiers.ts`: `getMod(state, id)` (multipliers default 1, additive keys default 0), `setModifierSource(state, sourceId, effects)` and `clearModifierSource(state, sourceId)`, serialisable, with tests. `core/tier.ts`: `tierConfig(state, cfg)` (tier 1 values by default). `core/staffMath.ts`: `staffSpeedMult(staff)` returning 1 for now (T-032 extends it)
  - [x] `src/gameplay/sim/market/types.ts` defines `MarketState` (rival states, round, roundsAtTop, hasWon, day history ring) and `SimState` holds it, so T-027 and T-028 extend rather than create it. `step()` advances the tick and clock (minuteOfDay, day rollover at 1440 min emitting `dayEnded` with empty stats)
  - [x] Command queue: `dispatch` validates, applies at the next step. `setSpeed` and `setPolicy` work, others return `{ok:false, reason:'invalidState'}` until their module registers
  - [x] `getSnapshot()` returns a valid empty-ward snapshot (slots come from layout config)
  - [x] `serialize` / `restore`: output starts with `simVersion`, includes every RNG stream state, `core/migrate.ts` has the (empty) migration chain with a tested "unknown newer version is rejected" case. Round-trip test. Same seed and same commands give identical output after 5000 ticks
  - [x] `config/sim.json` has the SimConfig keys (including `careTargetMinByAcuity` 5/30/90, `retainTicks`, `historyDays` 30) with the GDD starting values. No `Math.random`/`Date` in sim (checked by a test that greps the folder)
- notes: this task defines `SimState` in `core/state.ts` with arrays for patients/staff/slots that later tasks extend only through `ext` and the documented module hooks.
- review: PASS (game-reviewer). Reviewer fix: Simulation.step() now also clears the snapshot cache at the end of the step (a getSnapshot() call from an event listener mid-step was cached stale past the step); regression test added in tests/sim/core/core.test.ts.

### T-008: App composition root and game states
- owner: engine-dev
- status: done
- depends: T-003, T-005, T-006, T-007, T-004
- files: src/main.ts, src/app/**, src/engine/config/**, tests/app/**
- interfaces: wires ISimulation, IRenderer, IUi, IAudio (null object if audio is missing), IGameLoop
- acceptance:
  - [x] Loads all `config/*.json` (including `market.json` and `rivals.json`) and merges every `config/content/tier<N>/*.json` content pack through a zod-validated loader (clear error with file and key). A missing optional file or pack folder falls back to defaults (tier 1 only). Validates: market weights sum to 100, per-tier arrays have 6 entries, rival ids unique, rival colours hex, rival stages sorted with the first `fromDay` = 1, ids unique across packs, and cross-references (upgrade `requires`, condition ids, specialty ids, `botOrder` ids) resolve. Computes the `contentHash`
  - [x] Game states Boot, MainMenu, Playing, Paused, DaySummary, GameOver, Victory implemented with a tested transition table (Victory goes to Playing on continue, or MainMenu)
  - [x] Playing: loop steps the sim, renders the snapshot via Pixi and updates the DOM UI, with a visible ticking clock in the HUD
  - [x] Wires localisation: `renderer.init(host, config, ui.t)` and `ui.onLanguageChange -> renderer.setTranslator(ui.t)`
  - [x] `window.__game = { sim, stepTicks(n), snapshot(), dispatch(cmd), seed }` exposed (also in production build)
  - [x] `npm run smoke` passes and produces a screenshot showing the empty isometric floor with the HUD
  - [x] Seed read from `?seed=` or random, language from `?lang=fi|en` (overrides the saved setting, for smoke tests), and the seed is shown in the menu/footer
- notes: `src/main.ts` is the only file that imports from all layers.
- review: PASS (reviewer). Fixed in review: src/main.ts passed no `onAction` to DomUi, so Esc/F/A never reached App (Paused and quit-to-menu were unreachable). Follow-ups: pack-entry cross-ref errors name the root file and a merged index instead of the pack file; App.dispose leaves the WebAudio context open (IAudio has no dispose).

### T-009: Audio manager skeleton
- owner: ui-audio-dev
- status: done
- depends: T-002
- files: src/audio/**, tests/audio/**
- interfaces: implements IAudio, AudioCue (view.ts)
- acceptance:
  - [x] `WebAudioManager` creates the AudioContext only after `unlock()` (user gesture), has master/sfx/music buses and a `play(cue)` synthesising each cue (short oscillator/noise envelopes, no files)
  - [x] `handleEvent` maps SimEvent to cue (patientArrived acuity 1 gives alarm, patientDischarged gives discharge, `rankChanged` up/down gives rankUp/rankDown, `tierUnlocked` gives rankUp, `won` gives victory, and so on) as a pure tested table
  - [x] A `NullAudio` is provided and used in tests and headless

## M1 Vertical slice (one ward, 4 conditions, staff/beds/bays/supplies, arrivals, treatment, collapse, league, save/load, playable with placeholders)

### T-010: Tuning config set
- owner: gameplay-dev
- status: done
- depends: T-002
- files: config/arrivals.json, config/conditions.json, config/staff.json, config/economy.json, config/strain.json, config/layout.json, config/render.json, config/market.json, config/rivals.json, tests/sim/config/**
- interfaces: GameConfig types (config.ts)
- acceptance:
  - [ ] All files match the GDD section 4 starting values: 4 conditions, tier 1 layout (7 rooms, 6 seats, 1 triage desk, 3 bays, 4 beds, 40x24 plan), 2 doctors + 3 nurses at start. `arrivals.json` has `tierRateMult` for 6 tiers (1, 1.7, 2.7, 4, 5.7, 7.3). `render.json` has the isometric keys (tile 64x32, elevation 24, zoom 0.35-2, palette)
  - [ ] `market.json` matches GDD 4.8 and 4.9: `roundDays` 7, `winRounds` 3, `minDayForWin` 140, `minWinScore` 72, `windowDays` 7, weights 25/30/20/15/10 summing to 100, `fundsTargetByTier` and `dailyNetRefByTier` with 6 entries (placeholder growth, tuned in T-037 and T-040), catch-up and adapt constants, `rivalCeilingMax` 92
  - [ ] `rivals.json` holds the M1 roster of two **invented** rivals: Sinikallio Terveys (steady) and Koivuniemi Lääkärikeskus (qualityFocus), neutral hex colours, start metrics giving composites near 64, `descriptionKey`, and one stage each (`fromDay` 1, ceiling near 70). Rival names are plain text in this file only
  - [ ] **Guard test** `tests/sim/config/noRealNames.test.ts` (see ARCHITECTURE.md section 8): reads every file under `src/`, `config/`, `assets/` and `index.html` and fails if any of the three removed real provider names appears (case and diacritics ignored). The names are assembled from fragments in the test, so they do not appear as whole words anywhere in the repo. This replaces any earlier "no hard-coded names" idea
  - [ ] All `nameKey`/`labelKey`/`descriptionKey` values follow the convention `condition.<id>`, `room.<id>`, `rival.<id>.desc` (strings are added by T-006 world.ts and T-029)
  - [ ] A test validates every file against the contract types with a hand-written structural check or the zod schema from T-008 (if it is not available yet, a local schema in the test)
  - [ ] Layout slots lie inside their room (test)
- notes: slot positions in metres on the 40x24 plan. `config/upgrades.json` and `config/progression.json` belong to T-030 (until then the loader uses defaults: tier 1 only). The orchestrator can schedule T-010 in parallel with M0-A.

#### Parallel batch M1-A (needs T-005, T-006, T-007 and T-010 done)
**Doc-sync update (post-M0 review).** Hardening and contract tasks: T-080 (gameplay-dev, sim core hardening, ready now), then T-079 (engine-dev, contract delta, needs T-008 and T-080), then T-081 (engine-dev, tooling and config guards, needs T-008 and T-079). T-016, T-019 and T-021 depend on T-079. T-082 (UI DOM tests, Finnish wording) needs T-021.
**Ready now** (T-008 is not a dependency; disjoint dirs and disjoint i18n string files): T-080, T-011, T-012, T-013, T-022, T-023, T-026, T-027, T-029, T-036. **After T-079**: T-016, T-019, T-021. T-080 is dispatched first because it changes how `ctx` is built and adds the guards the new modules are written against, but its file set (`src/gameplay/sim/core/**`) is disjoint from the module tasks, so they may run alongside it. UI tasks T-021/T-022/T-023/T-029 build against mock snapshots from the contracts and are verified live in T-025. T-036 needs only T-002, T-003 and T-007 (and may start in M0-A). Note T-014 depends on T-011/T-012/T-013, T-015 comes after it, T-028 after T-017.

### T-011: Arrival generator
- owner: gameplay-dev
- status: done
- depends: T-007, T-010
- files: src/gameplay/sim/arrivals/**, tests/sim/arrivals/**
- interfaces: IRng (forked stream `arrivals`), ConditionConfig, ArrivalConfig
- acceptance:
  - [x] `arrivals/module.ts` registers per the pipeline (order 30). It spawns patients with exponential gaps whose rate follows `baseRatePerHour * hourCurve[hour] * tierConfig(state, cfg).arrivalMult * repMult * getMod('arrivalRateMult')`. `ArrivalConfig.tierRateMult` is deprecated and must **not** be read (it is all 1.0 and is removed by T-081). Seats and overflow come from `cfg.sim.waitingSeats` / `cfg.sim.corridorOverflowCap`. Read `tierConfig` and `getMod` inside functions, never at module top level (ARCHITECTURE.md section 6 authoring rules)
  - [x] Condition picked by weight among those with `minTier <= tier` (conditions come from the merged config, so packs work without code changes), acuity picked from the condition's list
  - [x] Statistical test: over 200 simulated days the mean arrivals per day is within 10% of the expected value. Fixed seed gives a fixed sequence. Same test at tier 4 with a hand-set tier
  - [x] Seat assignment: free seats first, then the corridor, and at `corridorOverflowCap` the patient is turned away (counted as walkedOut, `patientWalkedOut` event). Every arrival increments `DayStats.arrived`

### T-012: Patient lifecycle: waiting, decay, admission policy
- owner: gameplay-dev
- status: done
- depends: T-007, T-010
- files: src/gameplay/sim/patients/**, tests/sim/patients/**
- interfaces: Policy, PatientView, SimEvent
- acceptance:
  - [x] `patients/module.ts` registers (order 40). Stability decays per minute by acuity (halved when admitted and queued). At 0 the patient dies (acuity 1/2) or walks out (acuity 3 with `walkoutAtZero`), with the events
  - [x] `admit` command: marks the patient admitted (queue for step 0), invalid for dead/treated patients
  - [x] Policies `fifo` and `acuity` auto-admit whenever the next step's slot + staff could be free (`manual` never auto-admits). Tests for ordering with ties
  - [x] `waitedMin` and `avgWaitMin` stats are tracked. Also `DayStats.seen` and `seenInTime` (a patient counts as seen when their first treatment step starts, in time if the wait is within `SimConfig.careTargetMinByAcuity`). The treatment module (T-014) calls the exported `markSeen(state, patient)` helper from here
  - [x] Tests for `seenInTime` boundaries (exactly at the target counts as in time)
  - [x] Finished patients (discharged, died, walked out) are removed from `SimState` `retainTicks` after they finish (so the renderer can fade them), with a test that the patient array stays bounded over 10 days

### T-013: Staffing: posts, fatigue, rest, call-in
- owner: gameplay-dev
- status: done
- depends: T-007, T-010
- files: src/gameplay/sim/staffing/**, tests/sim/staffing/**
- interfaces: StaffView, `setPost`, `restStaff`, `callInStaff` commands
- acceptance:
  - [x] `staffing/module.ts` registers (order 60). `setPost` moves the staff to `moving` for `reassignMin`, and then idle at the new post. Posts are generic over `Zone` (only emergency and ward exist in tier 1)
  - [x] Fatigue rises while busy (scaled by `getMod('fatigueRateMult')`) and falls while idle/resting, with slow-down above 70 and a forced rest at 100 (all from config/staff.json)
  - [x] `callInStaff` charges `callInCost * getMod('callInCostMult')` (fails with `insufficientFunds`), spawns after `callInDelayMin`, and leaves after `callInDurationMin` (a busy staff member finishes their current step first)
  - [x] Tests for each rule, plus an idle-staff query `findIdle(state, role, zone, specialty?)`
  - [x] Coverage semantics: a ward step's `staff: [{role: 'nurse', count: 1}]` means **coverage**, not exclusive occupation. Staffing exposes `coveredBeds(state, cfg)` (a ward-post nurse that is idle or busy covers up to `wardCoverage + getMod('wardCoverageBonus')` occupied beds, in a deterministic order by staff id, never counting nurses who are moving, resting or off shift), used by T-014 and by `SlotView.covered`. Test: 2 nurses and 7 beds cover 6, a resting nurse covers none
- review: PASS (QA). Follow-ups: fatigueSpeed not yet composed into core staffSpeedMult (stub); forced rest only recovers to ~82 (above fatigueSlowAt 70), tune in balance pass; T-014 must handle a busy staff member forced to rest mid-step (patientId cleared by staffing).

### T-014: Treatment pipeline
- owner: gameplay-dev
- status: done
- depends: T-011, T-012, T-013
- files: src/gameplay/sim/treatment/**, tests/sim/treatment/**
- interfaces: StepConfig (with `staff: {role, specialty?, count}[]`), SlotView, `findIdle`
- acceptance:
  - [x] `treatment/module.ts` registers (order 50). An admitted patient starts a step when a free, **unlocked** slot of `slotKind`, enough idle staff matching the step's roles (and specialty if given) in the right zone, and supplies are all available. Supplies are consumed at start, priced with `getMod('supplyCostMult')`. The code is generic over `SlotKind`, `Zone` and `Role` (a test uses a hand-made condition with imaging, lab and theatre steps), so later content packs need data only
  - [x] Step duration = `durationMin * getMod('stepDurationMult') * getMod('stepDurationMult:<slotKind>') / staffSpeedMult(staff)` (the last is the T-007 function)
  - [x] Emergency steps progress only while their staff are present (fatigue slows them). Ward steps progress only when the bed is covered (T-013 `coveredBeds`: one ward-post nurse per `wardCoverage + getMod('wardCoverageBonus')` beds). A ward step's `staff: [{nurse, 1}]` entry means **coverage, not exclusive occupation**: the nurse is not reserved or marked busy for the step, so the same nurse can cover several beds and still do other ward work. Ward steps therefore do not wait for an "idle nurse" via `findIdle`; they wait for coverage
  - [x] Step end frees staff and slot, and moves on to the next step (the patient goes to `recovering` in a bed). Final step completion discharges the patient, pays income (times `getMod('incomeMult')`) and adds reputation (times `getMod('reputationGainMult')`). Events fire
  - [x] When a patient's first step starts, call T-012's `markSeen` (feeds the care-availability metric)
  - [x] Supplies shortage blocks the step and sets a flag used by strain. Tests for all four starter conditions end-to-end with a handful of ticks

### T-015: Economy
- owner: gameplay-dev
- status: done
- depends: T-014
- files: src/gameplay/sim/economy/**, tests/sim/economy/**
- interfaces: `orderSupplies` command, DayStats
- acceptance:
  - [x] `economy/module.ts` registers (order 70). `orderSupplies` charges batches x 10 x unit cost x `getMod('supplyCostMult')`, delivery after `supplyDelayMin * getMod('supplyDelayMult')` (`suppliesDelivered` event, `supplyOrderEta` in the snapshot). Insufficient funds fails
  - [x] Day rollover pays wages (times `getMod('wageMult')`) for permanent staff, adds the current tier's `dailyGrant` (`tierConfig`), emits `dayEnded` with real stats and resets day stats
  - [x] Debt below the current tier's `-debtLimit` raises the `debt` alert, and collapse is handled by T-016
  - [x] Tests for charges, delivery timing, and day rollover maths
- review: PASS (2026-11-27). Verified with temp tests (deleted): over 5 days with all real modules, sum(income-costs) equals funds delta exactly, per day too; call-in charged once; discharge income once; multi-order delivery clamps to cap; pre-module restore and determinism. The debt/suppliesLow alerts are raised by strain (debt at funds < 0, collapse below -debtLimit). Notes for T-018: the balance test measures Days 2-5, but T-018 targets Days 3-10, and the competent net rises over time (seed 1 day 4 +1179, seed 5 day 5 +1368), so the Days 3-10 average may go above 900. Seed 3 is thin (avg +354). The reviewer fixed the `withProposed` doc comment (it mutates in place).

### T-016: Strain and collapse
- owner: gameplay-dev
- status: done
- depends: T-007, T-010, T-079
- files: src/gameplay/sim/strain/**, tests/sim/strain/**
- interfaces: StrainConfig, Alert, `collapsed` event
- acceptance:
  - [x] `strain/module.ts` registers (order 80). Strain per GDD 4.4 (over-capacity waiting, acuity-1 overdue, exhausted staff, supply-blocked steps, death spikes, recovery, times `getMod('strainRateMult')`) computed from `SimState`, clamped to 0-100
  - [x] `collapseCountdownMin` runs while strain is 100, resets when it drops. At 0: `status = 'collapsed'`, `collapsed` event with cause. Debt (below the current tier's debt limit) also collapses. After collapse `step()` is a no-op for game logic (the tick still increments)
  - [x] Alerts (`strainHigh` at 85, `acuity1Waiting`, `suppliesLow`, `staffExhausted`, `debt`) raised and cleared with events and no duplicates
  - [x] Pure-function tests with hand-built states
  - [x] `decorateSnapshot` sets `snapshot.strainLevel` (`'critical'` at `StrainConfig.criticalAt`, `'warn'` at `warnAt`, else `'ok'`; thresholds from config only, boundary tests at 59.99/60/84.99/85). `strainHigh` alert uses the same thresholds
  - [x] Debt collapse threshold uses the current tier's `debtLimit` (`tierConfig`). Report the idle-player funds curve (funds per day for an IdleBot over 6 days) so T-018 can tune it (GDD 4.5 measured gaps)
- review: PASS (game-reviewer). Verified: 19 strain tests, tests/sim green twice, check:layers OK. Death delta counted exactly once across the order-89 dayStats reset (temp hand-built and integration tests). Seed-4 Day-1 idle collapse is balance, not a bug: no admissions, so untreated patients die (6 deaths x deathSpike 8 = 48) while waiting stays above seats/2 from ~10:00, so recovery never applies; strain hits 100 at 20:02 and holds (waiting 6-7, rise >= 0) for the 60-min grace. Idle funds curve (default staff, manual policy, economy at T-015 state, seeds 1/2/3/5): end of Days 1-6 = 1180, 860, 540, 220, -100, -420 (-320/day; debt collapse at -2000 would be about Day 11). Handed to T-018.

### T-017: Simulation integration
- owner: gameplay-dev
- status: done
- depends: T-011, T-012, T-013, T-014, T-015, T-016
- files: src/gameplay/sim/core/**, src/gameplay/sim/index.ts, tests/sim/integration/**
- interfaces: ISimulation (full), module order in ARCHITECTURE.md section 6
- acceptance:
  - [x] `Simulation.step` runs the registered modules in the documented order through the pipeline. All commands from section 5 that M1 modules own (`admit`, `setPolicy`, `setPost`, `restStaff`, `orderSupplies`, `callInStaff`, `setSpeed`, `startNextDay`) work end-to-end via `dispatch`. M2 commands return `invalidState` until their module registers. The `market` step is a no-op hook until T-028
  - [x] `startNextDay` resumes after `dayEnded` (the sim auto-pauses at the day end: `speed = 0` plus a snapshot flag `awaitingNextDay`). Report any contract deviation to the planner
  - [x] Determinism test (seed + command log, 3 days) passes. A step with 40 patients and 12 staff takes under 1 ms (benchmark test with a generous 5 ms CI bound), and the average tick over a 10-day run is under 0.1 ms in the benchmark report
  - [x] Serialize/restore mid-run, then continue: identical to an uninterrupted run (also across a day boundary)
  - [x] **Bounded state**: after a 30-day run the serialised state is under 100 KB and the patient array is bounded (test)
  - [x] A "state shape" test snapshots the key tree of the serialised state, so a shape change without a `SIM_VERSION` bump fails the test
- notes: also exposes `createSimulation` and the `SimFactory` from `src/gameplay/sim/index.ts`.
- review: PASS (2026-11-27). The reviewer fixed the state-shape test (tests/sim/integration/integration.test.ts and its snapshot). As delivered it pinned no patient fields (`patients[]` was empty at tick 1200 on seed 9) and only `[]:string` for the ext/rng ids. It now merges keys across all array elements, requires patients, pins module/RNG ids, and checks a committed `SHAPE_HASH_BY_VERSION[SIM_VERSION]` that `vitest -u` cannot overwrite. Follow-ups: (1) `core/pipeline.ts` `unhandledCommands` still lists the core-handled `startNextDay`/`continueEndless`, so a future "nothing unhandled" check can never pass. Exclude LIFECYCLE_COMMANDS and update tests/sim/core/core.test.ts:211. (2) `index.ts:4` doc typo ", ;". (3) The T-025 day-end notes are in the review report.

### T-018: Autoplay bots and short balance scenarios
- owner: gameplay-dev
- status: done
- depends: T-017, T-028
- files: src/gameplay/bot/**, tests/sim/scenarios/short/**, config/conditions.json, config/sim.json, config/staff.json, config/arrivals.json, config/economy.json, config/strain.json, config/market.json, config/rivals.json
- review: PASS 2026-11-27 (game-reviewer). `tests/sim` green twice (246/246), `npm test` 618/618 (includes the user-approved loosened strain tests (a)/(a2)), typecheck, check:layers and smoke OK. Bots use only public dispatch/getSnapshot/events with no state writes; decide every 10 runner ticks; behaviours discovered by glob; day-end handled by startNextDay plus one step. Temp runs (deleted) on seeds 1-5: SaneBot survives, start rank 3 -> rank 1 from Day 1 (score about 99 vs rivals about 65); avg net Days 3-10 is 647/898/610/734/794, deterministic (identical on re-run), seeds 6-12 are 608-800, so seed 2 at 898 is not luck but is close to the edge; max funds 6.3k-8.6k vs 30-day costs about 54k-59k. IdleBot is last on every day; funds 170/-460/-1090/-1720 on all seeds (no admissions); debt collapse on Day 4. Win flow override test verified. Reviewer fix: the extra-behaviour test now uses `createSaneBot([extra])` (it previously bypassed it). Follow-ups for the planner: (1) GDD 4.4 still says debtLimit 2000 at tier 1, but it is now 1500, which the idle Day-4 debt collapse needs (2000 would be Day 5). Sync the GDD and progression tier 1. (2) Stale comment at tests/sim/integration/integration.test.ts:195 says "strain recovery 0.1", but it is 0.03. (3) Win/runaway risk (T-040/T-074/T-037): a no-upgrade SaneBot wins on Day 154 (seeds 1 and 3, wonCount 1), with funds about 122k at the win, and passes 30 days of costs around Day 70. Rivals stay at about 66 for 160 days. (4) Surge sensitivity (T-037): at 2x arrivals (3.0/h) SaneBot collapses from strain on Day 5 for seeds 2 and 3 with 5-7k EUR banked. At 1.5x (2.25/h) strain stays at about 0. Recovery 0.03/min still clears about 20 strain overnight (seed 1 at 3.0/h: 21 -> 0).
- interfaces: ISimulation, Command
- acceptance:
  - [x] `src/gameplay/bot/` has `IdleBot`, `SaneBot` (acuity policy, orders supplies at 30%, keeps staff posts balanced, calls in staff on high strain) and a `runBot({config, seed, days, bot, overrides})` helper that returns per-day stats, league ranks, win day and the average tick time. Bots decide at most once per 10 ticks. SaneBot behaviours live in `bot/behaviours/*.ts` and are discovered by `import.meta.glob`, so later tasks add behaviours without editing shared files
  - [x] **Short horizon (CI):** `SaneBot` survives 10 days on 5 different seeds
  - [x] League (M1, 2 rivals): `SaneBot` finishes Day 10 with a better rank than it started with and ahead of at least one rival on at least 4 of 5 seeds. `IdleBot` is ranked last whenever the league is read
  - [x] `IdleBot` (does nothing) collapses before the end of Day 4 on every seed, and is not collapsing on Day 1 (the player gets a grace period). **Funds curve (GDD 4.5)**: the idle player's funds are negative by the end of Day 3 on every seed (measured today: 0 is reached only around Day 4-5 with `startFunds` 1500). Tune `startFunds`, `dailyGrant`, wages or condition income in the listed config files
  - [x] **Economy not too generous (GDD 4.5)**: `SaneBot` at tier 1 nets roughly +300 to +900 EUR per day averaged over Days 3-10 (measured today: about 3,990), on every seed, and funds never exceed 30 days of costs. Tune `income` in `config/conditions.json` (add it to this task's files) or wages and grants, keeping the T-010 tests green
  - [x] Win flow test with a test-only market override (`winRounds: 1, roundDays: 2, minDayForWin: 1, minWinScore: 0`): a bot that reaches #1 triggers `won` exactly once, the sim then ignores steps until `continueEndless`, and play continues
  - [x] A report function (`formatReport(seed, days)`) is exposed and tested, including league rank per day. The script file `scripts/sim-report.mjs` is added by T-025
  - [x] Tuning changes (if any) are only in the 5 listed config files and are documented in the report. M1 does not need a real win (tier 1 has no upgrades), only a visible climb. Full win balance is T-040

### T-019: Isometric ward view: furniture, patients, staff, bars
- owner: graphics-dev
- status: done
- review: PASS (2026-11-27). Tests are green, check:layers is OK, tsc, build and smoke are green, and a Playwright probe showed no errors. The reviewer fixed 2 per-frame allocations: `WardView.place` now projects through a scratch `{x,y,z}`, and the `FrameStats` GL wrapper uses fixed args instead of `...args` and `apply`. Follow-ups: the `sweep()` array literal and Map entry destructuring allocate per frame; the GL draw wrapper is installed in production builds too (gate it behind DEV or `?stats`); `iso/entityPosition.ts` has dead `patientPosition`/`staffPosition`.
- depends: T-005, T-010, T-079
- files: src/graphics/ward/**, src/graphics/floor/**, src/graphics/PixiRenderer.ts, src/graphics/dev/**, tests/graphics/ward/**, tests/graphics/floor/**
- interfaces: IRenderer.render, PatientView/StaffView/SlotView, `DepthLayer` and iso helpers from T-005, `RenderConfig.postWaypoints/restWaypoint/corridorWaypoints/walkSpeedMps` (T-079)
- acceptance:
  - [x] **Agent positions follow ARCHITECTURE.md section 6c "Agent positions"**: a pure function `agentTarget(view, snapshot, layout, render)` returns the world target for corridor patients (queue along `corridorWaypoints`), idle, moving, busy and resting staff, and new arrivals (entrance). The drawn position walks toward the target at `walkSpeedMps` (renderer-local position map, pruned for removed ids). Tests cover each case, including a corridor patient getting a seat and a staff `moving` after `setPost`
  - [x] `palette.floorAlt` is used (alternate tile tint on the floor in `src/graphics/floor/**`) or removed from `config/render.json` and its test, whichever the implementer prefers, reported in the notes
  - [x] The vignette uses `snapshot.strainLevel` and `snapshot.strain` (no hard-coded 85)
  - [x] A dev/perf stats hook exposes draw calls (Pixi renderer info) and the FPS average through `window.__game.renderStats()` when present (or a `getRenderStats()` on `PixiRenderer`), used by the smoke screenshot test to log them. No budget failure yet (T-054)
  - [x] Slots as extruded box primitives built from `LayoutConfig` for every `SlotKind` (bed: 1x2 tiles, bay: 2x2 with a low partition, seat, triage desk, plus generic boxes with a kind colour for the later kinds so content packs show up without code), each added to the `DepthLayer` with the furniture kind order. Locked slots hidden. Progress bar above the slot for the current step and an "uncovered bed" marker
  - [x] Patients: small extruded markers, shape by acuity (triangle, diamond, circle), a stability ring (green/amber/red), a small condition letter. They move smoothly (lerp in world space, projected each frame, not lerped in screen space) between the entrance, seat, bay, bed. Dead or walked-out patients fade out. A patient in a bed sorts in front of the bed
  - [x] Staff: coloured capsule markers labelled by role letter (D, N, S, T), a fatigue bar, colour by post, a visible link line to their current patient when busy
  - [x] Depth sorting is correct while agents walk diagonally past furniture (a pure test over scripted positions checks the order from `depthKey`). `DepthLayer` re-sorts only when something moved
  - [x] Corridor overflow area is shown and a strain vignette overlays the canvas at strain 85+ (alpha from a pure function with tests)
  - [x] Screenshot test via the smoke harness shows the populated ward after 600 ticks (zoomed and unzoomed look readable)
- notes: (graphics-dev) agentTarget/TargetContext in `src/graphics/ward/agentTarget.ts`; `palette.floorAlt` is used (floor/style `altFactor`); stats via `PixiRenderer.getRenderStats()` and `globalThis.__renderStats()` (App can forward it as `window.__game.renderStats`); screenshots `artifacts/screenshots/T-019-ward.png` and `T-019-ward-zoom.png`; screenshot criterion verified with a Playwright probe at 2000 ticks because `npm run build`/smoke was blocked by unrelated `src/gameplay/sim/market` type errors at the time. Also fixed T-026 review items (tap button/slop, cached plan rect). `iso/entityPosition.ts` placeholders `patientPosition`/`staffPosition` are now unused (outside this task's files).

### T-020: Isometric picking, selection and VFX
- owner: graphics-dev
- status: done
- depends: T-019
- files: src/graphics/interaction/**, src/graphics/vfx/**, tests/graphics/interaction/**
- interfaces: IRenderer.onPick, setSelection, handleEvent, iso helpers (ARCHITECTURE.md section 6c)
- acceptance:
  - [x] Click a patient/staff/slot emits `onPick`, with empty space emitting null. Hover highlight. A selected entity gets an outline (a diamond footprint ring for slots). Pointer coordinates go through the Pixi world container inverse so picking stays correct under any pan/zoom from T-026
  - [x] Picking rule (pure function `pickAt(screenPt, entities, iso)`): candidates are the entities whose marker bounds (agents) or footprint diamond/box (slots) contain the point, the **topmost by `depthKey` wins**, agents beat furniture at equal key, otherwise the tile under the cursor maps to a slot or null. Tests: overlapping agent and bed, two agents on a diagonal, click on a tile edge, click outside the plan
  - [x] Floating text on `patientDischarged` ("+income", formatted by the passed-in `Translate`/format helper), a red flash on `patientDied`, and a pulse on acuity-1 arrival
  - [x] VFX are object-pooled (no per-event allocation growth in a 1000-event test)
- review: PASS (QA 2026-11-27). Reviewer fixes: hover now clears on stage `pointerleave` (PixiRenderer.ts init, it was sticky when the pointer left onto the HUD or out of the window), and the hover outline fallback changed from white at 0.55 to #3a7ca5 at 0.9 (highlight.ts:15,17) because white was invisible on the light floor and the beds. Playwright probe: the selection survives right-drag and middle-drag, a left-drag does not pick, and an empty click clears. Follow-ups: add `palette.hover` to render.json; replace the `t('lang.fi')==='Finnish'` language sniff with an explicit locale; reuse PickBox objects in `WardView.collectPickBoxes`; hoist the per-frame `step` closure in `vfx.update`.

### T-021: HUD live data and alerts
- owner: ui-audio-dev
- status: done
- depends: T-006, T-079
- files: src/ui/hud/**, src/ui/shell/hudModel.ts, src/ui/i18n/strings/hud.ts, tests/ui/hud/**, tests/ui/shell/hudModel*.test.ts
- interfaces: WorldSnapshot (including `strainLevel`), Alert
- notes: built and tested against mock snapshots (contracts only). **The strain level comes from `snapshot.strainLevel`**: delete the hard-coded `STRAIN_WARN_AT`/`STRAIN_CRITICAL_AT` and the local `strainLevel()` in `src/ui/shell/hudModel.ts` (map `'ok'|'warn'|'critical'` to the existing CSS classes and `hud.strain.*` strings), and update the existing hudModel tests. The `T-079` snapshot default is `'ok'`. Strings in `strings/hud.ts` with both `en` and `fi`. The rank badge slot belongs to T-029.
- acceptance:
  - [x] Top bar shows real values, with strain colouring from `snapshot.strainLevel` (amber `warn`, red `critical`, thresholds live in `config/strain.json`) and a collapse countdown when at 100
  - [x] Alert strip shows active alerts, with severity styling and an icon plus text (not colour alone)
  - [x] Event log (last N lines) fed from SimEvents with i18n templates in both languages (including `rankChanged`, `roundEnded`, `won`, `tierUnlocked`), re-rendered correctly when the language is switched
  - [x] A small "saved" indicator (text "Saved, Day N" fading out) driven by a `UiApi`-free `ui.notify('saved', {day})` call from the app, and a play-time readout in a tooltip on the clock
  - [x] Unit tests for the alert ordering and for the template parameters (formatting itself is T-006's `format.ts`)
- review: PASS (game-reviewer). Reviewer fixes: alert strip given aria-live=polite (index.ts), burst-limiter `recent` array capped at burstMax (logModel.ts, it grew without bound under a warn/critical-only stream), two Finnish collapse lines reworded (hud.ts). Follow-ups for the planner: T-025 mounts the HUD from App.ts; when the log is full, evict info lines before warn/critical ones; the alert strip goes display:none when empty, which hurts live-region announcements; the per-frame alertsSignature string allocation.

### T-022: Queue, staff and action panels
- owner: ui-audio-dev
- status: done
- depends: T-006
- files: src/ui/panels/**, src/ui/i18n/strings/panels.ts, tests/ui/panels/**
- interfaces: UiApi.dispatch, Command, Selection
- notes: built and tested against mock snapshots. All strings in `strings/panels.ts` with `en` and `fi`. Money via T-006 `formatMoney`. The staff roster must cope with up to 40 staff (scrolling list, grouped by post), because later tiers grow the team.
- review: (PASS, 2026-11-27, attempt 2) All 4 items fixed and verified: canRest/canReassign mirror the sim exactly (idle only, display-only), restStaff/setPost results go to the status line, and a rejected setPost reverts the select even when focused. The post select and Rest use aria-disabled plus a title, with no native disabled. Zero mutations for identical/deep-cloned 40-staff snapshots (the reviewer probed running, paused and empty-queue cases). The setCosts contract is documented in index.ts and the Finnish fixes are in. Reviewer fix: QueuePanel Admit title now gives a reason when disabled (panels.reason.state / panels.queue.empty) rather than always the hint. Follow-up: T-025 must call setCosts with modified costs.
- review-1: (FAIL, 2026-11-27) Command payloads, policy sort, glyph+number acuity, focus-keeping row reuse, Finnish incl. "Kiireetön" and 40-staff in-place patching are good; tests and check:layers pass. Fix before re-review:
  1. `src/ui/panels/viewModel.ts` `canRest`/`canReassign` duplicate a sim rule and disagree with it: `staffing/module.ts:84` rejects `setPost`/`restStaff` unless `state === 'idle'`, but the UI enables Rest and the post select for `busy`/`moving`. Clicking Rest on a busy, tired nurse (the usual case) silently does nothing. Expected: do not re-implement the rule (or mirror exactly `idle` and note it as display-only), and in every case surface the `CommandResult` of `restStaff`/`setPost` in a status line like the queue/actions panels (`StaffPanel.ts` ~L95 and ~L99 ignore the return value). On a failed `setPost`, revert the select to `s.post` right away (`StaffPanel.ts` patch only resets it when it is not focused, so a focused rejected select keeps showing the wrong post).
  2. Accessibility: the post `<select>` uses native `disabled` (`StaffPanel.ts` patch, `e.post.disabled = ...`), which removes it from the tab order and gives no reason. The Rest button gets `aria-disabled` with no reason (`setEnabled(e.rest, ...)` without a reason). Expected: `aria-disabled` plus a `title`/visible reason on both, still focusable, with the change/click ignored when disabled.
  3. Hot path: an identical snapshot still causes 4 DOM writes per `update` (MutationObserver probe). `QueuePanel.update` calls `setEnabled(this.admit, ..., hint)` (which sets `title` to `''` when enabled) and then `setAttr(title, hint)`, so the title toggles twice every frame. `this.empty.hidden = ...` in QueuePanel and StaffPanel writes the attribute every frame. Expected: one `title` write (hint when enabled, a real reason such as `panels.queue.empty` / `panels.reason.state` when disabled) and `if (empty.hidden !== x) empty.hidden = x`. Add a DOM test that asserts zero mutations for an identical 40-staff snapshot.
  4. Minor: call-in cost/affordability uses the base `callInCostByRole`, but the sim charges `callInPrice` (x `callInCostMult`). Document that T-025 must feed modified costs via `setCosts`, or flag the need for a snapshot field. Finnish polish: `panels.inspector.staff` 'Hoitajat' should be 'Henkilökunta' (doctors are included), `panels.inspector.state` 'Tekeminen' should be 'Tilanne', `panels.inspector.occupant` 'Käyttäjä' should be 'Potilas', and `panels.staff.temporary` 'Keikka' should be 'Sijainen'.
- acceptance:
  - [x] Left panel: the waiting list (acuity icon, condition, stability bar, wait), sorted by policy, with click-to-select and an **Admit** button (also hotkey A and Tab to cycle), and a policy selector
  - [x] Right panel: staff roster with a post toggle (Emergency/Ward, extended by the zones that exist in the snapshot), fatigue bar, and a Rest button. Actions: Order supplies (+1 batch), Call in doctor/nurse, with costs shown and disabled when unaffordable
  - [x] Inspector shows the selected patient/staff/slot details
  - [x] Pure view-model functions (sort, enable/disable rules, grouping) have tests. Every control is reachable with the keyboard

### T-023: Menus, day summary and victory
- owner: ui-audio-dev
- status: done
- depends: T-006
- files: src/ui/menus/**, src/ui/i18n/strings/menus.ts, tests/ui/menus/**
- interfaces: IUi.showScreen, UiApi (`newGame({seed, hospitalName})`, `saves`, `playTimeMin`)
- acceptance:
  - [x] Main menu: New game with seed field and a **hospital name** field (max 32 characters, trimmed, empty uses the localised default "Kaupunginsairaala" / "City Hospital", confirmed by the user), **Continue** button (enabled when `saves.list()` is non-empty, shows hospital name, day and play time of the newest save), language switch, the Helsinki league goal in one sentence
  - [x] Pause (with **Save game** to a chosen manual slot via `saves.saveNow`, showing overwrite confirmation), Day summary (treated/died/walked out/income/costs/net, league rank and rank change, total play time, **Next day** button dispatching `startNextDay`), Game over (cause, stats, final rank, **Load last autosave**, Retry/Menu)
  - [x] **Victory** screen: shown on `showScreen('victory', data)` with the final league table (simple list: rank, name, score), day, rounds at #1 and **real play time**, and **Continue (endless)** dispatching `continueEndless` or Main menu
  - [x] Focus is trapped within the overlay and Esc resumes pause. All text via i18n (strings in `strings/menus.ts` with both `en` and `fi`)
  - [x] View-model tests for the summary (net, avg wait formatting, hospital name sanitising) and for the Continue label. The full slot list screen is T-077
- review: PASS (QA). 171 ui+config tests, check:layers OK. View-only (all actions via UiApi intents). Reviewer fixes: fi strings `menu.hospitalName.hint`, `menu.day.walkedOut` ("Poistuneet hoitamatta"), `menu.save.fail`. T-025 notes: `clear()` does not restore focus (focus the canvas host/top bar after resume/startNextDay); menu focus trap pulls focus out of the league dialog if both are open (see T-029 review).

### T-024: Audio cues wired and mixed
- owner: ui-audio-dev
- status: done
- depends: T-009
- files: src/audio/**, tests/audio/**
- interfaces: IAudio
- review: (PASS, 2026-11-27) 30/30 audio tests pass. Arrival max 1 per 2 s, alarm (acuity 1) breaks through the shared group but not vice versa, death/discharge bursts throttled, stolen voices stop and disconnect, blocked ctor/rejected resume stay silent and retry, and the settings store survives throw/corrupt. The reviewer fixed: `backend.ts` noise BiquadFilter was not disconnected on finish/stop (5 nodes created, 4 disconnected), and `manager.ts` constructor turned a corrupt non-number stored volume into 0 (silent); it now keeps the default.
- acceptance:
  - [x] Cue designs tuned (distinct pitch/rhythm for arrival, alarm, discharge, death, supplies low, collapse, rank up, rank down, victory), with throttling (max 1 arrival cue per 2 s)
  - [x] Volume buses persisted via ISettings (localStorage wrapper in `src/audio/settingsStore.ts`)
  - [x] Unit test for throttling with a fake clock

### T-025: M1 integration: full loop wired and playable
- owner: engine-dev
- status: review
- depends: T-017, T-018, T-019, T-020, T-021, T-022, T-023, T-024, T-026, T-028, T-029, T-036, T-008, T-081
- files: src/app/**, src/main.ts, scripts/smoke/**, scripts/sim-report.mjs, tests/app/**
- interfaces: all
- acceptance:
  - [x] Menu starts a new game (seed and hospital name passed to `SimFactory.create`), and the full loop is playable in the isometric view. Renderer pick events feed `ui.setSelection`. Sim events feed audio, the renderer VFX and the log
  - [x] Day end shows the summary (with league rank) and pauses. Collapse shows Game over. `won` shows Victory, **Continue** resumes endless play. Retry works, with the state fully reset
  - [x] **Save/load wiring** (`src/app/saveHooks.ts`) using T-036: autosave into the 3-slot ring at each day end, on tab hide and every 5 real minutes while playing, a milestone save on `tierUnlocked`, manual save from Pause, Continue loads the newest save, Game over offers the last autosave. Real play time is tracked (Playing state only) and stored in the envelope. After load the HUD, league, renderer and audio show the restored state with no console errors
  - [x] Language switch works live in menus, HUD, panels, league and the room labels in the canvas, and persists after reload. `tests/app/i18nCoverage.test.ts` fails if any config `nameKey`/`labelKey`/`descriptionKey` is missing in `en` or `fi`
  - [x] `npm run smoke` plays 2 days with a scripted command list via `window.__game`, saves, reloads the page, continues and checks the day and funds match, and screenshots menu, mid-day (iso view), league panel, day summary and game over (forced via an idle run), in `?lang=en` and once in `?lang=fi`. No console errors
  - [x] The smoke run prints a perf line from the renderer stats hook (T-019): average FPS and draw calls at mid-day, as information (no failure threshold until T-054)
  - [x] `npm run sim:report -- --seed N --days D` prints a per-day stats table with league rank using SaneBot (run via vite-node)
  - [ ] CLAUDE.md Commands updated with `sim:report` (outside T-025 files: orchestrator to add the line given in the report)
- notes: also the milestone gate for the reviewer: a human can play Day 1-10, understand the loop, see their rank in the league, switch between Finnish and English, close the tab and resume. A true win is not expected in M1 (tier 1 only), the win flow is covered by the T-018 override test.

### T-026: Isometric camera: pan, zoom, fit
- owner: graphics-dev
- status: done
- review: PASS on re-review (2026-11-27). Fix 1: `onPointerTap` picks only for button 0 and when the pointer moved 4 px or less (Math.hypot, no allocation). A Playwright probe confirmed that right-drag, middle-click, a 30 px left drag and pointer-up outside the window all keep the selection, a left tap on empty space clears it, and a touch tap selects. Fix 2: `cameraView()` writes a reused object, and the plan rect is cached in buildStatic, which runs on tier change. Arrow keys only and no F binding, per DECISIONS. The acceptance text "WASD/arrows" is superseded by that decision.
- earlier review: FAIL (2026-11-27). Camera maths, tests, listeners and screenshots are all good. The remaining problems are in the T-026 wiring in PixiRenderer.ts, so they need coordinating with T-019, which is editing that file now.
  1. src/graphics/PixiRenderer.ts:90 `onPointerTap` picks on every button. Pixi v8 dispatches `pointertap` for right and middle buttons too (node_modules/pixi.js/lib/events/EventBoundary.mjs:621). So each right or middle drag pan ends with handleTap at the release point, and App.ts:105 then calls select(hit or null). Panning changes or clears the selection. Fix: read `ev.button` and return unless it is 0 (left only). Also skip the tap if the pointer moved more than a few px since pointerdown. Add a test or smoke check: select a patient, right-drag pan, and confirm the selection is kept.
  2. Minor: src/graphics/PixiRenderer.ts:284 `cameraView()` says it is a "reused object" but calls planScreenRect each time, which allocates a new rect plus a `pts` array and `s`. clamp() calls it on every panBy, so it allocates every frame while a key pan is held. Fix: cache the rect in buildStatic(tier) and in the bounds change, and have cameraView() only write hostW and hostH.
  Note, not blocking: F is handled twice. CameraController.onKeyDown does fitToView, and the UI keymap does resetCamera, which runs refit plus render. Both are idempotent, so this is harmless, but one owner should handle it. Prefer the UI keymap and remove `k === 'f'` from the camera.
- depends: T-005
- files: src/graphics/camera/**, tests/graphics/camera/**
- interfaces: ICameraController stub from T-005, `IRenderer.resetCamera`, `RenderConfig` zoom/pan keys
- acceptance:
  - [x] Wheel zoom centred on the cursor within `[zoomMin, zoomMax]` (0.35 to 2), drag-pan with right or middle mouse, WASD/arrows pan at `panSpeedPxPerSec` (ignored while a text input has focus), F or `resetCamera()` fits the plan to the host
  - [x] Pan is clamped so that the plan always stays at least partly in view. Pure functions (`zoomAt`, `clampPan`, `fitToView`) have unit tests, including the cursor-anchored zoom invariant (the world point under the cursor does not move). Plan bounds are an input (they grow with tier)
  - [x] Replaces the T-005 stub. Picking and VFX positions stay correct (they use the world container transform), checked by a test of `screenToWorld` through a camera transform
  - [x] Smoke screenshot at zoom 0.5, 1 and 2 shows no clipping artefacts
- notes: left click is reserved for picking, so panning must not use it.

### T-027: Market core: metrics, rivals with stages, league and win tracker
- owner: gameplay-dev
- status: done
- depends: T-007, T-010
- files: src/gameplay/sim/market/score/**, src/gameplay/sim/market/rivals/**, src/gameplay/sim/market/league/**, tests/sim/market/score/**, tests/sim/market/rivals/**, tests/sim/market/league/**
- interfaces: MarketConfig, RivalConfig, Metrics, LeagueEntry (ARCHITECTURE.md section 5, 6b)
- acceptance:
  - [x] `score/`: `computePlayerMetrics(input, cfg)` implements the five formulas of GDD 4.8 (tests with hand-built inputs: perfect, empty window gives neutral values, deaths lower quality, debt-edge funds lower finance, finance uses the per-tier `fundsTarget` and `dailyNetRef`), and `compositeScore`
  - [x] `rivals/`: `initRivals(cfg)`, `activeStage(rival, day)`, `stepRivals(states, cfg, rng, ctx)` per GDD 4.8 (drift from the active stage, mean reversion, noise from a forked stream, floors/stage ceilings, global ceiling 92, two-way mild catch-up, adapt bonus from stage 4). Same seed gives the same table after 200 days. A fixed number of RNG draws per rival per day (5), regardless of the player, stage or strategy (test: different `playerScore`/`playerMetrics` inputs leave the noise sequence identical)
  - [x] `league/`: `rankLeague(entries)` with stable tie-breaks and `prevRank`, and `WinTracker` (rank 1 increments, otherwise resets, respects `minDayForWin` and `minWinScore`, fires once, state is serialisable)
  - [x] Sanity test with the real `config/market.json` and `rivals.json`: rivals alone (no player) stay within floors/ceilings for **250 days** and none exceeds 92. A multi-stage fixture config tests that a stage change at its `fromDay` changes the drift and the ceiling
  - [x] Pure TypeScript, no `Math.random`/`Date`, imports only contracts and `engine/core` rng
- notes: no dependency on the other sim modules. T-028 wires it into the pipeline as `market/module.ts` (order 90). T-038 adds the remaining rivals and stages as data, so this task must already support N rivals and N stages.

### T-028: Market integration into the simulation
- owner: gameplay-dev
- status: done
- depends: T-017, T-027
- files: src/gameplay/sim/market/module.ts, src/gameplay/sim/market/state.ts, src/gameplay/sim/core/**, src/gameplay/sim/index.ts, tests/sim/integration/**
- interfaces: ISimulation, `MarketSnapshot`, `continueEndless`, `SimEvent` market variants (ARCHITECTURE.md section 6b)
- acceptance:
  - [x] Per tick the market module samples staff fatigue (running average and exhausted share). At each day rollover it builds `PlayerMetricsInput` from the rolling window of `DayStats` (`windowDays` 7, ring of `historyDays`), funds (minus loans), reputation and the samples, steps the rivals with the current day, ranks the league, and emits `leagueUpdated` and `rankChanged`
  - [x] Every `roundDays` (7) days it runs the round end: `roundEnded` event, `WinTracker.onRoundEnd`. On win it sets `status = 'won'`, emits `won`, and the sim ignores game logic steps until `continueEndless` (status back to `running`, `hasWon = true`, no second win)
  - [x] `getSnapshot().market` is complete (league sorted, weights, `daysToRoundEnd`, `roundsAtTop`, `hasWon`), `hospitalName` is set from `SimOptions`
  - [x] `serialize`/`restore` include market state (rivals with stage index, round, tracker, day history). Determinism test over 14 days with a command log is identical, including the league table. Full-sim step benchmark still under the T-017 bound
  - [x] The `dispatch` of `continueEndless` outside the `won` state returns `{ok:false, reason:'invalidState'}`
- review: PASS (QA). I verified: the round ends on the ended day (day % roundDays before day++), roundEnded is emitted before won, and won fires once. Status goes to won without awaitingNextDay, and continueEndless leads to hasWon with no second win. RNG is the `market` fork with 5 draws per rival. The restore test runs with trailDays > 0 for more than 7 days, so the trail easing is exercised. prevRank survives a restore through ext ranks/prevRanks. Notes: (1) after continueEndless the sim resumes straight into the next day with no day-end pause, so T-025 should show the winning day's summary from `dayEnded`. (2) There are hardcoded fallback colours `#5b8fb9` and `#888888` (module.ts:22,47), used only if config lacks the entry. (3) Integration `bounded state` (integration.test.ts:168) has no timeout and runs 4 s alone, so it timed out once under parallel load; add `, 30000`. (4) Wellbeing sampling allocates per sample (`staff.map`, the Set in exhaustedCount) every 20 ticks. This is minor.

### T-029: League table UI and rank badge
- owner: ui-audio-dev
- status: done
- depends: T-006
- files: src/ui/league/**, src/ui/i18n/strings/league.ts, src/ui/i18n/strings/rivals.ts, tests/ui/league/**
- interfaces: MarketSnapshot, LeagueEntry, `Translate`
- acceptance:
  - [x] Top bar **rank badge** (for example "#2 / 3", with an arrow for the last change) mounted into the T-006 slot, opening the league panel (click or key L, Esc closes, focus trapped)
  - [x] League panel: rows sorted by rank with name, composite score, five metric bars (the player's row highlighted, rival colour swatch from config), rank-change arrow plus text (not colour alone), "rounds at #1: n / N" and "next round in D days". The weights line shows how the score is built, and each metric header has a tooltip explaining it (both languages)
  - [x] Rival blurbs (`rival.<id>.desc`) for the M1 rivals live in `strings/rivals.ts` (T-038 appends the others), metric names/explanations and the panel text in `strings/league.ts`, both `en` and `fi`. Rival and hospital names are not translated
  - [x] Pure view-model functions (`toLeagueRows`, rank delta, progress text) have tests with mock snapshots, including 3 and 6 rivals and a tie
  - [x] No real brand colours or logos: swatches come from config only
- review: PASS (QA). Real `<table>` with `aria-sort` on sortable headers, arrow plus text for rank change, signature check skips DOM work on identical snapshots (tested). Key L is the keymap `toggleLeague` intent, T-025 must route it to `LeagueUi.toggle()`. Reviewer fixes: moved shared mocks to `tests/ui/league/fixtures.ts` (leagueModel tests no longer run twice), fi `league.badge.tied` ("jaettu sija"), `league.metric.finance.tip`. T-025 notes: close the league on every non-null `showScreen` and ignore `toggleLeague` while a menu screen is up; otherwise the menu trap steals focus from the league (verified in happy-dom) and the league sits beneath the menu modal (later DOM sibling wins in `.slot-overlay`). Esc order itself is safe: the league capture listener closes it first, the next Esc resumes.

### T-036: Save/load core: versioned envelope, slots, migrations
- owner: engine-dev
- status: done
- depends: T-002, T-003, T-007
- files: src/engine/save/**, tests/engine/save/**
- interfaces: ISimulation.serialize, SimFactory.restore, `SaveEnvelope`, `ISaveStore` (ARCHITECTURE.md section 5)
- acceptance:
  - [x] `LocalSaveStore` implements `ISaveStore` over an injectable `Storage` (mock in tests): slots `auto-0..2`, `manual-1..5`, `milestone-0..2`, an index key written after the data (so a failed write never corrupts the index), `list()` with `SaveSummary` (size, compatibility), `newest()`, `delete`. Quota and unavailable-storage errors return `{ok:false, reason}` and never throw
  - [x] `makeEnvelope(sim, meta)` builds the envelope (`saveVersion`, `simVersion`, `contentHash`, `createdAtIso` supplied by the caller, `playTimeMin`, label from the snapshot). `readAndMigrate(text)` runs a migration chain (`migrations[n]`) from older `saveVersion`, rejects `tooNew`, `corrupt` (invalid JSON or missing fields) and `migrationFailed` safely. `nextAutosaveSlot(store)` rotates the ring
  - [x] Round-trip test through a mock storage with a stub `ISimulation`: hospital name, day, playTimeMin, `hasWon` label. A committed fixture `tests/engine/save/fixtures/v1.json` loads. A test fails when `SAVE_VERSION` is unchanged but the envelope shape differs from the fixture's key tree
  - [x] Language and volume are not part of the save (test that the envelope has no settings keys)
  - [x] Note in the report how the real-sim restore equivalence is checked: it is covered by T-017 (restore mid-run) and T-028 (including market state), and T-025 smoke (reload and continue)
- review: PASS (QA). Adversarial load, quota mid-write, index rollback, ring rotation and real SimRestoreError mapping verified. Reviewer fix: `readIndex` now also validates each index entry (rebuilds from slot data instead of returning summaries with undefined fields).
- notes: pure TS, no DOM except `Storage` type. Wiring into the app is T-025. Export/import, quota messaging and fixture upkeep are T-076.

### T-079: Contract delta: strainLevel and renderer position config
- owner: engine-dev
- status: done
- depends: T-002, T-008, T-080
- files: src/engine/contracts/snapshot.ts, src/engine/contracts/types.ts, src/engine/contracts/config.ts, src/engine/contracts/contracts.test.ts, src/engine/config/**, tests/engine/config/**, config/render.json, src/gameplay/sim/core/snapshot.ts, tests/sim/config/render*.test.ts
- interfaces: WorldSnapshot, RenderConfig (ARCHITECTURE.md sections 5 and 6c)
- acceptance:
  - [x] `type StrainLevel = 'ok' | 'warn' | 'critical'` exported from contracts; `WorldSnapshot.strainLevel: StrainLevel` added (readonly like the rest). The sim core's empty snapshot sets `'ok'`. Typecheck and all tests still pass (the T-006 `StrainLevel` type in `src/ui/shell/hudModel.ts` is left alone, T-021 replaces it)
  - [x] `RenderConfig` gains `postWaypoints: Record<Zone, string>` (waypoint ids), `restWaypoint: string`, `corridorWaypoints: string[]`, `walkSpeedMps: number` (metres per real second, JSDoc units), and `config/render.json` gets tier 1 values (emergency to `wp-emergency`, ward to `wp-ward`, the other zones to the nearest existing waypoint for now, `restWaypoint` `wp-staff-room`, corridor `wp-corridor-w`, `wp-corridor-mid`, `wp-corridor-e`, `walkSpeedMps` about 4)
  - [x] A test checks that every `postWaypoints` value, `restWaypoint` and `corridorWaypoints` entry is an id in `config/layout.json` waypoints
  - [x] No other contract is changed. Report the diff in two lines for the planner
  - [x] The T-008 loader schema accepts the four new `render.json` keys (required, since `render.json` is updated in the same task), with a loader test
- notes: small and fast, it only unblocks T-016, T-019 and T-021. It waits for T-008 (the loader schema is edited there) and for T-080 (both edit `src/gameplay/sim/core/**`; the one-line change in `core/snapshot.ts` must not collide).

### T-080: Sim core hardening before the M1 modules
- owner: gameplay-dev
- status: done
- depends: T-007
- files: src/gameplay/sim/core/**, tests/sim/core/**
- interfaces: ModuleContext, SimRestoreError, `setModifierSource`/`clearModifierSource` (ARCHITECTURE.md section 6)
- acceptance:
  - [x] `Simulation` reuses **one `ModuleContext` object per module** (allocated at construction) and only updates `tick` and `isDayEnd` each call, instead of allocating per module per tick. A test (or micro benchmark) shows no per-tick `ModuleContext` allocation, and the 5000-tick determinism and save/restore tests are unchanged. The `module.ts` JSDoc says modules must not retain `ctx`
  - [x] `restore` shape-checks every record it reads (patients, staff, slots, queue, modifiers, market state and ext blocks that the core knows about) and raises `SimRestoreError('corrupt')` with the path for a malformed record (wrong type, missing field, NaN), never a TypeError later. Tests with malformed fixtures for each record type, plus the existing `tooNew`, `unknownId` and `migrationFailed` cases still pass
  - [x] A guard test (grep-style, like the no-`Math.random` test) fails if any file under `src/gameplay/sim/**` other than `core/modifiers.ts` writes to the modifier table directly (it must go through `setModifierSource`/`clearModifierSource`), and a test fails if a `module.ts` reads `getMod`/`tierConfig` at top level (import-cycle rule), where this can be checked cheaply
  - [ ] Optional if trivial: the rafScheduler closure-per-frame noted in the T-003 review is fixed in `src/engine/core` only if the files do not overlap with other running tasks (otherwise leave it)
- notes: dispatch this first among the M1-A sim tasks. Its files are disjoint from the module tasks (`arrivals/`, `patients/`, `staffing/`, `strain/`, `market/score|rivals|league`).

### T-081: Tooling, config guards and tierRateMult removal
- owner: engine-dev
- status: done
- depends: T-008, T-079
- files: scripts/smoke/smoke.mjs, scripts/check-layers.mjs, src/engine/config/**, tests/engine/config/**, src/engine/contracts/config.ts, config/arrivals.json, tests/sim/config/**
- interfaces: ARCHITECTURE.md sections 4, 6c, 8
- acceptance:
  - [x] `smoke.mjs` prints the preview server's captured stdout and stderr when the run fails (and drains the pipes so the child cannot block)
  - [x] `check-layers` handles trailing comments on import lines (for example `import x from 'a'; // note`) and block comments, with tests (a fixture string test) for both. Decide and implement import rules for `src/engine`: `src/engine/**` may not import from `gameplay`, `graphics`, `ui`, `audio` or `app` (it is the base layer, contracts included). Record the rule in the CLAUDE.md layer notes if present
  - [x] Config loader guard: every layout slot, room corner and waypoint satisfies `x + y <= 128` metres (the `depthKey` packing limit), and every `RenderConfig.postWaypoints`, `restWaypoint` and `corridorWaypoints` entry resolves to a layout waypoint. Clear error with file and key. Tests for both failures
  - [x] `ArrivalConfig.tierRateMult` is removed from the contract, from `config/arrivals.json` and from the loader and T-010 tests (no module may read it; `TierConfig.arrivalMult` is the only tier multiplier). `npm run typecheck`, `npm test` and `npm run check:layers` pass
- notes: must finish before T-025, which owns `scripts/smoke/**` afterwards. Does not overlap with M1-A tasks (T-011 reads `tierConfig`, never `tierRateMult`).
- review: PASS (2026-11-27). Follow-ups: (1) depth guard errors for content-pack points report `layout.json` with merged indices, not the pack file; (2) `stripComments` has no regex-literal awareness, so `/[/*]/` gives a false negative (no such case in src today); (3) stale `tierRateMult` comment at `src/gameplay/sim/arrivals/module.ts:6`.

### T-082: UI DOM tests and Finnish wording fixes
- owner: ui-audio-dev
- status: done
- depends: T-021
- files: tests/ui/shell/dom/**, src/ui/i18n/strings/world.ts
- interfaces: IUi, `DomUi`, `TopBar`
- acceptance:
  - [x] DOM tests with `// @vitest-environment happy-dom` for `DomUi` (mount creates all slots, update renders the snapshot, language switch re-renders, `showScreen` toggles the overlay, dispose removes listeners and nodes) and `TopBar` (values, strain level class from `snapshot.strainLevel`, speed buttons call `dispatch(setSpeed)`, FI/EN switch). The default test environment stays `node`
  - [x] Finnish wording: `acuity.3` becomes "Kiireetön" (en "Non-urgent") in `world.ts`, and any other string that shows "standard" as the acuity 3 name follows. Parity test still passes
- notes: `role.technician` is revisited in T-062 when technicians are defined, not here.
- review: PASS. Reviewer added a DomUi speed-button click to `dispatch(setSpeed)` test (TopBar test only covered `onSpeed`).

## M2 Progression systems and tiers 1-3 content (to about Day 75)

#### Parallel batch M2-A (after T-025 and T-036 done; T-038 and T-039 only need T-028)
T-030, T-033, T-038, T-039, T-076 (disjoint files and string files).

#### Parallel batch M2-B (after T-030 done)
T-031, T-032, T-034, T-035, T-060, T-064, T-065, T-077 (also needs T-076 and T-023), T-041 (also needs T-029, T-038, T-039).

#### Parallel batch M2-C (after M2-B)
T-062 (needs T-032), T-073 (needs T-060, T-065).

#### Parallel batch M2-D
T-061 (needs T-031, T-062, T-064), T-066 (needs T-032, T-062). Then T-037 closes M2.

### T-030: Upgrade system, tiers and GrowthBot
- owner: gameplay-dev
- status: todo
- depends: T-025
- files: src/gameplay/sim/progression/**, config/upgrades.json, config/progression.json, src/gameplay/bot/GrowthBot.ts, src/gameplay/bot/behaviours/upgrades.ts, src/ui/i18n/strings/progression.ts, tests/sim/progression/**
- interfaces: `purchaseUpgrade`, UpgradeConfig, TierConfig, `core/modifiers.ts`
- acceptance:
  - [ ] `progression/module.ts` (order 85): `purchaseUpgrade` checks funds, reputation, `requires`, `exclusiveGroup` (taking one locks the others), `repeatableMax`, then applies `unlocks` (slots flip `locked`, conditions become eligible) and registers `effects` as a modifier source. `dailyCost` upgrades charge at day rollover. Emits `upgradePurchased`. State is in `ext`
  - [ ] Tier unlock check at each day rollover: when reputation and `requiredUpgradeIds` of the next tier are met, tier increments, `tierUnlocked` event, plan bounds from `TierConfig`. `config/progression.json` has all 6 tiers (placeholder thresholds: reputation 0, 35, 50, 62, 74, 85) with debtLimit, dailyGrant, plan size, arrivalMult. `progression` snapshot part is filled
  - [ ] `config/upgrades.json` holds the tier 1 upgrades (+bed x2, +bay, +seats x2, supply storage, first permanent doctor and nurse as upgrades, a basic training room prerequisite for tier 2), each with `improves` metrics. Tier names `tier.<n>.name` in `strings/progression.ts` (en and fi)
  - [ ] `GrowthBot` = SaneBot plus a behaviour (`behaviours/upgrades.ts`) buying affordable items in `config.botOrder` order while keeping a reserve of 3 days of costs. Short test: GrowthBot reaches tier 2 within 30 days on 3 seeds and does not collapse. Determinism and previous bot tests still pass
- notes: later systems add their own bot behaviours in `src/gameplay/bot/behaviours/<name>.ts`.

### T-031: Tier 2 "Clinic" content pack
- owner: gameplay-dev
- status: todo
- depends: T-030
- files: config/content/tier2/**, src/ui/i18n/strings/content.tier2.ts, tests/sim/content/tier2/**, tests/sim/scenarios/long/tier2.test.ts
- interfaces: content pack format (ARCHITECTURE.md section 3), UpgradeConfig, ConditionConfig
- acceptance:
  - [ ] Pack with 5 conditions (respiratory distress, abdominal pain, laceration, minor burn, allergic reaction) with steps using imaging and pharmacy slots, **Imaging room** and **Pharmacy** (unlock slots, modifiers: shorter diagnosis steps, cheaper supplies and faster delivery), the **Clinic wing** layout (rooms and slots), about 12 upgrades with prerequisites and one exclusive choice (for example imaging first or pharmacy first), and `botOrder.json`
  - [ ] All names and descriptions in `content.tier2.ts` in `en` and `fi` (parity test passes), no real brand or company names (guard test passes)
  - [ ] Pack validation test (unique ids, references resolve, every upgrade is reachable) and a CI-short scenario: GrowthBot at tier 2 survives 5 more days
  - [ ] Long test (`npm run test:long`): GrowthBot unlocks tier 2 within Day 10-19 on at least 4 of 5 seeds
- notes: data only. If a mechanism is missing, report to the planner instead of editing sim modules.

### T-032: Staff skill, hiring pool and training
- owner: gameplay-dev
- status: todo
- depends: T-030
- files: src/gameplay/sim/hiring/**, config/hiring.json, src/gameplay/sim/core/staffMath.ts, src/gameplay/bot/behaviours/hiring.ts, src/ui/i18n/strings/hiring.ts, tests/sim/hiring/**
- interfaces: StaffView (`skillLevel`, `specialty`, `wagePerDay`, `trainingEndsDay`), `hireStaff`, `trainStaff`, HiringConfig, `CandidateView`
- acceptance:
  - [ ] `hiring/module.ts` (order 65): a candidate pool (size, refresh every `refreshDays`, role, skill 1-5, wage by `skillWageMult`, hire cost times `getMod('hireCostMult')`), `hireStaff` creates a permanent staff member (fails with `insufficientFunds` or `noSlot` when the team limit from upgrades is reached). Candidate names come from a small generated list
  - [ ] Training: `trainStaff` puts the member in `training` state for `durationDays` (they are unavailable), then raises skill by one level. Speed: `staffSpeedMult` = 1 + 0.08 x (skill - 1), fatigue rate lowered by skill. Duration scaled by `getMod('trainingSpeedMult')`, parallel training limited by `getMod('trainingSlots')`
  - [ ] Wellbeing-linked quitting: a staff member at fatigue 100 for several days may quit (`quitRiskPerDayAtLowWellbeing`, from a forked `hiring` stream), with a log event
  - [ ] Wage costs flow into the economy and day summary. GrowthBot behaviour hires when strain is high and funds allow, and trains the lowest-skill staff when quiet. Tests per rule
- notes: specialist roles and specialties arrive in T-062 (this task already stores `specialty`).

### T-033: Ward events
- owner: gameplay-dev
- status: todo
- depends: T-025
- files: src/gameplay/sim/events/**, config/wardEvents.json, src/ui/i18n/strings/wardEvents.ts, tests/sim/events/**
- interfaces: WardEventConfig, `wardEventStarted`/`wardEventEnded`, modifier registry
- acceptance:
  - [ ] Module `events/module.ts` rolls daily from a forked `wardEvents` stream: outbreak surge, supply shortage, staff illness, heat or cold spell, local incident (several acuity 2 arrivals at once). Each event has `minTier`, `chancePerDay` (rising with tier), a duration, a warning `warnMin` before it starts, and applies modifiers while active (so no module edits are needed)
  - [ ] At most 1 active event at a time and a cooldown. Warnings and starts appear in the log (`nameKey`s in `wardEvents.ts`, en and fi)
  - [ ] Tests: determinism, frequency over 200 days within tolerance, and the effects clear when the event ends (modifier source removed). The sim snapshot exposes the active event so the HUD can show it (via the existing `alerts` list with kind `strainHigh`-style info alert, reported to the planner if a new alert kind is needed)
- notes: ward-level events only. Sector-wide market events are T-039. Arrival volume by tier is data in `config/arrivals.json` and is tuned in T-037.

### T-034: Upgrade shop UI, tier display and phase card
- owner: ui-audio-dev
- status: todo
- depends: T-030
- files: src/ui/shop/**, src/ui/i18n/strings/shop.ts, tests/ui/shop/**
- interfaces: UpgradeConfig, `ProgressionSnapshot`, `purchaseUpgrade`
- acceptance:
  - [ ] Shop panel lists upgrades by category (capacity, rooms, staff, operations, efficiency) with cost, reputation gate, prerequisites, effect text, exclusive-choice warning ("choosing this locks X") and reason when disabled, and purchases via dispatch. Strings in `strings/shop.ts`, `en` and `fi`
  - [ ] Tier progress shown in the HUD (current tier name, reputation and required upgrades for the next tier). Effect text names which league metric an upgrade tends to improve
  - [ ] **Phase card** shown on `tierUnlocked`: new rooms, treatments and systems, a "try this next" hint, current league rank (a modal using T-023's overlay helper, dismissible)
  - [ ] View-model tests for the availability and sorting logic, and a "what next" hint list (cheapest affordable or next missing requirement)

### T-035: Room unlock visuals (isometric, tiers 1-3)
- owner: graphics-dev
- status: todo
- depends: T-030
- files: src/graphics/rooms/**, tests/graphics/rooms/**
- interfaces: SlotView.locked, LayoutConfig, iso helpers
- acceptance:
  - [ ] Locked areas drawn as dimmed floor diamonds with a lock hint (text via `Translate`). A short build-in animation on unlock (walls and boxes rise from z = 0, tile tint fades in). Imaging, pharmacy, lab, HDU and Ward B box visuals with correct depth sorting
  - [ ] The floor, walls and plan bounds are rebuilt when the tier changes (the baked floor cache is replaced, not redrawn per frame)

### T-037: Content balance pass, tiers 1-3
- owner: gameplay-dev
- status: todo
- depends: T-031, T-061, T-032, T-033, T-060, T-064, T-065
- files: config/conditions.json, config/arrivals.json, config/staff.json, config/economy.json, config/strain.json, config/upgrades.json, config/progression.json, config/layout.json, config/content/tier2/**, config/content/tier3/**, tests/sim/scenarios/short/**, tests/sim/scenarios/long/tiers1to3.test.ts
- interfaces: bots
- acceptance:
  - [ ] CI-short: GrowthBot survives 30 days on 3 seeds, IdleBot collapses by Day 4, no economy runaway (funds below 30 days of costs at Day 30), both sides of the market floors hold
  - [ ] Long: GrowthBot reaches tier 2 at Day 10-19 and tier 3 at Day 35-48 on at least 4 of 5 seeds and survives to Day 80. A SaneBot with no purchases never reaches tier 2 by Day 60 (progression matters)
  - [ ] **Economy shape (GDD 4.5)**: at every tier 1-3 a SaneBot nets a modest surplus per day (about 5 to 15 percent of that tier's daily costs, not the about 3,990 EUR/day measured at M0) and an IdleBot goes into debt within 3 days of start. A GrowthBot saves for the next unlock over several days instead of buying it the moment it unlocks. Recorded in the report as a per-tier net-per-day table
  - [ ] Finance arrays in `market.json` are not touched here (T-040). Tuning notes in the report for the planner

### T-038: Full rival roster and staged strategies
- owner: gameplay-dev
- status: todo
- depends: T-028
- files: src/gameplay/sim/market/rivals/**, config/rivals.json, src/ui/i18n/strings/rivals.ts, tests/sim/market/rivals/**
- interfaces: RivalConfig, RivalStageConfig, RivalStrategy
- acceptance:
  - [ ] `rivals.json` expands to 5 **invented** entries: Sinikallio Terveys (steady), Koivuniemi Lääkärikeskus (qualityFocus), Valonkaari Klinikat (costCutting), Pohjantähti Klinikat (aggressiveGrowth) and Merikaari Terveys (steady), neutral colours, `descriptionKey`s, no logos. Each has 6 stages at `fromDay` 1, 13, 41, 76, 111, 146 whose strategies differ across the arc (for example a steady rival turns qualityFocus at stage 4) and whose ceilings follow GDD 4.8 (about 70, 76, 82, 86, 90, 92), with `newsKey` lines for stage changes. The guard test passes
  - [ ] Tests: strategies behave distinctly within a stage (quality-focus leads in quality, cost-cutting leads in finance and trails in wellbeing, aggressive growth has the highest variance across seeds), a stage change is visible in the rival's drift at its `fromDay`, no rival exceeds 92 in 250 days, rivals alone reach composites of 70-76 around Day 40, 78-84 around Day 100 and 82-90 around Day 160 (tolerance bands in tests)
  - [ ] Catch-up and adapt tuned: a player far ahead sees rivals closing in slowly and a one-metric player is countered from stage 4. Strings for all rival blurbs and stage news in `strings/rivals.ts` (`en`, `fi`)
- notes: `strings/rivals.ts` was created by T-029 (done by then).

### T-039: Sector-wide market events
- owner: gameplay-dev
- status: todo
- depends: T-028
- files: src/gameplay/sim/market/events/**, config/marketEvents.json, src/ui/i18n/strings/marketEvents.ts, tests/sim/market/events/**
- interfaces: `marketEventStarted`, `marketEventEnded`, `MarketSnapshot.activeMarketEvent`, MarketEventConfig, modifier registry
- notes: effects on arrivals, costs and wages go through the modifier registry (T-007), so no edits in other modules are needed.
- acceptance:
  - [ ] Events from GDD 4.8 (flu season, sector staff shortage, funding change, rival expansion, price war, and rival poaching from `minDay` 110) with duration in days, a seeded schedule from `rng.fork('market-events')` (a separate sub-stream so adding events does not shift the rival noise), at most one active at a time, a cooldown, and a frequency that rises across the arc (about 1 event per 12 days early, per 8 days late)
  - [ ] Effects are temporary modifier sources and optional rival drift offsets. They never make the player's win impossible (test: with every event active in turn, SaneBot keeps a non-negative rank trend over 20 days)
  - [ ] Event names and news lines have keys in `src/ui/i18n/strings/marketEvents.ts` (`en` and `fi`)

### T-041: League UI depth and market news
- owner: ui-audio-dev
- status: todo
- depends: T-029, T-038, T-039
- files: src/ui/league/**, src/ui/i18n/strings/league.ts, tests/ui/league/**
- interfaces: MarketSnapshot, LeagueEntry
- acceptance:
  - [ ] Rank history sparkline across rounds (history kept in the UI from `roundEnded` events and restored from the snapshot on load), per-metric comparison against the best rival, and a "what to improve" hint naming the player's weakest weighted metric (both languages)
  - [ ] Active market event banner with days left, using `activeMarketEvent`
  - [ ] View-model tests for the hint choice and history ring

### T-060: Standing orders (automation)
- owner: gameplay-dev
- status: todo
- depends: T-030
- files: src/gameplay/sim/automation/**, config/automation.json, src/gameplay/bot/behaviours/automation.ts, src/ui/i18n/strings/automation.ts, tests/sim/automation/**
- interfaces: AutomationConfig, `setAutomation`, AutomationRuleView
- acceptance:
  - [ ] `automation/module.ts` (order 10): rules `autoOrderSupplies` (below N batches), `autoCallIn` (strain above N), `autoRest` (fatigue above N), `hourPolicy` (policy by hour). Rules issue normal commands through the same validation as the player, so they obey funds and limits, and never override a command issued on the same tick. Each has `unlockedBy` (an upgrade, basic ones at tier 2) and a small `costPerDay`
  - [ ] State and parameters are saved in `ext`. Tests: each rule fires at its threshold, not before; disabled rules do nothing; determinism with rules on
  - [ ] GrowthBot enables the unlocked rules. Over a 20-day run the bot with automation issues fewer manual commands and is not worse on survival

### T-061: Tier 3 "Department" content pack
- owner: gameplay-dev
- status: todo
- depends: T-031, T-062, T-064
- files: config/content/tier3/**, src/ui/i18n/strings/content.tier3.ts, tests/sim/content/tier3/**, tests/sim/scenarios/long/tier3.test.ts
- interfaces: content pack format, specialties, ResearchConfig
- acceptance:
  - [ ] 6 conditions (pneumonia, heart failure, stroke symptoms, complex fracture, severe infection, kidney problem) using lab, HDU and specialist steps, rooms Laboratory, HDU and Ward B (layout and slots), Diagnostics zone, **specialty lines** (cardiac, bone and joint, internal) where the player first picks 2 of 3 via an exclusive group (the third stays available later at a higher cost), about 14 upgrades, about 6 research projects, `botOrder.json`
  - [ ] Strings in `content.tier3.ts` (`en`, `fi`), validation test, and a CI-short survival scenario at tier 3
  - [ ] Long test: GrowthBot unlocks tier 3 within Day 35-48 on at least 4 of 5 seeds and is not exhausted (average fatigue under 70) at Day 60

### T-062: Specialist roles, technicians and departments
- owner: gameplay-dev
- status: todo
- depends: T-032
- files: src/gameplay/sim/hiring/specialists.ts, config/specialties.json, src/gameplay/bot/behaviours/posts.ts, src/ui/i18n/strings/specialties.ts, tests/sim/hiring/specialists/**
- interfaces: Role (specialist, technician), SpecialtyId, Zone (diagnostics, theatre, clinic), StepConfig.staff
- acceptance:
  - [ ] Specialists and technicians can be hired (T-032 pool) with a specialty; steps requiring `{role: specialist, specialty: 'cardiac'}` only use matching staff (tests with a hand-made condition). Specialty ids come from `config/specialties.json` (cardiac, bone, internal, surgery, trauma) and are unlocked by upgrades
  - [ ] Posts for the new zones work with `setPost` (reassignment time as before) and the SaneBot/GrowthBot post-balancing behaviour (`behaviours/posts.ts`) covers all zones that have slots
  - [ ] A staff member with no matching work stays idle (no crash, no deadlock), and an alert `staffExhausted` still fires correctly. Specialty names in `strings/specialties.ts` (`en`, `fi`)
  - [ ] Revisit `role.technician` (en and fi, check the current wording in `strings/world.ts`) once technicians are defined: pick a natural Finnish term for the role as built (for example "Teknikko" or "Röntgenhoitaja" depending on the duties) and update `world.ts` in this task

### T-064: Research programmes
- owner: gameplay-dev
- status: todo
- depends: T-030
- files: src/gameplay/sim/research/**, config/research.json, src/gameplay/bot/behaviours/research.ts, src/ui/i18n/strings/research.ts, tests/sim/research/**
- interfaces: ResearchConfig, `startResearch`, ResearchSnapshot
- acceptance:
  - [ ] `research/module.ts` (order 86): `startResearch` checks funds, `requires`, free research slot (1 base, plus `getMod('researchSlots')`). Progress is counted in game days at day rollover. On completion: modifier source applied, conditions or upgrades unlocked, `researchCompleted` event. State in `ext`
  - [ ] `config/research.json` base file is `[]`, tier packs add projects (the loader merges)
  - [ ] GrowthBot behaviour starts the next affordable `botOrder` research when a slot is free. Tests: slot limits, completion effects, save/restore of a half-finished project

### T-065: Loans, emergency funding and collapse scaling
- owner: gameplay-dev
- status: todo
- depends: T-030
- files: src/gameplay/sim/finance/**, config/finance.json, src/gameplay/bot/behaviours/finance.ts, src/ui/i18n/strings/finance.ts, tests/sim/finance/**
- interfaces: FinanceConfig, `takeLoan`, `repayLoan`, `requestEmergencyFunding`, FinanceSnapshot
- acceptance:
  - [ ] `finance/module.ts` (order 75): loan limit by tier, daily interest (`interestPctPerDay`) charged at day rollover, repay any time. One emergency funding request per `emergencyCooldownDays` (30) that adds `emergencyFundingAmountByTier[tier-1]` and costs reputation (`emergencyReputationCost`). Returns `notAllowed` or `insufficientFunds` correctly
  - [ ] Debt collapse uses the current tier's debt limit (T-016 reads it from `tierConfig`). Loans count against funds in the finance metric (hook already in T-028)
  - [ ] Bot behaviour: takes a short loan only to avoid a debt collapse and repays when funds exceed 5 days of costs. Tests: interest maths, cooldown, restore of loan state, bot avoids a debt collapse in a forced-poor scenario
- notes: see GDD open question 1 (failure softness) before this task is dispatched.

### T-066: Staff panel: hiring, training and specialties
- owner: ui-audio-dev
- status: todo
- depends: T-032, T-062
- files: src/ui/staff/**, src/ui/i18n/strings/staff.ts, tests/ui/staff/**
- interfaces: CandidateView, StaffView, `hireStaff`, `trainStaff`
- acceptance:
  - [ ] Staff panel with the weekly candidate list (role, specialty, skill stars, wage, hire cost, disabled reasons), the roster with skill, specialty, wage and training state, and training course buttons with cost and duration
  - [ ] Summary line: daily wage bill, staff count and limit, average fatigue. Specialty and role labels in both languages. Works with up to 40 staff (scroll and group by role)
  - [ ] View-model tests (sorting, affordability, grouping)

### T-073: Standing orders and finance panels
- owner: ui-audio-dev
- status: todo
- depends: T-060, T-065
- files: src/ui/finance/**, src/ui/i18n/strings/financeUi.ts, tests/ui/finance/**
- interfaces: AutomationRuleView, FinanceSnapshot, `setAutomation`, `takeLoan`, `repayLoan`, `requestEmergencyFunding`
- acceptance:
  - [ ] Standing orders list with enable toggles, a parameter control (slider or number with limits), daily cost and a locked state naming the unlocking upgrade
  - [ ] Finance panel: funds, daily net, loan, interest, loan limit, take and repay controls, emergency funding with its cooldown and reputation cost warning (confirm dialog)
  - [ ] Strings `en` and `fi`, view-model tests

### T-076: Save polish: export/import, quota and fixture upkeep
- owner: engine-dev
- status: todo
- depends: T-036, T-025
- files: src/engine/save/**, src/app/saveHooks.ts, tests/engine/save/**
- interfaces: ISaveStore (`exportJson`, `importJson`), UiApi.saves
- acceptance:
  - [ ] `exportJson`/`importJson` work on envelopes with the same safety rules (invalid file rejected with a clear reason, no overwrite on failure), `UiApi.saves.exportSlot` downloads a `.json` file and `importFile` loads one into a chosen slot
  - [ ] Quota handling: when a write fails, the app tells the player and keeps the previous save (tested with a mock storage that throws), the total size of all slots is reported, and each save stays under the 150 KB budget (tested with a long-run state in T-078)
  - [ ] Migration fixtures: every `SAVE_VERSION` and `SIM_VERSION` bump must add a fixture file and a migration test (a guard test enumerates versions and fails when one lacks a fixture)

### T-077: Save and load menu
- owner: ui-audio-dev
- status: todo
- depends: T-076, T-023
- files: src/ui/saves/**, src/ui/i18n/strings/saves.ts, tests/ui/saves/**
- interfaces: `UiApi.saves`, SaveSummary
- acceptance:
  - [ ] Load screen from the main menu and Pause: list of autosaves, manual slots and milestone saves with hospital name, day, tier, rank, play time, date and an "incompatible" state, with Load, Overwrite (confirm), Delete (confirm), Export and Import buttons
  - [ ] Keyboard accessible, both languages, view-model tests (sorting by newest, labels for incompatible saves)

## M2b Long-arc content (tiers 4-6), balance and soak

#### Parallel batch M2b-A (after T-037 done; T-075 needs only T-035 and T-026)
T-063, T-067, T-068, T-074, T-075 (disjoint files; T-074 is the only one editing package.json and CLAUDE.md in this batch).

#### Parallel batch M2b-B (after M2b-A)
T-069 (needs T-063, T-064, T-067, T-068, T-034) and T-070 (needs T-063, T-067, T-068, T-074). Then T-071, T-072 in order (each needs the previous pack for its long test), then T-078 and T-040.

### T-063: Outpatient clinic and elective waiting list
- owner: gameplay-dev
- status: todo
- depends: T-062, T-037
- files: src/gameplay/sim/outpatient/**, config/outpatient.json, src/ui/i18n/strings/outpatient.ts, tests/sim/outpatient/**
- interfaces: OutpatientConfig, ElectiveSnapshot, DayStats counters
- acceptance:
  - [ ] `outpatient/module.ts` (order 35): from tier 4 referrals arrive per day (`referralsPerDayByTier`, forked `outpatient` stream) onto a waiting list, are booked into `clinicRoom` (and `theatre` for surgical referrals) slots during daytime hours, and use clinic and theatre staff. Emergencies take priority for shared staff when `priorityBelowEmergency` is true
  - [ ] Outpatient work feeds the existing metrics: a booked appointment counts as `seen`, `seenInTime` if the wait is within `waitTargetDays`, and a patient waiting longer than twice the target leaves the list (counted in `walkedOut`). No change to market code is needed
  - [ ] `elective` snapshot part is filled (`waiting`, `avgWaitDays`, `capacityPerDay`). Tests: waiting list grows when capacity is short, shrinks when added, determinism, restore

### T-067: Funding contracts
- owner: gameplay-dev
- status: todo
- depends: T-030, T-037
- files: src/gameplay/sim/contracts/**, config/contracts.json, src/gameplay/bot/behaviours/contracts.ts, src/ui/i18n/strings/contracts.ts, tests/sim/contracts/**
- interfaces: ContractConfig, ContractSnapshot, `respondContract`
- acceptance:
  - [ ] `contracts/module.ts` (order 86): from tier 4 offers appear (forked `contracts` stream, at most 2 open offers, at most 3 active), the player accepts or declines (`respondContract`), goals are checked daily against the rolling metrics, completion pays funds and reputation, failure costs funds and reputation. Contracts expire if not answered. Base `contracts.json` is `[]` (packs add)
  - [ ] Bot behaviour accepts contracts only if the goal is within current metrics by a safe margin. Tests: success, failure, expiry, restore mid-contract, determinism
  - [ ] No contract can be impossible at the moment it is offered (offer filter test using the current metrics)

### T-068: Accreditation audits
- owner: gameplay-dev
- status: todo
- depends: T-030, T-037
- files: src/gameplay/sim/accreditation/**, config/accreditation.json, src/ui/i18n/strings/accreditation.ts, tests/sim/accreditation/**
- interfaces: AccreditationConfig, AccreditationSnapshot, `auditResult`
- acceptance:
  - [ ] `accreditation/module.ts` (order 86): levels 1-3 with fixed `auditDay`s (about Day 90, 130 and 165, tuned in T-040), checks `minMetrics` on the rolling league metrics and `requiredUpgradeIds`. Pass applies `rewardEffects` as a modifier source and raises the level, fail costs reputation and allows a retry after `retryAfterDays`. The snapshot warns 7 days before an audit
  - [ ] Tests: pass, fail, retry, restore, determinism. Strings `en` and `fi` in `strings/accreditation.ts` (calm "inspection" wording)

### T-069: Strategy panels: research, contracts, audits, waiting list
- owner: ui-audio-dev
- status: todo
- depends: T-063, T-064, T-067, T-068, T-034
- files: src/ui/strategy/**, src/ui/i18n/strings/strategy.ts, tests/ui/strategy/**
- interfaces: ResearchSnapshot, ContractSnapshot, AccreditationSnapshot, ElectiveSnapshot, `startResearch`, `respondContract`
- acceptance:
  - [ ] Research panel (project list with cost, days, effect text, requirements, slots, progress bars), Contracts panel (offers with goal, reward, penalty and Accept/Decline, active contract progress), Audit panel (next audit day, requirements checklist with current values), Waiting list readout (waiting, average wait, capacity)
  - [ ] Both languages, keyboard accessible, view-model tests for each panel, a calm "next audit in N days" warning line in the HUD

### T-070: Tier 4 "Hospital" content pack
- owner: gameplay-dev
- status: todo
- depends: T-063, T-067, T-068, T-074
- files: config/content/tier4/**, src/ui/i18n/strings/content.tier4.ts, tests/sim/content/tier4/**, tests/sim/scenarios/long/tier4.test.ts
- interfaces: content pack format
- acceptance:
  - [ ] 8 conditions (appendicitis, hip fracture, gallbladder problem, hernia, cataract, joint replacement, heart procedure, multiple injuries) including surgical pipelines (prep, theatre, recovery) and elective ones, **Operating theatre**, **Rehabilitation unit**, **Outpatient clinic rooms**, about 14 upgrades, about 6 research projects, 4 contracts, accreditation level 1 requirements, `botOrder.json`
  - [ ] Strings `en`/`fi`, validation test, CI-short survival scenario at tier 4
  - [ ] Long test: GrowthBot unlocks tier 4 within Day 70-84 on at least 4 of 5 seeds, passes audit 1 on at least 3 of 5, and the elective waiting list stays under 3x target on average

### T-071: Tier 5 "Regional centre" content pack
- owner: gameplay-dev
- status: todo
- depends: T-070
- files: config/content/tier5/**, src/ui/i18n/strings/content.tier5.ts, tests/sim/content/tier5/**, tests/sim/scenarios/long/tier5.test.ts
- interfaces: content pack format
- acceptance:
  - [ ] 6 conditions (cardiac procedure, major trauma, complex stroke care, diabetes complications, post-stroke rehabilitation, high-risk surgery), **Cardiac centre** and **Trauma centre** (upgrades of the tier 3 specialty lines, with the third specialty line unlockable at a higher price), **Teaching unit** (residents: cheaper hires, lower skill, steady intake via `trainingSlots`), research tier 2 (equipment programmes), about 14 upgrades, about 5 contracts, accreditation level 2, `botOrder.json`
  - [ ] Strings `en`/`fi`, validation test, CI-short survival scenario at tier 5
  - [ ] Long test: GrowthBot unlocks tier 5 within Day 104-118 on at least 4 of 5 seeds

### T-072: Tier 6 "Leading hospital" content pack
- owner: gameplay-dev
- status: todo
- depends: T-071
- files: config/content/tier6/**, src/ui/i18n/strings/content.tier6.ts, tests/sim/content/tier6/**, tests/sim/scenarios/long/tier6.test.ts
- interfaces: content pack format
- acceptance:
  - [ ] 4 conditions (the last hardest cases), final capacity wings (plan 72 x 40), **Network clinic** (extra regional demand and referral volume, a risk and reward decision), last research projects, accreditation level 3, about 10 upgrades, about 4 contracts, `botOrder.json`
  - [ ] Strings `en`/`fi`, validation test, CI-short survival scenario at tier 6
  - [ ] Long test: GrowthBot unlocks tier 6 within Day 138-154 on at least 4 of 5 seeds and keeps average fatigue under 75 until Day 180

### T-074: Long-horizon balance harness
- owner: gameplay-dev
- status: todo
- depends: T-037
- files: scripts/balance/**, tests/sim/scenarios/long/harness/**, package.json, CLAUDE.md
- interfaces: `runBot` (T-018), GrowthBot, IdleBot, SaneBot
- acceptance:
  - [ ] `npm run balance -- --seeds 1,2,3,4,5 --bot growth --maxDay 260` (via vite-node) runs one seed per `worker_threads` worker and prints a table per seed: win day (or none), tier unlock days, league rank at Days 30, 60, 90, 120, 150, rival peak score, average tick time, final save size, and the **real-hours equivalent of the win day at fast, normal and slow pace** (3.2, 5.2 and 6.7 min per day from `config/market.json` `realMinPerDay`, added by this task as a non-sim reporting key)
  - [ ] `--quick` mode runs 40 days. Exit code is non-zero when the window assertions fail (`--assert` flag). The default run is under 10 minutes on 4 cores
  - [ ] Long suite entries (`tests/sim/scenarios/long/harness/`): IdleBot collapses by Day 4, the no-upgrade SaneBot does not win by Day 260 on at least 4 of 5 seeds, the average tick stays under 0.25 ms. CLAUDE.md Commands gets `balance` (`test:long` comes from T-004)
- notes: the win window assertion (Day 140-220) is enabled in T-040 once all content exists. Before that the harness reports only.

### T-075: Large plan visuals and minimap
- owner: graphics-dev
- status: todo
- depends: T-035, T-026
- files: src/graphics/minimap/**, src/graphics/rooms/tier4plus/**, tests/graphics/minimap/**, tests/graphics/rooms/tier4plus/**
- interfaces: LayoutConfig, SlotView, camera API
- acceptance:
  - [ ] A minimap (corner overlay) showing the plan, room outlines, locked areas, alert markers (acuity-1 waiting, strain) and the current camera rectangle, click or drag to move the camera. Pure helper tests for the world-to-minimap mapping
  - [ ] Box visuals and unlock animation for theatre, rehab, clinic rooms, cardiac and trauma centres, teaching unit, network clinic, and wing expansions up to 72 x 40 m, correct depth sorting with 80 patients and 40 staff in a mock snapshot (screenshot via smoke)
  - [ ] Frame time stays within the budget of ARCHITECTURE.md section 7 at the maximum plan (headless profile notes)

### T-078: Long-run soak and save-size test
- owner: gameplay-dev
- status: todo
- depends: T-074, T-072
- files: tests/sim/soak/**, scripts/soak/**, package.json, CLAUDE.md
- interfaces: save and restore, bots
- acceptance:
  - [ ] `npm run soak` (vite-node) runs GrowthBot for 200 days on 2 seeds, checks: average tick under 0.25 ms, heap growth under 20 MB between Day 100 and Day 200, `serialize()` under 150 KB and under 20 ms, restore at Day 90 then continue to Day 120 equals the uninterrupted run (determinism at length), and no NaN or negative stocks
  - [ ] Wrapped in `tests/sim/soak/long/` so `npm run test:long` runs it. Result summary in the report

### T-040: League win-timing balance pass (final)
- owner: gameplay-dev
- status: todo
- depends: T-072, T-038, T-039, T-074
- files: config/market.json, config/rivals.json, config/marketEvents.json, config/accreditation.json, src/gameplay/bot/GrowthBot.ts, tests/sim/scenarios/long/win/**
- interfaces: bots, `WinTracker`
- acceptance:
  - [ ] **Win window**: GrowthBot wins (rank #1 for 3 consecutive weekly rounds, score at least 72) within **Day 140-220** on at least 4 of 5 seeds, median about Day 175. The balance report prints the real-hours equivalents: about 12-19 h at normal pace (5.2 min per day), 7.5-11.7 h fast, 15.6-24.6 h slow
  - [ ] A SaneBot that never buys upgrades does not win by Day 260 on at least 4 of 5 seeds (progression matters). IdleBot collapses by Day 4 (funds negative by the end of Day 3) and never reaches rank 1
  - [ ] **Economy re-check at all six tiers**: the finance arrays (`fundsTargetByTier`, `dailyNetRefByTier`) are consistent with the net-per-day the bots actually earn per tier (the M0 tier 1 net of about 3,990 EUR/day must already have been brought down by T-018 and T-037; this task confirms tiers 4-6 do not drift back to runaway funds)
  - [ ] No rival ends above 92. At Day 60 and Day 120 the leader changes or the gap to the top is under 15 points on at least 3 seeds, so the table is not decided early. Player rank trend: last or fourth at Day 20, top three by Day 100 on at least 3 of 5 seeds
  - [ ] The `--assert` flag of the harness is enabled in CI-long and passes. Tuning notes (weights, rival drifts, finance arrays, window, audit days) are recorded in the report for the planner to log in DECISIONS.md. Open question 3 in GDD must be answered before this task is accepted

## M3 Polish

### T-050: Visual pass (isometric vector sprites, animation)
- owner: graphics-dev
- status: todo
- depends: T-035, T-075
- files: src/graphics/**, assets/**
- acceptance:
  - [ ] Replace box and marker placeholders with simple isometric vector-style sprites/icons (runtime-generated or small SVG, two facings for agents), with smooth movement and idle animations, including all slot kinds from tiers 1-6. Depth sorting tests still pass. Budgets in ARCHITECTURE.md section 7 hold

### T-051: Audio pass and ambient music
- owner: ui-audio-dev
- status: todo
- depends: T-024
- files: src/audio/**
- acceptance:
  - [ ] Soft ambient loop (synthesised or small file) with a gentle variation by tier so 15 hours do not feel flat, cue mixing review and mute-on-blur
  - [ ] **Audio polish (T-009 review follow-ups)**: `IAudio.setVolume` gets a `ui` bus (contract change via the planner, or route the `click` cue to the sfx bus and document it); a stolen voice actually stops (the oscillator/noise source is stopped and disconnected, with a test using a fake context); `AudioContext` creation and `resume()` are wrapped in try/catch so a blocked or missing context degrades to `NullAudio` behaviour with no console error; listen-through in a browser during review

### T-052: Settings and accessibility
- owner: ui-audio-dev
- status: todo
- depends: T-034
- files: src/ui/settings/**, src/ui/i18n/strings/settings.ts, tests/ui/settings/**
- acceptance:
  - [ ] Settings screen (volumes, text scale, high-contrast, reduce flashing, language selector reusing the T-006 i18n core, autosave interval). Strings in `en` and `fi`, covered by the existing parity test
  - [ ] Finnish localisation is no longer a task here: it ships from M0/M1 (see T-006 and T-057)

### T-053: Tutorial and onboarding
- owner: ui-audio-dev
- status: todo
- depends: T-034, T-066, T-069, T-073
- files: src/ui/tutorial/**, src/ui/i18n/strings/tutorial.ts, tests/ui/tutorial/**
- acceptance:
  - [ ] Guided first day (hint steps triggered by snapshot conditions), skippable and remembered, in both languages. Includes a step explaining the league and the "#1 for 3 rounds" goal
  - [ ] **Phase-aware hints**: the first time each new system becomes available (hiring, standing orders, research, contracts, audits, loans), a one-time dismissible hint explains it. Stored in settings, not in the save

### T-054: Rendering performance pass
- owner: graphics-dev
- status: todo
- depends: T-050
- files: src/graphics/perf/**, tests/graphics/perf/**
- acceptance:
  - [ ] Uses the renderer stats hook from T-019 (draw calls, FPS) and turns it into a smoke-test budget check (under 200 draw calls, 60 FPS target noted as a profile, not a hard CI gate on swiftshader)
  - [ ] Camera pan/zoom already exists (T-026). This task measures and fixes rendering cost: culling of off-screen entities, baked floor and wall caches, depth-sort only when dirty. 60 FPS measured with 80 patients and 40 staff on the 72 x 40 plan in headless profile notes, under 200 draw calls

### T-055: Difficulty settings and final balance
- owner: gameplay-dev
- status: todo
- depends: T-040
- files: config/difficulty.json, src/gameplay/sim/difficulty/**, tests/sim/difficulty/**, tests/sim/scenarios/long/difficulty/**
- acceptance:
  - [ ] Easy/Normal/Hard multipliers (arrival rate, wages, decay, rival drift) selectable at New game, with short bot tests per difficulty in CI and a long test per difficulty (the Day 140-220 win window from T-040 holds on Normal, Easy wins 10-25 days earlier, Hard wins later or at most 20 days past the Normal window)

### T-056: Release build and final QA
- owner: engine-dev
- status: todo
- depends: T-052, T-053, T-054, T-055, T-057, T-078
- files: vite.config.ts, scripts/smoke/**, README.md
- acceptance:
  - [ ] Production build under the 1 MB gzipped budget, a full smoke run in `fi` and `en`, and a README with run/build instructions, how saves and export work, and the commands for the balance and soak runs
  - [ ] The README notes that all rival and provider names are invented, that they were chosen to sound plausible but might coincide with real businesses, and that a name check is advised before any public release. The guard test is mentioned

### T-057: Finnish copy review and locale polish
- owner: ui-audio-dev
- status: todo
- depends: T-052, T-053, T-066, T-069, T-073, T-077
- files: src/ui/i18n/strings/**, tests/ui/i18n/**
- acceptance:
  - [ ] Review every `fi` string (UI and content packs, including the tier 2-6 conditions, upgrades, research and contract names) for natural wording, consistent terms (hoitotakuu-style availability wording, "hoitoon pääsy", etc.), plurals and number/currency formatting, and fix overflow found in `?lang=fi` smoke screenshots at 1280x720. Parity test still passes
  - [ ] Add plural-form helper tests if plurals are used (fi has two forms)
  - [ ] Report listing any string where Finnish is longer than 130% of English and how the layout copes
