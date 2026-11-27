# ARCHITECTURE

This file overrides the default ownership in CLAUDE.md.

## 1. Stack (adopted; the view is DECIDED by the user)
- **TypeScript (strict) + Vite + PixiJS v8 (isometric 2.5D, flat shapes and sprites) + DOM/CSS overlay UI + Vitest + npm.**
- Rationale: Node 22/npm are installed (no pnpm/Godot/Unity). Isometric 2.5D is a fixed 2:1 projection with depth sorting, which Pixi handles well, so PixiJS v8 is kept (no 3D engine needed). DOM UI is fastest for panels, lists, accessibility and i18n.
- Dependencies allowed without asking: `pixi.js`, `vite`, `typescript`, `vitest`, `playwright-core` or `playwright` (dev, for smoke), `zod` (config validation). Anything else needs a note in the task report.
- Headless Node scripts that import TypeScript sim code (`sim:report`, `balance`, `soak`) run through `vite-node` (installed with vitest) so `import.meta.glob` and TS work. Balance scripts use `worker_threads` for parallel seeds.
- Headless smoke: Playwright Chromium from the existing cache (`~/.cache/ms-playwright`). Launch args `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`. If WebGL is unavailable in headless, the smoke test must fail with a clear message (not pass silently).

## 2. Directory layout and ownership
```
/CLAUDE.md, .gitignore                      engine-dev (T-001 only, then reviewer/planner)
package.json, tsconfig*.json, vite/vitest configs, index.html   engine-dev
src/main.ts, src/app/**                     engine-dev   (composition root, game states, wiring; the ONLY place that imports all layers)
src/engine/contracts/**                     engine-dev   (shared types and interfaces, section 5; changes need a planner replan)
src/engine/core/**                          engine-dev   (game loop, seeded RNG, event bus, state machine)
src/engine/config/**                        engine-dev   (config loader + zod validation)
src/engine/save/**                          engine-dev   (M1: envelope, versioning, migrations, slots; M2: export/import, quota handling)
src/gameplay/sim/**                         gameplay-dev (pure simulation; imports ONLY src/engine/contracts and src/engine/core/rng,events; no DOM/Pixi). One folder per module, each with a `module.ts` (section 6): core/, arrivals/, patients/, staffing/, treatment/, economy/, strain/, market/, progression/, hiring/, automation/, research/, finance/, events/, outpatient/, contracts/, accreditation/
src/gameplay/sim/market/**                  gameplay-dev (score, rivals, league, win tracking; subfolders score/, rivals/, league/, events/)
src/gameplay/bot/**                         gameplay-dev (headless bots: IdleBot, SaneBot, GrowthBot, and the run helper used by tests and the balance script)
config/*.json                               gameplay-dev (base tuning JSON, tier 1 and global rules, with units in key names; market.json and rivals.json hold rival names, invented only)
config/content/tier<N>/*.json               gameplay-dev (content packs, one folder per tier 2..6: conditions.json, layout.json, upgrades.json, research.json, contracts.json, botOrder.json; each pack is owned by exactly one task; merged by the loader)
src/graphics/**                             graphics-dev (Pixi renderer; reads snapshots only, never mutates sim). Subfolders: iso/ (projection, depth sort, pure math), floor/ (tiles, rooms), ward/ (slots, patients, staff), camera/ (pan/zoom), interaction/ (picking), vfx/, rooms/ (M2)
src/ui/**                                   ui-audio-dev (DOM HUD/panels/menus). i18n core in src/ui/i18n/ (T-006); string tables are one file per module in src/ui/i18n/strings/<module>.ts, each exporting { en, fi }, owned by the task that owns that UI module
src/audio/**                                ui-audio-dev
scripts/smoke/**                            engine-dev   (Playwright smoke + screenshots)
scripts/balance/**, scripts/soak/**         gameplay-dev (headless long-horizon balance and soak runs, T-074, T-078)
tests/**                                    owner of the code under test, in a subfolder named after the layer: tests/sim (gameplay-dev), tests/engine, tests/graphics, tests/ui. Long-horizon suites live in `tests/**/long/**` and are excluded from `npm test` (run by `npm run test:long`)
artifacts/**                                generated screenshots/logs, git-ignored
docs/plan/**                                game-planner
```
Unit tests may also sit next to code as `*.test.ts` inside the owner's folder. Layer rule: `gameplay` must never import `graphics`/`ui`/`audio`/`app`. `graphics`, `ui`, `audio` import only `engine/contracts`. Lint-style check: `npm run check:layers` (T-004 adds a simple grep-based script). UI string tables (`src/ui/i18n/strings/<module>.ts`) may also be written by gameplay-dev for content packs (`content.tier<N>.ts`), since names and descriptions belong with the content. Each such file exports `{ en, fi }` and is covered by the parity test.

## 3. Core systems
- **Game loop** (`src/engine/core/GameLoop.ts`): `requestAnimationFrame`, accumulator, **fixed sim step `dt = 0.1 s` (10 Hz)**; the player speed multiplier (0, 1, 2, 4) changes how many steps run per real second, never `dt`. Max 8 steps per frame (drop excess to avoid the spiral of death). Render once per frame with `alpha` for tweening. Wall clock is never read by the sim.
- **Sim time**: 1 tick = `minutesPerTick` (0.3) game minutes, so one game day (1440 min) = 4800 ticks = 480 s at 1x. All durations in config are in game minutes.
- **Determinism**: `Rng` (mulberry32) seeded per run. Sim state is a plain serialisable object. The same seed plus the same command log (tick, command) gives identical snapshots. Floats are fine because the run is on the same JS engine. No `Math.random`, `Date.now` or `performance.now` inside `src/gameplay/sim`. All RNG streams (root and every forked label) expose `state()` and `setState()` and are saved, so a restored game continues identically.
- **Long-campaign time budget** (see GDD 4.9): 1 day = 4800 ticks. A 175-day campaign is about 840,000 ticks, which is 24 hours at 10 ticks per second and 1x. Reference pace is 5.2 real min per day, so the median campaign is about 15 real hours. The headless balance run must average **under 0.25 ms per tick** at tier 6 so one seed finishes in about 3.5 minutes, and seeds run in parallel worker threads.
- **Bounded state**: finished patients (discharged, died, walked out) are removed from `SimState` after `retainTicks`, per-day history is a ring of `historyDays` (30) entries, logs are not stored in the sim, and `serialize()` stays under 150 KB at tier 6. Tests assert this over a long run.
- **Save/load** (`src/engine/save/**`, section 5 `SaveEnvelope`): the app calls `sim.serialize()` and wraps it in a versioned envelope. `ISaveStore` has localStorage-backed slots, written atomically (write new key, then update the index). The sim never touches storage or wall-clock time. Migrations are a chain `migrate(envelope, fromVersion) -> envelope` (one function per version step), tested with committed fixture saves in `tests/engine/save/fixtures/`. A content hash in the envelope detects config changes. On restore, ids that no longer exist in the loaded config make the load fail safely with a message, and added content is fine.
- **Module registry**: sim modules self-register through `src/gameplay/sim/<name>/module.ts`, discovered by `import.meta.glob('../*/module.ts', { eager: true })` in `core/pipeline.ts` (works in Vite, Vitest and vite-node). New modules therefore never edit a shared file. Each module's private state lives in `SimState.ext[moduleId]` (JSON-serialisable, with `init` defaults so old saves load).
- **Modifier registry**: global tuning values (arrival rate, supply cost, step duration, wages, hire cost, training speed, fatigue rate ...) are read through `getMod(state, id)` (default 1 for multipliers, 0 for additive). Upgrades, research, audits, market events and ward events write modifiers through `core/modifiers.ts` (each source has an id, so removing it undoes it). M1 modules already read the relevant modifiers, so later content is data only.
- **Content packs**: the loader (T-008) reads `config/*.json` and merges every `config/content/tier<N>/*.json` by file name: lists are concatenated, ids must be unique across packs, cross-references (upgrade requires, condition ids, specialties) are validated, and a missing pack folder is fine. Tier unlock order in `config/progression.json` decides which packs are active, but all data is validated at load.
- **Scene/entities**: no ECS. Sim state is typed arrays of plain records (`patients`, `staff`, `slots`) keyed by integer `EntityId`. Renderer keeps a `Map<EntityId, Sprite>` and diffs each frame against the snapshot.
- **Input abstraction**: DOM events become **Commands** (section 5). UI and renderer picking call `app.dispatch(cmd)`. Commands are queued and applied at the start of the next tick. Raw keyboard shortcuts are mapped in `src/ui/input/**` to the same commands.
- **Events**: sim emits `SimEvent` through a typed bus. Audio, UI log and renderer VFX subscribe. Events are for feedback only, never for game logic.
- **Game states** (`src/app/states/**`): `Boot -> MainMenu -> Playing <-> Paused`, `Playing -> DaySummary -> Playing`, `Playing -> GameOver`, `Playing -> Victory -> Playing` (continue endless) or `Victory -> MainMenu`. Simple enum + transition table with a unit test.
- **Localisation**: `src/ui/i18n` exposes `t(key, params)` and the current `Lang`. Every player-facing string, including room labels drawn by the renderer, goes through a `Translate` function (renderer receives it via `IRenderer.init/setTranslator`). The sim emits ids and numbers only, never display text. Number/money/clock formatting is locale-aware (fi: `1 234,5 €`, 24 h clock).
- **Asset loading**: M1 has none (generated graphics). A `loadAssets()` stub in `src/graphics/` is added in M3.
- **Config**: JSON in `config/`, loaded by `src/engine/config`, validated by zod on startup (fail fast, showing the file and key). Vite imports JSON statically. The sim receives a typed `GameConfig` object and never reads files.

