# GDD: "Ward Shift" (working title)

> Original user brief (Finnish, verbatim):
> "PELIIDEA
> Pelaaja pyörittää sairaalaa. Potilaita saapuu jatkuvasti, ja pelaaja päättää resurssien käytöstä niin, että potilaat saavat hoitoa ajoissa ilman että osasto kaatuu. Tarkoituksena on kehittää osastoa jatkuvasti siten, että se kehittyy ja saa lisää resursseja ja hoitomahdollisuuksia. Voi myös olla 2d peli."
>
> English: The player runs a hospital. Patients keep arriving; the player decides how resources are used so patients are treated in time without the ward collapsing. The aim is to keep developing the ward so it grows and gains resources and treatment options. It can also be a 2D game.

Legend: **[USER]** = stated by the user. **[ASSUMED]** = planner default, changeable.

## 1. Pitch
You run a hospital in **Helsinki** and compete with private healthcare providers for the title of the city's leading hospital. Patients arrive without pause, each with a condition, an urgency and a patience that drains while they wait. You decide who is treated first, where your doctors and nurses work, and what to spend on, and you keep the ward from being overwhelmed. Earned money and reputation let you grow from a single ward into a large hospital with more beds, new rooms and departments, specialist staff, research and new treatments, and a league table shows whether you are beating the rivals. A full campaign takes **10 to 20 hours** (a win around Day 175 at the median), played over many sessions with saving and resuming.

- Genre: real-time-with-pause management sim [USER: hospital management; ASSUMED: real-time with pause].
- Dimension: **isometric 2.5D** [USER, DECIDED]. Fixed-angle 2:1 isometric view of the hospital floor, drawn with simple primitives first.
- Platform: desktop web browser (Chromium/Firefox), mouse + keyboard [ASSUMED]. Layout is responsive down to 1280x720.
- Camera: fixed isometric angle (no rotation), **pan** (right or middle mouse drag, WASD/arrows) and **zoom** (wheel, 0.5x to 2x), F recentres [from M1]. No player avatar. The player is the manager and acts through UI clicks.
- Tone [USER confirmed]: grounded, calm and readable. Deaths are shown non-graphically (patient marker fades out, a counter ticks up). Conditions and treatments are generic and simplified, not medical advice.
- Languages [USER]: **Finnish and English** from the start, switchable in game (see section 11).

## 2. Core loop
- **Every 30 s (real time):** look at the waiting room and the staff and bed status. Pick who is admitted next, move a nurse or doctor between Emergency and Ward posts, and react to an alert (low supplies, an acuity-1 patient arriving).
- **Every 5 min:** one game day passes (8 min at 1x speed, 4 min at 2x, 2 min at 4x). Funds, supplies and strain move. Order supplies, call in extra staff for the evening surge (early game), or check the day summary and spend on an upgrade, a hire, a training course or a research project (later).
- **Every league round (7 game days, about 35 real minutes):** check the league table. See which metric (finance, availability, quality, satisfaction, wellbeing) is dragging you down versus the rivals, and aim spending at it. Contracts and audits (from tier 4) are reviewed here too.
- **Every session (about 1 to 2 hours):** play through a stretch of days, usually one phase or half a phase, finishing each with a day summary. Autosave runs at each day end, so closing the tab is safe. Each session should end with a new unlock, a new tier or a clear next goal.
- **Whole campaign (10 to 20 hours):** grow through six tiers (section 4.6) and win by holding **rank #1 for 3 consecutive league rounds** (section 4.8). A campaign ends in collapse (game over, with the option to load an autosave) or victory, and after victory you may continue in endless mode.

## 3. Resources [ASSUMED mapping of the user's "resources"]
| Resource | Meaning | Where it comes from / goes |
|---|---|---|
| Funds | Money | + per treated patient, + daily grant; - wages, supply orders, call-in staff, upgrades |
| Supplies | Consumable stock (dressings, drugs) | bought in batches; consumed by treatment steps |
| Staff (doctors, nurses, later specialists and technicians) | Workers with a post, skill level, specialty and fatigue | called in on demand (M1), hired and trained (M2) |
| Beds | Ward slots (long recovery) | upgrades add beds |
| Bays | Emergency treatment slots (short, intensive) | upgrades add bays |
| Research | Projects that take funds and days (M2) | unlock treatments, efficiency and upgrades |
| Loan | Optional borrowing with daily interest (M2) | smooths cash flow, raises debt exposure |
| Reputation | Score 0-100 earned by timely treatment, lost by deaths/walkouts | gates tiers and upgrades (M2), scales arrival rate, feeds the satisfaction metric |
| League score | Composite 0-100 of five metrics, compared with rival providers | see 4.8 |
| Strain | 0-100 ward overload meter (the "collapse" meter) | see 4.4 |

