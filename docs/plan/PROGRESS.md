# Autopilot progress log

## 2026-11-27T09:32:56Z: autopilot started
- Goal: see AUTOPILOT.json (hospital ward management sim, target M1 vertical slice).
- Waiting for the round-2 replan (long arc, fictional rivals) to finish before the first dispatch.

## 2026-11-27T09:39:01Z: iteration 0 (overlapping with the replan)
- To save time, dispatched T-001 (engine-dev, project scaffold) while the round-2 replan is still running. Its files are disjoint from docs/plan/. engine-dev was told not to edit TASKS.md, so the orchestrator will set its status.
- Asked the planner to wrap up: rival names first, then M0/M1 changes, then M2+ as outlines.
- 09:40:05Z: T-001 reported done by engine-dev (typecheck, build and test all pass, according to its report). The game-reviewer is now verifying it, including a headless canvas check. The planner is still on the replan.

## 2026-11-27T09:42:10Z: iteration 1
- Round-2 replan landed: 68 tasks (M0 9, M1 21, M2 19, M2b 11, M3 8). There are 0 real company names in docs/plan, and the 5 invented rivals are in place.
- T-001: **PASS** (game-reviewer). typecheck, build and test are green. The headless Chromium canvas renders with 0 console errors. Screenshot: artifacts/review/T-001.png.
- Carried forward as notes for later tasks:
  - T-004: pin playwright-core to the cached Chromium revision 1252, launch it with swiftshader flags via executablePath, and kill the server by PID.
  - T-008: add HMR teardown in src/main.ts.
- Dispatched: T-002 (engine-dev, shared contracts). Next is batch M0-A: T-003, T-004, T-005, T-006, T-009, T-010.
- 09:44:23Z: User accepted all 3 round-2 open-question defaults (failure forgiveness, local saves plus export, ~5 min per game day). Logged in DECISIONS.md and marked resolved in GDD. No replan needed.

## 2026-11-27T09:46:40Z: iteration 2
- T-002 (contracts): engine-dev reports done (10 files; typecheck, test and build green; deviations listed for the planner to fold into ARCHITECTURE section 5 later). game-reviewer is verifying.
- T-004 (smoke harness) depends only on T-001, so I dispatched it now, in parallel with the T-002 review, using the reviewer's Chromium recipe and an exact playwright-core pin.
- Queued for dispatch on T-002 PASS (files verified disjoint): T-003 engine-dev, T-005 graphics-dev, T-006 ui-audio-dev, T-009 ui-audio-dev, T-010 gameplay-dev. Then T-007 after T-003.

## 2026-11-27T09:49:27Z: iteration 3
- T-002: **PASS**. The reviewer added `EconomyConfig.dailyGrant`. The orchestrator added `market.finance.fundsWeight` and `market.availability.lostPenaltyMult`, and typecheck is green.
- T-004: **PASS** (test tiers, smoke, check:layers and the exact playwright pin all verified, and no stray processes left behind).
- Dispatched batch M0-A, running in parallel: T-003 (engine-dev), T-005 (graphics-dev), T-006 (ui-audio-dev), T-009 (ui-audio-dev), T-010 (gameplay-dev).
- Follow-ups to give the planner at the next replan:
  - ARCHITECTURE section 5 sync (readonly, helper types, filled configs, new fields)
  - tierRateMult vs arrivalMult
  - GDD 4.1 says the seat caps live in arrivals.json; correct this to sim.json
  - renderer position convention for idle and in-transit staff and corridor patients (before T-019)
  - a `fundsTargetMult` modifier (before T-064/T-065)
  - smoke.mjs should surface the preview server's output on failure
  - check-layers: handle trailing comments; decide whether engine needs import rules too
- 09:51:19Z: T-003 reported done (24 tests). Dispatched its review and T-007 (sim core) together to save time. T-007 builds on the T-003 API as reported, so if the review changes that API, T-007 gets the delta.
- 09:51:37Z: T-009 (audio) reported done (23 tests, procedural cues, NullAudio for headless). Review dispatched. Follow-up for the planner: `IAudio.setVolume` lacks a `ui` bus.
- 09:52:23Z: T-010 (configs) reported done (23 tests; 2 M1 rivals as the spec says; guard test in place). Review dispatched. Balance flag for T-037/T-040: income is about 4000 EUR/day against about 620 EUR in wages, which is too generous. Follow-up for T-027: the rival stage anchor (mean-revert to start?) is undefined in the contracts.
- 09:53:35Z: T-003 **PASS**. Reviewer fix: setSpeed(0) inside a step now halts the frame (needed for the day-end auto-pause). The RNG restore rule (rebuild streams from the saved seed, fork each label once) was relayed to T-007 and is noted for T-036 (save). Follow-ups: the rafScheduler creates a closure per frame (minor GC churn); note in DECISIONS that the single mulberry32 cycle may let streams overlap.
- 09:53:45Z: T-009 **PASS**. Reviewer fixes: audio nodes are now disconnected when they end, and a master-bus compressor/limiter prevents clipping. Follow-ups (audio polish): add a ui bus to IAudio.setVolume or route click to sfx; a stolen voice should actually stop; wrap AudioContext creation and resume in try/catch; listen in a browser during T-008/T-025.
- 09:54:32Z: T-010 **PASS** (the guard test is proven to catch the real names; the reviewer tightened 2 assertions). Balance confirmed at about 3990 EUR/day net, which is too generous (for T-037/T-040). Follow-ups: fix the GDD 4.1/4.6 text on seat caps and tierRateMult; ward-step staff means coverage, not exclusive occupation (T-011/T-013). Orchestrator one-liner: added palette.label to render.json for T-005. T-005 reported done (32 tests, iso floor screenshot OK); review dispatched.
- 09:55:11Z: T-006 (bilingual UI shell) reported done (38 tests, real-Chromium check). Reviews of T-005 and T-006 running in parallel. Follow-ups: rival.<id>.desc strings needed (owner: the market/league UI task); happy-dom dev dependency for DOM tests (planner/user decision).
- 09:56:07Z: Installed happy-dom (dev dependency) on user approval. Verified with a probe test, since deleted. Full `npm test`: 18 files, 176 tests green. UI tasks should add DOM tests with `// @vitest-environment happy-dom`.
- 09:56:39Z: T-007 (sim core) reported done (33 tests; byte-identical determinism over 5000 ticks; save/restore mid-run identical; module pattern via module.ts glob). Review dispatched. Follow-ups for the planner: rename handleCommand to validateCommand/applyCommand in ARCHITECTURE section 6; SimRestoreError lives in gameplay/sim/core rather than contracts; the hospitalName default should come from i18n, passed in by the app (T-008).
- 09:58:06Z: T-005 **PASS** (the reviewer fixed per-room floor tints to use the palette room.<id> keys). T-006 **PASS** (2 Finnish wording fixes; the parity test is proven to catch errors). Orchestrator fix: `?lang=` now overrides the saved language (needed for the T-008 smoke screenshots), with a 2-test regression in tests/ui/i18n/queryOverride.test.ts; UI tests 40/40. Follow-ups: snapshot should carry the strain level (the UI duplicates 60/85); happy-dom DOM tests for DomUi/TopBar; rivals strings module; Finnish suggestions (acuity.3 → "Kiireetön", role.technician); floorAlt is unused; perf readout; depthKey clamp guard. Waiting on the T-007 review, then T-008.