## 4. Conventions
- **World/sim space** (the only space the simulation knows): flat grid, units in metres, 1 tile = 1 m x 1 m, `+x` east, `+y` south, origin at the north-west corner of the floor plan. Optional height `z` in metres (render only, default 0). No rotation. Sim code never sees pixels or isometric coordinates.
- **Isometric projection (graphics only, `src/graphics/iso/**`)**, 2:1 dimetric, fixed view, no rotation. With `TW = tileWidthPx` (64), `TH = tileHeightPx` (32), `EH = elevationPxPerMeter` (24), all from `config/render.json`:
  - `screenX = (wx - wy) * TW / 2`, `screenY = (wx + wy) * TH / 2 - wz * EH`
  - inverse on the ground plane (z = 0): `wx = sx / TW + sy / TH`, `wy = sy / TH - sx / TW`
  - depth key for sorting: `wx + wy` (larger draws later, in front), ties broken by `wz`, then by kind order (floor < furniture < agent < overlay), then by id.
  - The 40 x 24 m tier 1 plan is about 2048 x 1024 px at zoom 1, and the 72 x 40 m tier 6 plan about 3584 x 1792 px. Screen origin is the plan's NW corner at the top centre. The plan bounds for the current tier come from `config/progression.json`.
- Camera: pan (px) and zoom clamp `[zoomMin, zoomMax]` (0.35 to 2.0). World/screen helpers always take the camera into account via the Pixi world container transform. Default view is "fit plan to host".
- Time in game minutes (`Minutes`), probabilities 0..1, percentages and metric scores 0..100.
- Config key suffixes carry units: `...Min`, `...PerMin`, `...PerHour`, `...Meters`, `...Pct`.
- IDs: entity ids are integers; slot, room, condition and upgrade ids are lowercase kebab-case strings (`bay-1`, `minor-injury`).