## 4. Mechanics

### 4.1 Patient arrival
- Inputs: none (automatic). Rules: arrivals follow a seeded random process (Poisson via exponential gaps) whose rate depends on hour of day (daytime peak, evening surge), tier and reputation. Each arrival picks a condition from the tier's weighted table.
- Feedback: patient icon appears at the entrance and walks to a waiting seat. If no seat is free the patient stands in the corridor, which raises strain faster. An alert plays for acuity 1.
- Tuning: `config/arrivals.json` has `baseRatePerHour` (start 1.5), `hourCurve[24]` and `reputationRateMult` (the tier multiplier is `TierConfig.arrivalMult`, section 4.6). `config/sim.json` has `waitingSeats` (start 6) and `corridorOverflowCap` (4, beyond which patients are turned away and count as walkouts).

### 4.2 Triage and admission
- Inputs: click a waiting patient, then **Admit**. Or set a policy: `manual` | `fifo` | `acuity` (acuity-first, tie-break longest wait). Hotkeys: A admit selected, 1/2/3 policy.
- Rules: each patient has acuity 1 (immediate), 2 (urgent) or 3 (standard) and `stability` 0-100. While waiting, stability falls at `decayPerMin[acuity]`. At 0: acuity 1 and 2 patients **die**, acuity 3 patients **walk out**. Admission places the patient into the first step of their treatment as soon as the needed slot and staff are free (otherwise they wait in "admitted, queued", still decaying at half rate).
- Feedback: stability ring around the patient icon (green to amber to red), a pulse at under 25%, sound cues, and a log entry on death or walkout.

### 4.3 Treatment pipeline and staff allocation
- A condition is an ordered list of **steps**. A step has: `zone` (`emergency` or `ward`), `slotKind` (`bay` or `bed`), `role`, `staffCount`, `durationMin`, `supplies`.
- **Emergency steps** fully occupy the staff member(s) and a bay for the duration. **Ward steps** occupy a bed for the duration. They need a **ward nurse to cover the bed**. In config a ward step lists `staff: [{role: 'nurse', count: 1}]`, which means **coverage, not exclusive occupation**: one ward-post nurse covers up to `wardCoverage` beds (start 3, plus `wardCoverageBonus`) at once and stays free for other work in the ward. Beds without coverage pause their progress.
- Each staff member has a **post** (`emergency` or `ward`). Inputs: drag a staff token, or select and press a post button. Changing post takes `reassignMin` (10 min) of transit. Staff only work steps in their post's zone. Idle staff in the right zone pick the next ready step automatically.
- Staff **fatigue** (0-100) rises while busy and falls while resting. Above `fatigueSlowAt` (70) staff work `fatigueSpeedMult` (0.7x) slower. At 100 they must rest for `forcedRestMin`. A **break** command lets the player rest staff on purpose. Fatigue starts in M1 as a simple linear model.
- **Call in staff**: pay `callInCost`, and a temporary doctor or nurse arrives after `callInDelayMin` (30) and stays for `callInDurationMin` (480).
- Starter conditions (all generic, values are starting points in `config/conditions.json`):
  | Condition | Acuity | Steps | Income |
  |---|---|---|---|
  | Minor injury | 3 | Emergency: nurse, bay, 15 min, 1 supply | 80 |
  | Infection | 2 or 3 | Emergency: doctor, bay, 10 min, 0 supply. Ward: bed, 90 min, 2 supplies | 220 |
  | Fracture | 2 | Emergency: doctor + nurse, bay, 25 min, 2 supplies. Ward: bed, 60 min, 1 supply | 300 |
  | Cardiac event | 1 | Emergency: doctor + nurse, bay, 20 min, 2 supplies. Ward: bed, 120 min, 3 supplies | 600 |
- Treatment completes, the patient is discharged, the slot is freed and income is paid. A patient who dies mid-treatment is removed. A treated patient's reputation gain is bigger the shorter their wait.
- Feedback: progress bar under the slot, the staff token animates between the post and the slot, a floating "+220" on discharge.

### 4.4 Strain and collapse [USER: "ilman että osasto kaatuu"]
- Strain is 0-100. Per game minute it rises by: `perWaitingOverCapacity` per patient beyond the waiting seats, `perAcuity1Waiting` for each acuity 1 patient waiting more than `acuity1GraceMin`, `perFatiguedStaff` for each staff member at 100 fatigue, and `perSuppliesEmpty` while supplies are 0 and a patient needs them. It drops by `recoveryPerMin` when waiting patients are at most half the seats. Each death adds `deathSpike`.
- **Collapse**: when strain stays at 100 for `collapseGraceMin` (60 game min), or funds fall below `-debtLimit` (2000 at tier 1, rising per tier in `config/progression.json`), the ward collapses. Game over shows the cause and the day summary, and offers **Load last autosave** (the autosave ring keeps the last 3 day ends, so a bad evening costs at most a few minutes, not hours). From M2 the player may also take a **loan** or request **emergency funding** once per cooldown (section 4.6) to avoid a debt collapse.
- Feedback: a strain bar in the HUD with a warning (amber at 60, red at 85), a screen-edge vignette and a pulsing alarm at 85+, and a countdown timer to collapse while at 100.

### 4.5 Economy
- Income per discharge (`config/conditions.json`), plus a daily grant `dailyGrant` (300) at day end. Costs: wages per staff per day (`wagePerDay`: doctor 160, nurse 100), supplies at `supplyUnitCost` (10) in batches of 10 (arrive after `supplyDelayMin` 20), call-in premium.
- Target feel: a competent player at Day 1-3 earns a modest surplus, and an idle or careless player goes into debt by Day 2-3.
- **Measured gaps (M0 review) that the balance tasks must close**: with `startFunds` 1500 an idle player only reaches 0 around Day 4-5 (target: negative funds by the end of Day 3), and a well-run tier 1 ward nets about 3,990 EUR/day (income about 4,000 against about 620 wages), which is not "modest". Targets for tier 1: a competent player nets roughly +300 to +900 EUR/day (enough to save for the first upgrade in about 3 to 5 days, not instantly), the idle player is below 0 by the end of Day 3. Levers: `startFunds`, condition `income`, `dailyGrant`, wages, supply prices. Acceptance lives in T-016, T-018, T-037 and T-040.
- Scaling over the arc: `dailyGrant`, `debtLimit` and arrival volume rise per tier (`config/progression.json`), wages grow with every hire, and the finance metric uses per-tier targets (`fundsTargetByTier`, `dailyNetRefByTier`), so being rich at tier 1 is not the same as being healthy at tier 5. A healthy mid-game run keeps funds roughly 2 to 4 days of costs in reserve and spends the rest on the next unlock. Sensible cap: no run should reach more than about 30 days of costs in cash (bot test checks for runaway funds).

### 4.6 Progression and the long arc (M2, M2b) [USER: "kehittyy ja saa lisää resursseja ja hoitomahdollisuuksia"; USER: 10-20 hours to win]
The hospital passes through **6 tiers** (phases). A tier unlocks when the player has enough **reputation** and has bought its **required upgrades** (`config/progression.json`). Each tier adds new rooms, treatments and at least one new system or decision type, so the 10 to 20 hours is varied and not only a bigger version of Day 1. Day ranges are what a competent bot (GrowthBot) achieves and are checked by the balance suite (section 4.9). Real hours use the reference pace of 5.2 min per game day.

| Tier / phase | Days (bot) | Real hours (cumulative) | New rooms and capacity | New staff and treatments | New systems and decisions | Rival stage |
|---|---|---|---|---|---|---|
| 1 Ward | 1-12 | 0-1.0 | 7 base rooms, upgrades to 6 beds, 4 bays, 8 seats | 2 doctors + 3 nurses, 4 starter conditions | admit order, posts, supplies, call-in, strain | 1: all steady, ceilings near 70 |
| 2 Clinic | 13-40 | 1.0-3.5 | Imaging, Pharmacy | permanent hires with skill levels 1-3, training courses, 5 new conditions (respiratory distress, abdominal pain, laceration, minor burn, allergic reaction) | hiring pool, training, ward events (outbreak, shortage, illness), first standing orders (auto-order supplies), first loan | 2: strategies diverge, ceilings near 76 |
| 3 Department | 41-75 | 3.5-6.5 | Laboratory, high-dependency unit, Ward B, Diagnostics zone | specialist role with specialties (choose 2 of 3 lines first: cardiac, bone and joint, internal), 6 new conditions | research (first projects), exclusive choices, more automation, staff exhaustion becomes a real constraint | 3: rivals expand, ceilings near 82 |
| 4 Hospital | 76-110 | 6.5-9.5 | Operating theatre, rehabilitation unit, outpatient clinic | technicians, surgical pipelines with prep, theatre and recovery steps, 8 new conditions | outpatient and elective waiting list (scheduled demand vs emergencies), funding contracts, first accreditation audit | 4: rivals adapt to your strongest metric, ceilings near 86 |
| 5 Regional centre | 111-145 | 9.5-12.6 | Specialist centres (cardiac, trauma, from the tier 3 choice and a third line at higher cost), teaching unit | residents (cheap, slow-growing staff pipeline), 6 new conditions, equipment research | research tier 2, accreditation level 2, rival poaching of exhausted staff, contracts with performance targets | 5: peak competition, ceilings near 90 |
| 6 Leading hospital | 146-180+ | 12.6-15.5+ | Final capacity (plan 72 x 40 m), network clinic (extra regional demand) | last 4 conditions, last research projects | accreditation level 3, protect the lead vs. take risks, win streak | 6: strongest rivals with more volatility (aggressive growth wobbles), ceilings near 92 |