## 5. Interfaces (the contract; implemented in `src/engine/contracts/**` by T-002)
```ts
// ---- ids and primitives (contracts/types.ts) ----
export type EntityId = number;
export type Minutes = number;
export type Role = 'doctor' | 'nurse' | 'specialist' | 'technician';   // tier 1 uses doctor and nurse only
export type Zone = 'emergency' | 'ward' | 'diagnostics' | 'theatre' | 'clinic';   // staff posts; tier 1 uses emergency and ward only
export type SpecialtyId = string;               // ids from content packs, e.g. 'cardiac', 'bone', 'internal', 'surgery', 'trauma'
export type Acuity = 1 | 2 | 3;                 // 1 = immediate
export type SlotKind = 'seat' | 'triageDesk' | 'bay' | 'bed'
  | 'imaging' | 'pharmacy' | 'hdu'
  | 'lab' | 'theatre' | 'rehab' | 'clinicRoom'; // all but the first four are used from M2
export type ModifierId = string;                // AS BUILT: KNOWN_MODIFIERS is an `as const` tuple, KnownModifierId = (typeof KNOWN_MODIFIERS)[number]; ModifierId stays a string so 'stepDurationMult:<slotKind>' works. Keys: arrivalRateMult, callInCostMult, supplyCostMult, supplyDelayMult,
                                                // stepDurationMult (optionally 'stepDurationMult:<slotKind>'), wageMult, hireCostMult, trainingSpeedMult, fatigueRateMult, incomeMult,
                                                // reputationGainMult, strainRateMult, wardCoverageBonus, researchSlots, trainingSlots, electiveCapacityPerDay
export type PatientPhase = 'waiting' | 'treating' | 'recovering' | 'discharged' | 'died' | 'walkedOut';
export type StaffState = 'idle' | 'moving' | 'busy' | 'resting' | 'offShift' | 'training';
export type Policy = 'manual' | 'fifo' | 'acuity';
export type Speed = 0 | 1 | 2 | 4;
export type GameStatus = 'running' | 'collapsed' | 'won';
export type CollapseCause = 'strain' | 'debt';
export type Lang = 'fi' | 'en';
export type Translate = (key: string, params?: Record<string, string | number>) => string;
export type MetricId = 'finance' | 'availability' | 'quality' | 'satisfaction' | 'wellbeing';
export type Metrics = Record<MetricId, number>;          // each 0..100
export type RivalStrategy = 'steady' | 'aggressiveGrowth' | 'qualityFocus' | 'costCutting';

// ---- snapshot (read-only view for renderer/UI/audio; contracts/snapshot.ts) ----
export interface PatientView {
  id: EntityId; conditionId: string; acuity: Acuity; phase: PatientPhase;
  stability: number;            // 0..100
  waitedMin: Minutes;
  stepIndex: number;            // -1 while waiting for admission
  stepProgress: number;         // 0..1
  slotId: string | null;        // seat/bay/bed currently occupied
  staffIds: EntityId[];
}
export interface StaffView {
  id: EntityId; name: string; role: Role; post: Zone;
  state: StaffState; fatigue: number;   // 0..100
  patientId: EntityId | null; temporary: boolean; shiftEndsInMin: Minutes | null;
  skillLevel: number /*1..5*/; specialty: SpecialtyId | null; wagePerDay: number; trainingEndsDay: number | null;   // M2 fields, defaults 1 / null / config wage / null in M1
}
export interface CandidateView { id: number; role: Role; specialty: SpecialtyId | null; skillLevel: number; wagePerDay: number; hireCost: number }
export interface SlotView {
  id: string; kind: SlotKind; roomId: string;
  x: number; y: number;          // metres, from layout config
  occupantId: EntityId | null; covered: boolean; // covered = bed has nurse coverage
  locked: boolean;               // not yet unlocked by upgrade
}
export interface WorldSnapshot {
  tick: number; seed: number;
  time: { day: number; minuteOfDay: Minutes; ticksPerDay: number };
  speed: Speed; policy: Policy; status: GameStatus; collapseCause: CollapseCause | null;
  hospitalName: string;          // chosen by the player at new game; not translated
  funds: number; supplies: number; supplyOrderEta: Minutes | null; reputation: number /*0..100*/; tier: number;
  strain: number; collapseCountdownMin: Minutes | null;
  strainLevel: StrainLevel;      // 'ok' | 'warn' | 'critical', derived by the strain module from StrainConfig.warnAt/criticalAt (added by T-079; the UI and renderer never hard-code 60/85)
  market: MarketSnapshot;        // league table, win progress (section 6b)
  progression: ProgressionSnapshot; research: ResearchSnapshot; contracts: readonly ContractSnapshot[];
  accreditation: AccreditationSnapshot; finance: FinanceSnapshot; elective: ElectiveSnapshot;
  automation: readonly AutomationRuleView[]; candidates: readonly CandidateView[];   // all M2 parts have valid empty defaults in M1
  awaitingNextDay: boolean;      // sim auto-pauses at day end (added by T-017)
  patients: readonly PatientView[]; staff: readonly StaffView[]; slots: readonly SlotView[];
  day: DayStats;                 // running stats for today
  alerts: readonly Alert[];      // active, derived (supplies low, acuity-1 waiting, staff exhausted)
}
export interface DayStats { treated: number; died: number; walkedOut: number /*incl. turned away*/; income: number; costs: number; avgWaitMin: number;
  arrived: number; seen: number /*patients whose first treatment step started*/; seenInTime: number /*seen within SimConfig.careTargetMinByAcuity*/ }
export interface LeagueEntry { id: string /*'player' or rival id*/; name: string; isPlayer: boolean; rank: number; prevRank: number | null; score: number /*0..100*/; metrics: Metrics; color: string }
export interface MarketSnapshot {
  round: number; daysToRoundEnd: number;
  league: readonly LeagueEntry[];                 // sorted by rank, live (updated at each day end)
  playerRank: number; roundsAtTop: number; roundsToWin: number /*MarketConfig.winRounds*/;
  hasWon: boolean;                                // true after the win, also in endless mode
  weights: Record<MetricId, number>;              // so the UI can show how the score is built
  activeMarketEvent: { id: string; nameKey: string; daysLeft: number } | null;   // M2
}
export interface Alert { id: string; kind: 'suppliesLow' | 'acuity1Waiting' | 'staffExhausted' | 'strainHigh' | 'debt'; severity: 'info' | 'warn' | 'critical' }
// M2 snapshot parts (contracts/snapshot.ts). Valid empty values in M1.
export interface ProgressionSnapshot { tier: number; tierNameKey: string; nextTier: { minReputation: number; requiredUpgradeIds: readonly string[] } | null; purchased: readonly string[]; available: readonly string[] }
export interface ResearchSnapshot { slots: number; active: readonly { projectId: string; progressDays: number; totalDays: number }[]; completed: readonly string[] }
export interface ContractSnapshot { id: string; nameKey: string; state: 'offered' | 'active' | 'completed' | 'failed'; daysLeft: number; progress: number /*0..1*/ }
export interface AccreditationSnapshot { level: number; nextAuditDay: number | null }
export interface FinanceSnapshot { loan: number; loanLimit: number; loanInterestPerDay: number; emergencyFundingAvailableInDays: number /*0 = available now*/ }
export interface ElectiveSnapshot { waiting: number; avgWaitDays: number; capacityPerDay: number }
export interface AutomationRuleView { id: string; nameKey: string; enabled: boolean; param: number | null; unlocked: boolean; costPerDay: number }

// ---- commands (player intent; contracts/commands.ts) ----
export type Command =
  | { type: 'admit'; patientId: EntityId }
  | { type: 'setPolicy'; policy: Policy }
  | { type: 'setPost'; staffId: EntityId; post: Zone }
  | { type: 'restStaff'; staffId: EntityId }
  | { type: 'orderSupplies'; batches: number }
  | { type: 'callInStaff'; role: Role }
  | { type: 'setSpeed'; speed: Speed }
  | { type: 'purchaseUpgrade'; upgradeId: string }      // M2 (all commands below up to startNextDay return invalidState until their module exists)
  | { type: 'hireStaff'; candidateId: number }
  | { type: 'trainStaff'; staffId: EntityId; programId: string }
  | { type: 'startResearch'; projectId: string }
  | { type: 'respondContract'; contractId: string; accept: boolean }
  | { type: 'setAutomation'; ruleId: string; enabled: boolean; param?: number }
  | { type: 'takeLoan' | 'repayLoan'; amount: number }
  | { type: 'requestEmergencyFunding' }
  | { type: 'startNextDay' }                            // after DaySummary
  | { type: 'continueEndless' };                        // after the Victory screen: status 'won' -> 'running'
export interface CommandResult { ok: boolean; reason?: 'unknownEntity' | 'notAllowed' | 'insufficientFunds' | 'noSlot' | 'invalidState' }

// ---- events (feedback only; contracts/events.ts) ----
export type SimEvent =
  | { type: 'patientArrived'; patientId: EntityId; acuity: Acuity; conditionId: string }
  | { type: 'patientAdmitted'; patientId: EntityId }
  | { type: 'stepStarted' | 'stepCompleted'; patientId: EntityId; stepIndex: number; slotId: string }
  | { type: 'patientDischarged'; patientId: EntityId; income: number }
  | { type: 'patientDied' | 'patientWalkedOut'; patientId: EntityId }
  | { type: 'staffCalledIn' | 'staffLeft'; staffId: EntityId }
  | { type: 'suppliesDelivered'; amount: number }
  | { type: 'alertRaised' | 'alertCleared'; alert: Alert }
  | { type: 'dayEnded'; day: number; stats: DayStats; fundsAfter: number }
  | { type: 'upgradePurchased'; upgradeId: string }
  | { type: 'tierUnlocked'; tier: number }
  | { type: 'staffHired' | 'trainingStarted' | 'trainingCompleted'; staffId: EntityId }
  | { type: 'researchStarted' | 'researchCompleted'; projectId: string }
  | { type: 'contractOffered' | 'contractAccepted' | 'contractCompleted' | 'contractFailed'; contractId: string }
  | { type: 'auditResult'; level: number; passed: boolean }
  | { type: 'wardEventStarted' | 'wardEventEnded'; eventId: string }
  | { type: 'loanChanged'; loan: number }
  | { type: 'collapsed'; cause: CollapseCause }
  | { type: 'leagueUpdated'; playerRank: number }                      // each day end
  | { type: 'rankChanged'; from: number; to: number }                  // player rank moved
  | { type: 'roundEnded'; round: number; playerRank: number; roundsAtTop: number }
  | { type: 'marketEventStarted' | 'marketEventEnded'; eventId: string }   // M2
  | { type: 'won'; day: number; round: number };
export interface IEventBus<E> { on(h: (e: E) => void): () => void; emit(e: E): void }

// ---- simulation facade (contracts/sim.ts) ----
export interface ISimulation {
  step(): void;                                   // advance exactly one fixed tick
  dispatch(cmd: Command): CommandResult;          // validates now; applies at next step()
  getSnapshot(): WorldSnapshot;                   // cheap; may be the same object reused per tick
  readonly events: IEventBus<SimEvent>;
  serialize(): string;                            // full state as JSON incl. all RNG stream states, begins with {"simVersion":SIM_VERSION}; restore of it is deterministic
}
export const SIM_VERSION = 1;                    // bumped whenever the serialised sim state shape changes; a migration is added in src/gameplay/sim/core/migrate.ts
export interface SimOptions { hospitalName?: string }      // default comes from the UI (i18n default name), the sim never translates
export interface SimFactory { create(config: GameConfig, seed: number, opts?: SimOptions): ISimulation; restore(config: GameConfig, json: string): ISimulation /* migrates older simVersion, throws SimRestoreError (gameplay/sim/core/errors.ts, not a contract) with code 'corrupt' | 'tooNew' | 'unknownId' | 'migrationFailed' */ }

// ---- saving (contracts/save.ts; implemented in src/engine/save by T-036) ----
export const SAVE_VERSION = 1;
export type SaveSlotId = 'auto-0' | 'auto-1' | 'auto-2' | 'manual-1' | 'manual-2' | 'manual-3' | 'manual-4' | 'manual-5' | 'milestone-0' | 'milestone-1' | 'milestone-2';
export interface SaveLabel { hospitalName: string; day: number; tier: number; playerRank: number; score: number; hasWon: boolean }
export interface SaveEnvelope {
  saveVersion: number; simVersion: number; contentHash: string;
  createdAtIso: string;            // wall clock, written by the app, never by the sim
  playTimeMin: number;             // real minutes in Playing state, measured by the app, carried across sessions
  label: SaveLabel; payload: string /* ISimulation.serialize() */;
}
export interface SaveSummary extends SaveLabel { slot: SaveSlotId; createdAtIso: string; playTimeMin: number; sizeKb: number; compatible: boolean }
export type SaveReadResult = { ok: true; envelope: SaveEnvelope } | { ok: false; reason: 'missing' | 'corrupt' | 'tooNew' | 'migrationFailed' };
export type SaveWriteResult = { ok: true } | { ok: false; reason: 'quota' | 'unavailable' };
export interface ISaveStore {
  list(): SaveSummary[]; read(slot: SaveSlotId): SaveReadResult; write(slot: SaveSlotId, env: SaveEnvelope): SaveWriteResult; delete(slot: SaveSlotId): void;
  newest(): SaveSummary | null; exportJson(slot: SaveSlotId): string | null; importJson(text: string, slot: SaveSlotId): SaveReadResult | SaveWriteResult;   // export/import: M2 (T-076)
}

// ---- rendering and UI (contracts/view.ts) ----
export interface IRenderer {
  init(host: HTMLElement, config: GameConfig, t: Translate): Promise<void>;
  setTranslator(t: Translate): void;                // called again on language change; relabels room names
  render(snapshot: WorldSnapshot, alpha: number, frameDtSec: number): void;
  setSelection(sel: Selection | null): void;
  readonly onPick: IEventBus<Selection | null>;     // click on patient/staff/slot in the iso view (picking uses depth order)
  handleEvent(e: SimEvent): void;                   // VFX hooks
  resetCamera(): void;                              // fit plan to host (hotkey F). Pan/zoom are handled inside the renderer (wheel, drag, WASD/arrows)
  resize(w: number, h: number): void;
  dispose(): void;
}
// graphics/iso pure helpers (tested), signatures fixed here so graphics tasks agree:
//   worldToScreen(p: {x,y,z?}, r: IsoParams): {x,y}   screenToWorld(p: {x,y}, r: IsoParams): {x,y}   (ground plane)
//   depthKey(p: {x,y,z?}, kindOrder: number, id: number): number   (monotonic sort key)
//   tileAtScreen(p, r, planBounds): {tx,ty} | null
export type Selection = { kind: 'patient' | 'staff'; id: EntityId } | { kind: 'slot'; id: string };
export interface IUi {
  readonly t: Translate;                            // current-language translator; the app passes it to the renderer
  readonly onLanguageChange: IEventBus<Lang>;       // app calls renderer.setTranslator(ui.t) on change
  mount(host: HTMLElement, api: UiApi): void;
  update(snapshot: WorldSnapshot): void;            // called each render frame
  setSelection(sel: Selection | null): void;
  showScreen(screen: 'menu' | 'paused' | 'daySummary' | 'gameOver' | 'victory' | null, data?: unknown): void;
  dispose(): void;
}
export interface UiApi { dispatch(cmd: Command): CommandResult; select(sel: Selection | null): void; newGame(opts?: { seed?: number; hospitalName?: string }): void; resume(): void; quitToMenu(): void; settings: ISettings;
  saves: { list(): SaveSummary[]; saveNow(slot: SaveSlotId): SaveWriteResult; load(slot: SaveSlotId): boolean; continueLatest(): boolean; delete(slot: SaveSlotId): void;
           exportSlot(slot: SaveSlotId): void; importFile(file: File, slot: SaveSlotId): Promise<boolean> };   // export/import: M2
  playTimeMin(): number }
export interface IAudio { unlock(): void; handleEvent(e: SimEvent): void; play(cue: AudioCue): void; setVolume(bus: 'master' | 'sfx' | 'music', v: number): void }
export type AudioCue = 'click' | 'arrival' | 'alarm' | 'discharge' | 'death' | 'suppliesLow' | 'collapse' | 'rankUp' | 'rankDown' | 'victory';
export interface ISettings { get<T>(key: string, fallback: T): T; set<T>(key: string, v: T): void }   // keys include 'lang' (Lang), 'vol.master|sfx|music'

// ---- engine helpers (contracts/engine.ts; implemented in src/engine/core) ----
export interface IRng { next(): number; int(minIncl: number, maxExcl: number): number; pick<T>(a: readonly T[]): T; weighted<T>(items: readonly { item: T; weight: number }[]): T; fork(label: string): IRng; state(): number; setState(s: number): void }
export interface IGameLoop { start(): void; stop(): void; setSpeed(s: Speed): void; onStep(fn: () => void): void; onRender(fn: (alpha: number, frameDtSec: number) => void): void }

// ---- config (contracts/config.ts; JSON in config/, validated by src/engine/config) ----
export interface GameConfig { sim: SimConfig; arrivals: ArrivalConfig; conditions: ConditionConfig[]; staff: StaffConfig; economy: EconomyConfig; strain: StrainConfig; layout: LayoutConfig; upgrades: UpgradeConfig[]; render: RenderConfig; market: MarketConfig; rivals: RivalConfig[];
  progression: ProgressionConfig; research: ResearchConfig[]; contracts: ContractConfig[]; accreditation: AccreditationConfig; automation: AutomationConfig; finance: FinanceConfig; hiring: HiringConfig;
  wardEvents: WardEventConfig[]; marketEvents: MarketEventConfig[]; outpatient: OutpatientConfig;
  botOrder: string[] /* merged from content packs: upgrade/research ids in the order GrowthBot buys them */ }   // M2 parts default to empty/neutral when their files are missing
export interface SimConfig { tickSec: number /*0.1*/; minutesPerTick: number /*0.3*/; startFunds: number; startSupplies: number; startReputation: number; collapseGraceMin: number; debtLimit: number; waitingSeats: number; corridorOverflowCap: number; wardCoverage: number; reassignMin: number;
  careTargetMinByAcuity: Record<'1'|'2'|'3', Minutes> /* a patient is "seen in time" if their first step starts within this wait; start 5 / 30 / 90 */;
  retainTicks: number /* ticks a finished patient stays in SimState before pruning */; historyDays: number /* day-stats ring length, 30 */ }
// All SimConfig keys, including waitingSeats and corridorOverflowCap, live in config/sim.json (NOT arrivals.json).
export interface RenderConfig { tileWidthPx: number /*64*/; tileHeightPx: number /*32*/; elevationPxPerMeter: number /*24*/; zoomMin: number /*0.35*/; zoomMax: number /*2*/; panSpeedPxPerSec: number; palette: Record<string, string> /* + other keys per T-002 */ }
/** Market and win rules. All 0..100 metrics. weights sum to 100. */
export interface MarketConfig {
  roundDays: number /*7: one league week*/; winRounds: number /*3*/; minDayForWin: number /*140*/; minWinScore: number /*72*/;
  weights: Record<MetricId, number>;               // 25 / 30 / 20 / 15 / 10
  windowDays: number /*7: rolling window for player metrics*/;
  finance: { fundsTargetByTier: number[]; dailyNetRefByTier: number[]; fundsWeight: number };   // index = tier - 1, length 6; fundsWeight = share of the funds term vs the daily-net term; see GDD 4.8 formulas
  availability: { inTimeWeight: number /*0.6*/; lostPenaltyMult: number /* penalty multiplier for walkouts and turned-away patients */ };
  quality: { deathPenaltyMult: number /*4*/ };
  satisfaction: { reputationWeight: number /*0.5*/; waitRefMin: Minutes };
  wellbeing: { fatigueWeight: number /*0.6*/ };
  rivalCatchUp: { gapStartPts: number; maxBonusMult: number; trailGapPts: number; maxEaseMult: number };   // mild two-way rubber band, GDD 4.8
  rivalAdapt: { fromStage: number /*4*/; adaptGain: number; adaptMaxBonusPts: number };
  rivalCeilingMax: number /*92: hard cap for every rival*/;
}
/** One stage of a rival's life. Applies from `fromDay` until the next stage starts. */
export interface RivalStageConfig { fromDay: number; strategy: RivalStrategy; driftPerDay: Partial<Metrics>; noisePerDay: number /*pts*/; ceiling: Metrics; newsKey?: string /* log line when the stage starts */ }
/** One simulated rival provider. Names are invented, plain text proper nouns (not i18n keys). No real company names. */
export interface RivalConfig {
  id: string; name: string; color: string /*neutral hex, no brand colours*/;
  start: Metrics; meanReversion: number /*0..1 per day*/; floor: Metrics;
  stages: RivalStageConfig[];                       // sorted by fromDay, first fromDay = 1; M1 has one stage
  descriptionKey: string;                           // i18n key for a one-line strategy blurb
}
/** Tier gates and per-tier economy and plan size. tiers[0] is tier 1. */
export interface TierConfig { tier: number; nameKey: string; minReputation: number; requiredUpgradeIds: string[]; planWidthM: number; planHeightM: number; debtLimit: number; dailyGrant: number; arrivalMult: number }
export interface ProgressionConfig { tiers: TierConfig[] }
/** Effects are modifier ids with values (multipliers are applied multiplicatively, additive keys add). */
export interface UpgradeConfig { id: string; nameKey: string; descKey: string; tier: number; cost: number; minReputation: number; requires: string[]; exclusiveGroup?: string;
  unlocks: { slotIds?: string[]; roomIds?: string[]; conditionIds?: string[]; specialtyIds?: string[] }; effects: Record<ModifierId, number>; improves: MetricId[]; repeatableMax?: number; dailyCost?: number }
export interface ResearchConfig { id: string; nameKey: string; descKey: string; tier: number; cost: number; durationDays: number; requires: string[]; effects: Record<ModifierId, number>; unlocks: { conditionIds?: string[]; upgradeIds?: string[] } }
export interface ContractConfig { id: string; nameKey: string; tier: number; offerFromDay: number; durationDays: number;
  goal: { metric: MetricId | 'avgWaitMin' | 'deathsPer100'; op: '>=' | '<='; value: number }; rewardFunds: number; rewardReputation: number; penaltyFunds: number; penaltyReputation: number }
export interface AccreditationConfig { levels: { level: number; auditDay: number; minMetrics: Partial<Metrics>; requiredUpgradeIds: string[]; rewardEffects: Record<ModifierId, number>; failReputation: number; retryAfterDays: number }[] }
export interface AutomationConfig { rules: { id: string; nameKey: string; kind: 'autoOrderSupplies' | 'autoCallIn' | 'autoRest' | 'hourPolicy'; defaultParam: number; unlockedBy: string | null; costPerDay: number }[] }
export interface FinanceConfig { loanLimitByTier: number[]; interestPctPerDay: number; emergencyFundingAmountByTier: number[]; emergencyCooldownDays: number /*30*/; emergencyReputationCost: number }
export interface HiringConfig { poolSize: number; refreshDays: number /*7*/; skillWageMult: number[]; hireCostWageMult: number /*hire cost = wagePerDay x this*/; trainingPrograms: { id: string; nameKey: string; fromSkill: number; durationDays: number; cost: number; specialtyId?: SpecialtyId }[]; quitRiskPerDayAtLowWellbeing: number }
export interface WardEventConfig { id: string; nameKey: string; minTier: number; chancePerDay: number; durationDays: number; warnMin: Minutes; effects: Record<ModifierId, number> }
export interface MarketEventConfig { id: string; nameKey: string; newsKey: string; minDay: number; chancePerDay: number; durationDays: number; cooldownDays: number; effects: Record<ModifierId, number>; rivalDrift?: Partial<Metrics>; targetRivalId?: string }
export interface OutpatientConfig { referralsPerDayByTier: number[]; waitTargetDays: number; appointmentSlotMin: Minutes; priorityBelowEmergency: boolean }
export interface StepConfig { zone: Zone; slotKind: SlotKind; staff: { role: Role; specialty?: SpecialtyId; count: number }[]; durationMin: Minutes; supplies: number }
export interface ConditionConfig { id: string; nameKey: string; acuity: Acuity[] /*possible acuities*/; minTier: number; weight: number; steps: StepConfig[]; income: number; reputationGain: number; decayPerMinByAcuity: Record<'1'|'2'|'3', number>; walkoutAtZero: boolean }
// ArrivalConfig, StaffConfig, EconomyConfig, StrainConfig, RenderConfig: AS BUILT in src/engine/contracts/config.ts (JSDoc carries units). Summary:
//   ArrivalConfig { baseRatePerHour, hourCurve[24], tierRateMult[6] (DEPRECATED: all 1.0, TierConfig.arrivalMult is authoritative), reputationRateMult[{reputation, mult}] }
//   StaffConfig { wagePerDayByRole, fatiguePerMinBusy, fatigueRecoverPerMin, fatigueSlowAt, fatigueSpeedMult, forcedRestMin, callInCostByRole, callInDelayMin, callInDurationMin, startStaff[{role,post,count}], namePool }
//   EconomyConfig { dailyGrant (tier 1; later tiers TierConfig.dailyGrant), supplyUnitCost, supplyBatchSize, supplyDelayMin, suppliesLowAt, supplyStorageCap, reputationLossPerDeath, reputationLossPerWalkout, fullRepGainWaitMin }
//   StrainConfig { perWaitingOverCapacity, perAcuity1Waiting, acuity1GraceMin, perFatiguedStaff, perSuppliesEmpty, recoveryPerMin, deathSpike, warnAt (60), criticalAt (85) }
//   RenderConfig { tileWidthPx, tileHeightPx, elevationPxPerMeter, zoomMin, zoomMax, panSpeedPxPerSec, wheelZoomStep, fitPaddingPx, wallHeightMeters, furnitureHeightMeters, kindOrder, moveTweenSec, palette,
//                  + (T-079) postWaypoints: Record<Zone, string>, restWaypoint: string, corridorWaypoints: string[], walkSpeedMps: number }
// Other contract notes (as built): all snapshot arrays and snapshot objects are `readonly`; helper types CommandType (= Command['type']), SimEventType (= SimEvent['type']), UiScreen, SaveReadResult, SaveWriteResult, StrainLevel (T-079) are exported.
// Renderer position convention (DECIDED, no new snapshot fields): see section 6c "Agent positions".
export interface LayoutConfig { rooms: { id: string; x: number; y: number; w: number; h: number; labelKey: string; unlockTier: number }[]; slots: { id: string; kind: SlotKind; roomId: string; x: number; y: number; unlockTier: number }[]; entrance: { x: number; y: number }; waypoints: { id: string; x: number; y: number }[] }
```
The code in `src/engine/contracts/**` is now the source of truth for signatures; this section is a reading aid. Contract changes go through the planner (small engine-dev contract tasks such as T-079).