- **Content volume targets (minimums):** 33 conditions in total (4 + 5 + 6 + 8 + 6 + 4), about 60 upgrades, about 20 research projects, about 12 contracts, 3 accreditation levels, 5 specialties, 4 roles (doctor, nurse, specialist, technician). Content is data in `config/content/tier<N>/` packs.
- **Upgrades** (bought with funds, gated by reputation and prerequisites): capacity (+bed, +bay, +seats, storage), rooms (Imaging, Pharmacy, Laboratory, HDU, theatre ...), staff (permanent hires, training), operations (standing orders, operations office), and efficiency modifiers. Some upgrades are **exclusive choices** (taking one locks another in the same group, with a costly late alternative), so two playthroughs differ. Every upgrade lists which league metric it tends to improve.
- **Staff**: a weekly **candidate pool** (role, specialty, skill level 1-5, wage, hire cost). Training programmes take days and raise skill (speed up, fatigue rate down) at a cost. Wages grow with skill. Turnover: staff with low wellbeing may quit, and from tier 5 rivals may poach exhausted staff (a market event). Specialists are required by specialist steps. Technicians run imaging and laboratory steps. Staff posts expand to `emergency`, `ward`, `diagnostics`, `theatre`, `clinic` as rooms unlock.
- **Research** (tier 3 onward): the player starts a project (cost in funds, duration in game days) in a research slot (1 slot, 2 with the research unit). Completing it applies modifiers (for example shorter diagnosis, cheaper supplies, a protocol that lowers strain) or unlocks conditions and upgrades. Choices matter because research slots are limited.
- **Outpatient and elective waiting list** (tier 4): scheduled patients arrive from a referral list with a waiting time target in days, and are seen in clinic rooms and theatres. If capacity is short, the waiting list grows and the availability metric falls. Emergencies take priority for shared staff, which creates a real trade-off.
- **Funding contracts** (tier 4 onward): offers with obligations (for example "keep average wait under X for 14 days", "no more than Y deaths per 100 patients") that pay a reward or cost reputation and funds on failure. The player accepts or declines, and cannot hold more than a few at a time.
- **Accreditation audits** (tier 4 onward, levels 1-3 at fixed days): a review of league metrics and required upgrades. Passing gives a permanent modifier (reputation gain, lower costs), failing delays the reward and costs reputation. A calm "inspection day" tone, not a punishment.
- **Standing orders (automation)**: rules the player enables so late-game play is about strategy, not clicks. Examples: auto-order supplies when below N batches, auto-call-in when strain exceeds N, auto-rest staff at fatigue N, default policy by hour. Basic orders unlock at tier 2 and the rest with the operations office. Automation costs a small fee per day and never overrides explicit commands.
- **Finance tools** (M2): loans (limit per tier, daily interest), and one **emergency funding** request per cooldown (30 game days) that adds funds but costs reputation. Neither is free, so they smooth cash flow and do not replace good play.
- **Random ward events** (M2): outbreak surge (more infections for a day or two), supply shortage (delay doubled), staff illness (one off shift), a heat or cold spell, a local incident that sends several acuity 2 patients at once. Always warned in the log, a short duration, and tuned by tier.
- **Arrival volume by tier**: `TierConfig.arrivalMult` 1, 1.7, 2.7, 4, 5.7, 7.3 (about 1.5 to 11 patients per hour at the daily peak after the hour curve), plus reputation scaling. This is the authoritative tier multiplier; the old `ArrivalConfig.tierRateMult` values are superseded (all 1.0, deprecated, removed by T-081). Within a tier the rate plateaus, so capacity upgrades relieve pressure.
- The campaign goal is the league win (4.8). There is no fixed day count, but the intended arc is above.

### 4.9 Pacing and time to win [USER: 10-20 hours]
- One game day is 4800 ticks (1440 min at 0.3 min per tick, 10 ticks per real second at 1x). Real minutes per day: 8.0 at 1x, 4.0 at 2x, 2.0 at 4x, plus paused management time (day summary, shopping, league).
- **Reference ("normal") pace** = 30% of days at 4x, 50% at 2x, 20% at 1x, plus about 1 min of management per day = **5.2 real minutes per game day**. Fast pace (80% at 4x) is about 3.2 min per day. Slow pace (40% at 1x) is about 6.7 min per day.

| Bot win day | Normal pace (5.2 min/day) | Fast pace (3.2) | Slow pace (6.7) |
|---|---|---|---|
| Day 140 (earliest allowed, `minDayForWin`) | 12.1 h | 7.5 h | 15.6 h |
| Day 175 (target median) | 15.2 h | 9.3 h | 19.5 h |
| Day 220 (latest accepted for the bot) | 19.1 h | 11.7 h | 24.6 h |

- The target is therefore **12 to 19 hours at normal pace, median about 15 hours**. A human who plays slower than the bot (mistakes, exploring, reading) lands near 15 to 20 hours, and a very quick player near 10. The balance suite prints these hour equivalents for every run.
- Rolling-window metrics (`windowDays` 7) and weekly rounds mean one bad day does not decide the table, and there is no reward for rushing.

### 4.10 Session structure and long-campaign comfort
- Autosave at every day end (ring of 3), manual slots (5), milestone saves at each tier unlock. Quitting mid-day is safe because the autosave from the last day end exists and a mid-day save can also be made manually.
- Tier unlock shows a short **phase card** (what is new, what to try, current league standing). Day summary shows total play time. The Victory screen shows days and real play time.
- Standing orders (above) keep quiet stretches fast. The max speed stays 4x.

### 4.8 Market, league and win condition [USER: "leading hospital in Helsinki beating private companies ... measured by budget, care availability and maybe other sensible metrics"]
**Setting.** Your hospital (named by you at game start) competes in the Helsinki healthcare market against simulated rival providers. Rivals are fictional, with **invented names** (no real companies are named anywhere in the game, and a guard test enforces this). They are defined in `config/rivals.json`, with plain text names, neutral colours and no logos.

**Metrics** (each 0-100, higher is better; displayed as bars in the league table):
| Metric | Meaning (player) | Formula (all constants in `config/market.json`) |
|---|---|---|
| Finance (budget health) [USER] | Money in the bank and daily surplus | `0.5 x fundsScore + 0.5 x marginScore`. fundsScore = clamp(100 x (funds + debtLimit) / (fundsTarget + debtLimit)). marginScore = clamp(50 + 50 x avgDailyNet / dailyNetRef) over the rolling window. `fundsTarget`, `dailyNetRef` and `debtLimit` are looked up by the current tier (`fundsTargetByTier`, `dailyNetRefByTier`), and outstanding loans reduce funds in the formula |
| Care availability [USER] | Patients seen in time, few lost | `inTimeWeight x inTimePct + (1 - inTimeWeight) x (100 - lostPct x 2)`, where inTimePct = seenInTime / seen (first step started within `careTargetMinByAcuity`: 5 / 30 / 90 min for acuity 1/2/3), lostPct = walkedOut / arrived (incl. turned away). No data gives 50 |
| Treatment quality [planner] | Outcomes | `100 - deathPenaltyMult x deathRatePct`, deathRate = died / (treated + died), clamped 0-100 |
| Patient satisfaction [planner] | Reputation and waiting | `0.5 x reputation + 0.5 x waitScore`, waitScore = clamp(100 - 100 x avgWaitMin / waitRefMin) |
| Staff wellbeing [planner] | Fatigue and burnout | `100 - (0.6 x avgFatiguePct + 0.4 x exhaustedShare x 100)` averaged over the window (sampled every tick) |

**Composite score** = weighted average of the five metrics. Default weights Finance 25, Availability 30, Quality 20, Satisfaction 15, Wellbeing 10 (shown in the UI so the score is never a black box). The player metrics use a rolling window of `windowDays` (7) days.