### Composition (src/app/)
```ts
// App owns: GameLoop, ISimulation, IRenderer, IUi, IAudio, state machine.
// each loop step: sim.step(); each render frame: renderer.render(sim.getSnapshot(), alpha, dt); ui.update(snapshot).
// sim.events -> renderer.handleEvent, audio.handleEvent, ui log.
// debug hook for smoke tests: window.__game = { sim, stepTicks(n), snapshot(), dispatch(cmd), seed }
```

## 6. Simulation module map (src/gameplay/sim/)
- `core/Simulation.ts` runs the registered modules in a fixed `order` per tick, then builds the snapshot. Order table (the contract; each module exports `module.ts` with `export const simModule: SimModule`):

  | order | module | role |
  |---|---|---|
  | 10 | automation (M2) | standing orders issue commands as the player would, before queued commands are applied |
  | 20 | (core) | apply queued commands (routed to the module that declares the command type, see below) |
  | 30 | arrivals | new patients (reads `arrivalRateMult`) |
  | 35 | outpatient (M2b) | elective referrals, appointment slots, waiting list stats |
  | 40 | patients | decay, walkouts, deaths, admission policy |
  | 50 | treatment | staff assignment, step progress, coverage, supplies use |
  | 60 | staffing | fatigue, rest, call-in, reassignment |
  | 65 | hiring (M2) | training progress, candidate pool refresh, quitting |
  | 70 | economy | supply deliveries, daily rollover (wages, grant, interest) |
  | 75 | finance (M2) | loans, emergency funding |
  | 80 | strain | strain, alerts, collapse check |
  | 85 | progression (M2) | tier unlock checks (daily), upgrade effects registration |
  | 86 | research, contracts, accreditation, events (M2/M2b) | daily progress, offers, audits, ward events |
  | 89 | (core) | day close on the last tick of a day: push today's `DayStats` into `market.history`, emit `dayEnded`, reset day stats (reserved) |
  | 90 | market | per-tick fatigue sampling; at day rollover player metrics, rivals (by stage), league, round end, win |

  Orders 20 and 89 and the module id `core` are reserved. `state.day++` and `tickOfDay = 0` happen after **all** modules ran, so on a day-end tick every module still sees the ending day number. `dayEnded` fires at order 89, before the market (90) updates the league, so a listener that wants the new league must read the snapshot after `step()` returns.