**Rivals (evolve across the whole arc).** Each rival has five metrics and a list of **stages**. A stage starts on a day (`fromDay`) and sets the strategy, drift, noise and per-metric ceilings used from then on, so rivals grow and change tactics as the campaign moves through the six phases (see the table in 4.6). Once per game day, per metric: `m += drift + (anchor - m) x meanReversion + noise + adapt`, where noise is uniform in +-`noisePerDay` from the `market` RNG stream, clamped to the rival's floor and the current stage ceiling. Rivals do not simulate patients. Rules that keep rivals competitive and not unbeatable:
- **Two-way catch-up (mild):** when the player leads the best rival by more than `gapStartPts`, positive drift is multiplied up to `maxBonusMult`. When the player trails by more than `trailGapPts` for a whole round, rival positive drift is reduced by up to `maxEaseMult` (a soft grace, never a hand-out).
- **Adapt:** from stage 4, a rival invests in the metric where the player's lead over it is largest (drift bonus up to `adaptMaxBonusPts` per day, scaled by `adaptGain` per point of gap). So a one-trick strategy stops working and a balanced hospital is rewarded.
- **Rival milestones** (market events, M2): expansion (a drift boost for a few days), staff poaching, a price war (finance anchor shifts).
- Strategies (per stage): `steady` (small positive drift everywhere, low noise), `qualityFocus` (strong quality and satisfaction, slower finance), `costCutting` (strong finance and some availability, wellbeing and quality drift down), `aggressiveGrowth` (fast availability and finance, high noise, can overtake and can wobble).
- Ceilings by stage (composite near): 70, 76, 82, 86, 90, 92. No rival exceeds 92 in any stage. The best rival is expected to sit near 78-86 composite around Day 140-175, so the player needs about 85 or more, which is only reached with a developed tier 5 or 6 hospital.

Roster (all in `config/rivals.json`; invented names; start values are approximate composite scores, tunable):
| id | Name | Stage 1 strategy | Start score | In |
|---|---|---|---|---|
| sinikallio | Sinikallio Terveys | steady | ~64 | M1 |
| koivuniemi | Koivuniemi Lääkärikeskus | qualityFocus | ~64 | M1 |
| valonkaari | Valonkaari Klinikat | costCutting | ~62 | M2 |
| pohjantahti | Pohjantähti Klinikat | aggressiveGrowth | ~52 | M2 |
| merikaari | Merikaari Terveys | steady | ~55 | M2 |
The player starts around 50 (last or second to last), so the climb is the game. Names are plain text proper nouns in the config, never i18n keys.

**League table.** An in-game panel (opened with L or a top bar rank badge) lists rank, name, composite score, five metric bars, a rank-change arrow and, for the player, "rounds at #1: n / 3". The table is **live**: recomputed at each day end. Hovering a column explains the metric and its weight.

**Win condition.** At the end of each **league round** (every `roundDays` = 7 game days, a league week) the player's rank is checked. Rank #1 increments `roundsAtTop`, any other rank resets it to 0. When `roundsAtTop` reaches `winRounds` (3, a 21-day streak), and `day >= minDayForWin` (140) and the player's score is at least `minWinScore` (72), the game is won. Intended pace: a competent player wins around **Day 175 (window Day 140-220), about 15 hours (window 12-19 h) at normal pace** (section 4.9). The Victory screen shows the final table, the day and the real play time, and offers **Continue (endless)** or Main menu. In endless mode the league keeps running and ward collapse still ends the run, but there is no second win.

**Loss condition** is unchanged: ward collapse (strain or debt, 4.4). Being ranked low is not a loss.

**Market events** (M2, `config/marketEvents.json`): sector-wide flu season (arrival rate up, availability harder for everyone), staff shortage in the sector (wellbeing drops for all, call-in costs more), funding change (finance anchors shift), a rival expansion (one rival gets a drift boost for a few days), a price war (finance anchors shift), and from tier 5 staff poaching by a rival. They are announced in a news line in the log, with duration in days, and appear more often later in the arc.

### 4.7 Game speed
Pause, 1x, 2x, 4x (hotkeys Space, 1, 2, 3). Pausing allows issuing commands. Commands issued while paused are applied on the next tick.

## 5. Controls
Mouse: click select (picking uses isometric depth order, the topmost entity under the cursor wins), drag staff to posts, right/middle-drag or WASD/arrows pan, wheel zooms. Keys: Space pause, 1/2/3 speeds (while Shift is not held), A admit, Tab cycle waiting patients, L league table, F recentre camera, Esc menu. A language button (FI/EN) is in the top bar. All actions also have visible buttons. No gamepad.

## 6. Player controller spec
There is no avatar. "Controller" means the input and selection model:
- Single selection (patient, staff or slot). Hover shows a tooltip. Click empty space deselects.
- Commands are queued and applied at the start of the next sim tick (deterministic and replayable).
- Input latency target: command visible in the UI within 1 frame.