- `SimModule` (AS BUILT, `src/gameplay/sim/core/module.ts`): `{ id; order; commands?: CommandType[]; init?(state, cfg); newGame?(ctx); validateCommand?(cmd, ctx): CommandResult; applyCommand?(cmd, ctx): void; run(ctx); decorateSnapshot?(snap: MutableSnapshot, state, cfg) }` with `ModuleContext = { state, cfg, rng, events, tick, isDayEnd }`. `validateCommand` runs at dispatch and again at apply time and must not mutate; `applyCommand` runs at order 20 (start of the step). `init` creates `state.ext[id]` defaults (also on restore when the key is missing, so old saves load). `newGame` runs on new games only (initial staff etc.). `decorateSnapshot` runs in module order. `ctx.rng` is the module's own stream, forked once from the run seed by module id and restored from the save by id. `core/pipeline.ts` sorts by `order`, rejects duplicate ids and orders, and fails a test if a command type has no handler. After `collapsed` or `won` only the core tick counter advances.
- **Module authoring rules** (reviewers check these):
  1. Do not read core values (`getMod`, `tierConfig`, config constants) at module top level: `core/pipeline.ts` eager-globs `module.ts` files, so a top-level import-time read creates an import cycle. Read inside functions.
  2. `decorateSnapshot` must copy: never put a reference to live state into the snapshot (the snapshot is readonly to consumers and cached per tick).
  3. Write modifiers only through `setModifierSource` / `clearModifierSource` (T-080 adds a guard test). Never assign into the modifier table in `SimState` directly.
  4. Do not retain `ctx` (it is reused per module per tick after T-080) and do not call `Math.random`, `Date` or the DOM.
  5. Daily work only when `ctx.isDayEnd`; read post-day-close league data after `step()`, not in a `dayEnded` listener (see order table note).
- **RNG**: `Rng` is mulberry32 with a single 2^32 cycle, so forked streams are offsets into the same cycle and may overlap over a very long campaign. Accepted (DECISIONS.md); do not add per-stream algorithms.
- **Restore**: `SimRestoreError` (`src/gameplay/sim/core/errors.ts`) has codes `corrupt`, `tooNew`, `unknownId`, `migrationFailed`. T-080 adds shape-checks so malformed records raise `corrupt` instead of a TypeError later.
- Daily work (market, progression, research, contracts, hiring refresh) runs only on the day-rollover tick, so the per-tick cost stays low.

### 6b. Market module (src/gameplay/sim/market/)
Pure functions on plain inputs so they are testable without the full sim.
- `score/`: `computePlayerMetrics(input: PlayerMetricsInput, cfg): Metrics` where the input is the rolling window of `DayStats`, funds, debt limit, reputation, average and exhausted-share staff fatigue. `compositeScore(metrics, weights): number` = sum(weight x metric) / sum(weights).
- `rivals/`: `stepRivals(rivalStates, cfg, rng, ctx: { day, playerMetrics, playerScore, modifiers }): RivalState[]` run once per day. `activeStage(rival, day)` picks the last stage with `fromDay <= day`. Per metric: drift (stage, with catch-up and adapt bonuses) plus mean reversion plus noise, clamped to `[floor, min(stage ceiling, rivalCeilingMax)]`. Fixed number of RNG draws per rival per day (5 metrics, regardless of strategy, stage or the player). `RivalState = { id, metrics, score, stageIndex }`. A stage change emits a `marketNews` log entry via `newsKey` (the event type is `marketEventStarted` reused with `eventId = 'stage:<rivalId>:<n>'`).
- `league/`: `rankLeague(entries): LeagueEntry[]` (score descending, ties broken by availability then id, so the order is stable) and `WinTracker` (`onRoundEnd(rank, score, day)` returns `{roundsAtTop, won}`; rank 1 increments, otherwise resets to 0; requires `day >= minDayForWin` and `score >= minWinScore`).
- `events/` (M2): market events that apply temporary offsets to the rival and player metric targets. Seeded.
- RNG stream: `rng.fork('market')`. Player-facing text never comes from the sim; only ids (`descriptionKey`, event `nameKey`).
- After `won`: the sim sets `status = 'won'` and behaves like `collapsed` (no logic steps) until `continueEndless`, then sets `status = 'running'`, `hasWon = true`. The win can fire only once. Collapse still applies in endless mode.