## 7. World and layout
- Single hospital floor plan on a tile grid, 1 tile = 1 m x 1 m, a 40 x 24 m area at tier 1, growing in steps to 72 x 40 m at tier 6 (new rooms unlock as new areas of the same plan; plan size per tier is in `config/progression.json`). At the largest size the plan is about 3600 px wide at zoom 1, so zoom goes down to 0.35 and a small minimap helps (M2b). Simulation positions are plain grid coordinates (+x east, +y south). The isometric look (2:1 diamond tiles, 64 x 32 px, box-shaped rooms, beds and bays) is applied only by the renderer. The plan is about 2048 x 1024 px at zoom 1, so the view starts fitted to the window with pan and zoom.
- Setting flavour: Helsinki is expressed through names, texts and the league (the hospital name, rival providers, news lines, euro currency). No real map or landmarks.
- Rooms (tier 1): Entrance, Waiting room (6 seats), Triage desk, Emergency area (3 bays), Ward (4 beds), Supply cupboard, Staff room. Rooms added later by tier: Imaging and Pharmacy (2), Laboratory, High-dependency unit and Ward B (3), Operating theatre, Rehabilitation and Outpatient clinic rooms (4), Cardiac centre, Trauma centre and Teaching unit (5), Network clinic and expanded wings (6).
- Layout lives in `config/layout.json`: rooms (rects), slots (id, kind, position) and walkways. The sim references **slot ids** only. The renderer maps slot ids to screen positions.
- No streaming or loading beyond one static scene.

## 8. Entities
- **Patient**: condition, acuity, stability, phase (`waiting`, `treating`, `recovering`, `discharged`, `died`, `walkedOut`), current step, slot, staff.
- **Staff**: role (doctor, nurse, later specialist and technician), name (generated from a small list), post, fatigue, state (`idle`, `moving`, `busy`, `resting`, `offShift`, `training`), skill level 1-5 and specialty (M2), wage.
- **Slot**: seat, desk, bay, bed (later: imaging, pharmacy, HDU, lab, theatre, rehab, clinic room), with occupant and locked flag.
- **Supplies** and **Funds** are global counters, not entities.
- **Rival provider** (not an entity in the ward, a market record): id, name, strategy, five metrics, composite score, rank.
- AI: patients and staff are driven by the simulation rules above (no pathfinding in M1: they move in straight lines or via waypoints defined in the layout; rendering tweens them and projects to isometric). Rivals follow the daily rule in 4.8.

## 9. Art direction
- Style: clean flat vector in fixed 2:1 isometric, calm clinical palette (soft teal/grey floor, white walls, Nordic light) with clear signal colours. Colour is never the sole carrier of information (acuity also uses shape or number: 1 = triangle, 2 = diamond, 3 = circle).
- M1 placeholders (no art files, generated at runtime): diamond floor tiles tinted per room, low back walls only, extruded box shapes for beds, bays, triage desk and seats, small extruded markers for patients (shape by acuity), coloured capsules with a D or N letter for staff, plain bars for progress. Rival logos and brand art are never used (rivals are text and a neutral colour swatch).
- M3: optional simple vector sprites (SVG to texture) in two iso facings, at most 512x512 per texture atlas page, 2048x2048 total texture memory under 32 MB.
- Budgets: under 800 sprites/graphics objects on screen (up to 80 patients and 40 staff at tier 6), under 200 draw calls, 60 FPS at 1080p on integrated graphics.

## 10. Audio
Synthesised via WebAudio (no asset files in M1): UI click, new patient, urgent alarm, discharge chime, death sting (soft), supplies low, collapse. Ambient music is optional in M3. Master/SFX/music sliders in settings.