### 6c. Isometric rendering notes (src/graphics/)
- Layers (bottom to top): static floor (diamond tiles baked once, for example into one cached Graphics/texture), back walls (only the N and W room edges, so nothing occludes agents), a **depth-sorted layer** holding furniture boxes (beds, bays, seats, desk), patients, staff and floating markers, then a screen-space overlay (vignette, selection ring labels).
- Depth sorting: sort the sorted layer by `depthKey` only when an entity moved or was added (dirty flag), not blindly every frame. Furniture boxes are at most 2 x 1 tiles so a centre-point key is sufficient. An occupant has a higher tie-break than the furniture it sits on.
- Placeholder primitives (no art files): diamond floor tiles with per-room colour, extruded box prisms (three Graphics faces with shaded tints) for beds, bays, desk, seats; patients are small extruded markers whose shape/number encodes acuity, staff are coloured capsules/markers with a D or N label. Projected positions are rounded to whole pixels to avoid shimmer.
- **Agent positions (DECIDED; the sim stays free of coordinates for agents, `PatientView`/`StaffView` get no x/y).** The renderer derives a target world position per frame from the snapshot plus layout config, and moves the drawn position toward it at `RenderConfig.walkSpeedMps` (metres per real second, scaled by the game speed), keeping its own per-id "current position" map (renderer-local, never serialised). Rules, in a pure tested function `agentTarget(view, snapshot, layout, render)`:
  - Patient with `slotId` set: that slot's `x,y` (the patient sorts in front of its furniture). Patient with `slotId` null and phase `waiting` (corridor overflow): the corridor queue, i.e. positions spaced along `RenderConfig.corridorWaypoints` in ascending patient id order. Any other patient with `slotId` null (between steps): stays where it is until it gets a slot. New patients spawn at `layout.entrance`.
  - Staff with `patientId` set (busy): beside that patient's slot (fixed 1 m offset). Idle staff: the anchor `layout.waypoints[RenderConfig.postWaypoints[post]]`, spread on a small deterministic grid by id rank so they do not overlap. `moving`: the same target as idle (the new `post`), so the walk is the tween from the old position. `resting` and `training`: `restWaypoint` (staff room). `offShift`: hidden. Called-in temporary staff spawn at the entrance.
  - Contract impact: none on the snapshot. Four `RenderConfig` keys are added by T-079 (before T-019). Content packs that add zones add a `postWaypoints` entry and a waypoint.
  - Config guard (T-081, in the config loader): every layout slot and waypoint satisfies `x + y <= 128` (the `depthKey` packing limit) and every `postWaypoints` value is a real waypoint id.
- Picking: `screen -> (camera inverse) -> iso ground -> world`. Candidate entities are those whose footprint or marker bounds contain the point. The **topmost** (highest `depthKey`) wins. Otherwise fall back to the tile, and the slot or room at that tile. Pure function, unit-tested with fixed projections.

## 7. Performance budgets
60 FPS at 1080p on integrated GPU; sim step under 1 ms with 80 patients and 40 staff, and an **average under 0.25 ms per tick across a whole 175-day run** (daily work happens once per day, under 5 ms); under 200 draw calls; under 800 display objects; texture memory under 32 MB; JS heap under 150 MB after a 200-day run (no growth trend); `serialize()` under 150 KB and under 20 ms at tier 6; initial bundle under 1 MB gzipped (Pixi included).

## 8. Testing strategy
- **Unit (Vitest, node env)**: RNG, loop accumulator (fake clock), state machine, config validation, every sim module, strain/collapse rules, economy.
- **Determinism**: same seed + same command log gives equal serialised state after N ticks (tests/sim).
- **Two test tiers.** `npm test` is CI-fast: unit tests plus bot scenarios on short horizons (M1: 10 days, M2: at most 30 days, 3-5 seeds, under about 60 s in total). Long-horizon suites live in `tests/**/long/**` and run with `npm run test:long` (vitest config `vitest.long.config.ts`, long timeout, thread pool) and `npm run balance` (T-074, a script that runs seeds in parallel worker threads and prints a table).
- **Bots** (`src/gameplay/bot`): `IdleBot` (does nothing), `SaneBot` (policy, supplies, balanced posts, call-in, no upgrades), `GrowthBot` (SaneBot plus buying upgrades, research, hires and training in `config.botOrder` order, accepting sensible contracts, enabling standing orders). Bots decide at most once per 10 ticks to keep runs fast.
- **Short checks (CI)**: M1: SaneBot survives 10 days on 5 seeds and climbs the league, IdleBot collapses by Day 4 (not on Day 1) and ends last. M2: GrowthBot reaches tier 2 and tier 3 inside their windows is a long-suite check, while CI only checks day 1-30 behaviour (no crash, no runaway funds, determinism, save/restore equivalence).
- **Long balance (not in CI)**: GrowthBot wins within **Day 140-220** (median about Day 175, hours equivalents at fast, normal and slow pace printed) on at least 4 of 5 seeds. Tier unlock checkpoint windows (tier 2: Day 10-19, tier 3: 35-48, tier 4: 70-84, tier 5: 104-118, tier 6: 138-154) hold on at least 4 of 5 seeds. A SaneBot that never buys upgrades does not win by Day 260 on at least 4 of 5 seeds. IdleBot collapses by Day 4. No rival exceeds 92. The leader changes or the gap is under 15 points at Day 60 and Day 120 on at least 3 seeds. Average tick time under 0.25 ms. Save, restore and continue at Day 90 gives the same end state as an uninterrupted run (determinism at length).
- The win flow is also tested at M1 with a test-only market config override (`winRounds: 1, minDayForWin: 1, minWinScore: 0`).
- **Save tests**: envelope round-trip through a mock storage, migration chain with committed fixture saves, corrupt and too-new rejection, quota failure handling, and restore equivalence after N ticks (tests/engine/save and tests/sim/integration).
- **Guard test (no real names)**: `tests/sim/config/noRealNames.test.ts` reads every file under `src/`, `config/`, `assets/` and `index.html`, normalises case and diacritics, and fails if any of the three removed real provider names appears. The names are built from split fragments inside the test (`'terveys' + 'talo'`, `'mehi' + 'lainen'`, `'pihlaja' + 'linna'`) so the repo does not contain them as whole words, and the test file itself lives in `tests/`, outside the scanned folders.
- **Market**: pure-function tests for each metric formula, rival step determinism (same seed gives the same table after N days), rank tie-breaks, win tracker (streak reset, floor conditions, fires once).
- **i18n**: a test fails if any key exists in one language table and not the other, if any config `*Key` (conditions, rooms, rival descriptions, events) is missing in either, or if a `{param}` placeholder set differs between languages.
- **Isometric**: `worldToScreen`/`screenToWorld` round-trip (property-style over a grid and random points, tolerance 1e-9), depth-key ordering cases (agent on bed, two agents on a diagonal), picking priority tests.
- **Smoke (Playwright, `npm run smoke`)**: build, serve with `vite preview`, open the page headless, fail on console errors or uncaught exceptions, advance 600 ticks with `window.__game.stepTicks`, save screenshots to `artifacts/screenshots/` (menu, playing, game over). The reviewer reads the screenshots.
- UI tests may use `happy-dom` (dev dependency) for DOM-only logic. Renderer logic that doesn't need WebGL (layout mapping, colour mapping) is split into pure functions and unit tested.

## 9. Risks
- Headless WebGL: mitigated by swiftshader flags in smoke script. Fallback is to add `?renderer=canvas-debug` later only if needed.
- Balance is tuning-heavy: all numbers are in `config/`, and the bot tests catch regressions.
- Isometric depth sorting artefacts (large objects): mitigated by small furniture boxes, back-only walls and a unit-tested depth key. No overhanging geometry in M1.
- Win pace and rival strength are tuning-heavy: all in `config/market.json` and `config/rivals.json`, guarded by the long balance suite. Risk: a 15-hour arc may feel repetitive. Mitigation: a new system or decision type at every tier, exclusive choices, standing orders that shift play from tactical to strategic, and events that vary the days.
- Long runs are slow to test (about 840k ticks for a win). Mitigation: per-tick cost budget, bots decide every 10 ticks, parallel workers, CI limited to short horizons, and the long suite on demand.
- Save compatibility: every sim state change needs `SIM_VERSION` handling. Mitigation: module `init` defaults for missing `ext` keys, migration chain, committed fixture saves, and a lint-style test that fails when the serialised shape changes without a version bump (snapshot of the state's key tree).
- localStorage quota (about 5 MB): saves under 150 KB, at most 11 slots, quota errors shown to the player, export to file as backup.
- Scope risk: M2 and M2b contain many systems. Mitigation: content packs are data, systems are small modules with a shared modifier registry, and the first playable end-to-end win is tracked in T-040.
- Parallel work on one sim: module folders are disjoint, and `Simulation.ts` is only touched by the integration task.