## 11. UI / HUD / menus
- HUD (top bar): hospital name, day and clock, speed buttons, funds (euro), supplies, reputation, strain bar, **league rank badge** (for example "#3 / 3", opens the league panel), language switch FI/EN.
- League panel (overlay, key L): table described in 4.8 plus the "rounds at #1" progress and the next round in N days. Day summary also shows rank and rank change.
- Left panel: waiting queue list (acuity icon, condition, stability bar, wait time), sorted by policy. Policy selector.
- Right panel: staff roster (post toggles, fatigue bars), actions (order supplies, call in doctor/nurse), selection inspector.
- Bottom: event log, last 5 lines, expandable.
- Menus: Start (New game with seed and **hospital name** field, **Continue** (latest save, from M1), Load (slot list, M2), Settings), Pause (with Save), Day summary (with total play time), Game over (cause, stats, **Load last autosave**, Retry, Menu), **Victory** (final table, days and play time, Continue endless / Menu).
- Later panels (M2 and M2b): Shop (upgrades, tier progress), Staff (hiring pool, training, specialties), Research, Contracts and Audits, Standing orders, Finance (loan, emergency funding), Elective waiting list. Phase card on each tier unlock. A short list of "what to do next" hints at the top of the Shop keeps long sessions oriented.
- Language [USER]: Finnish (`fi`) and English (`en`) from the start. Every player-facing string uses i18n keys with both tables complete (a test fails on any missing key). Default language from the browser (fi if `navigator.language` starts with "fi"), switchable at any time and remembered. Rival names, staff names and the hospital name are proper nouns and are not translated. Money is shown in euro, formatted per language. Finnish texts must fit the layout (allow about 30% longer strings than English).
- Default hospital name when the player leaves the field empty: "Kaupunginsairaala" (fi) / "City Hospital" (en).
- Accessibility: keyboard reachable buttons, text scale option, non-colour cues (M3 full pass).

## 12. Save/load
**Essential** (a campaign is 10 to 20 hours over many sessions). Minimal form is in M1, polish in M2.
- Format: a versioned **envelope** (`saveVersion`, `simVersion`, content hash, wall-clock timestamp, summary label, real play time) wrapping the full serialised sim state (hospital name, funds, patients, staff, slots, league and rival state, rolling stats, win progress, module state, and all RNG stream states) so that restore is **deterministic**: a restored game continues exactly as the uninterrupted one would. Old saves go through a chain of migrations. Saves from a newer version are rejected with a clear message, corrupt saves are rejected safely and never crash the game.
- Slots: **autosave ring of 3** (rewritten at every day end, plus on tab hide), **5 manual slots**, and **milestone saves** (kept for the last 3 tier unlocks). Size budget: under 150 KB per save and under 2 MB in total in localStorage. Quota errors are shown to the player. Export and import as a JSON file (M2) allow backups.
- Menu: Continue loads the newest save. Game over offers Load last autosave. Resuming a save made after the win keeps endless mode (win does not fire again).
- Language and volumes are settings and are not in the save.

## 13. Out of scope (do not build)
Multiplayer; true 3D rendering or a 3D engine; view rotation or multiple floors; patient avatars with pathfinding on a tile grid; real medical accuracy or named real diseases and drug names; building freeform room placement (rooms unlock at fixed positions); procedural level layouts; mobile touch layout; account/online services; monetisation; voice or localisation beyond English and Finnish; mod support; **any real company name, logo or brand art, or claims about real companies' performance; cloud saves or accounts (saves are local plus file export); simulating rival patients or full rival hospitals (rivals are five numbers each); real Helsinki map or real public hospital names**; any recreation of an existing hospital game's content, characters, jokes or art.

## Resolved questions
1. UI language: RESOLVED, Finnish and English from the start, in-game switch from M1 (user).
2. Dimension/view: RESOLVED, isometric 2.5D (user).
3. Ending: RESOLVED, win by being the leading hospital in Helsinki against private rivals, measured by budget, care availability and extra metrics (user). The planner chose the exact metrics, weights and "3 consecutive rounds" rule (4.8), changeable in config.
4. Scope: RESOLVED by default, one floor plan whose rooms unlock by tier, with no separate maps.
5. Tone: RESOLVED, grounded and calm (user).
6. Hospital identity: RESOLVED, the player types the name at game start, default "Kaupunginsairaala" / "City Hospital" (user).
7. Time to win: RESOLVED, 10 to 20 hours of play (user). Planner design: 6 tiers, win window Day 140-220, median Day 175, about 15 h at the reference pace (4.6, 4.9).
8. Rival names: RESOLVED, all invented, no real company names anywhere (user). Enforced by a guard test.

## Open questions: all resolved 2026-11-27. The user accepted the defaults below (see DECISIONS.md "round 3")
1. **How forgiving should failure be over 15 hours?** Ward collapse can end a run that took many hours. [Collapse still ends the run, but the autosave ring (3 day ends) lets the player load back, and from M2 a loan and one emergency funding request per 30 days exist. Needed before T-065 is dispatched.]
2. **Save portability**: are browser-local saves plus JSON file export/import enough? [Yes, no cloud or account. Needed before T-076.]
3. **Pace check**: is about 5 real minutes per game day at a normal speed mix, with a win near Day 175 (12-19 h), the pace you imagine? [Yes. If it feels too slow or fast, the day target moves in `config/market.json` and the content windows scale. Needed before T-040, the final timing pass.]
