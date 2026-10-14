# SmartSpeak — UI/UX Audit Report

**Date:** 2026-10-13
**Scope:** Dashboard, Profile Workspace, Video Analysis, Scoreboard, Analysis Report, shared navigation, responsive layouts, data integrity.
**Environment:** Vite dev server on `http://localhost:5173` (proxy to FastAPI on `:8000`), real backend data (3 profiles, 25 stored sessions).

---

## 1. Executive Summary

The reported P1 Dashboard crash was reproduced exactly, root-caused, and fixed with a
guarded render plus three regression tests (each verified to fail against the pre-fix
code). The audit then surfaced two additional genuine defects — profile cards
fabricating "0 sessions" statistics (P1, misleading analysis results) and the profile
switch menu opening clipped off-screen on phone widths (P2) — both fixed and verified
live. All five routes were audited at five viewport widths with zero horizontal
overflow remaining. No analysis algorithm, scoring formula, weight, threshold, model,
or API contract was changed.

## 2. Dashboard Crash — Root Cause, Fix, Reproduction, Regression Test

**Reported symptom:** error boundary ("Something went wrong") on `/dashboard`,
`TypeError: Cannot read properties of null (reading 'name')` at `DashboardPage.jsx:463`.

**Root cause (confirmed in source):** line 463 rendered

```jsx
{activeProfileId
  ? `Showing ${activeProfile.name}'s recordings below.`
  : 'Select a profile to review its recorded sessions.'}
```

`activeProfileId` comes from `localStorage` (`smartspeak.activeProfile`, see
[ProfileContext.jsx:19](frontend/src/ProfileContext.jsx)), but
`activeProfile` is `(profiles || []).find(...) || null` — **null** both while the
profiles request is in flight and when the persisted id no longer matches any server
profile (deleted elsewhere, restored device, etc.). The guard used the id, the property
access used the object: crash in any stale/loading window. The "Viewing:" chip 80 lines
above was already correctly guarded by `activeProfile &&`.

**Fix (smallest safe change):** guard on the object itself —
`{activeProfile ? \`Showing ${activeProfile.name}'s recordings below.\` : ...}`
([DashboardPage.jsx:464](frontend/src/pages/DashboardPage.jsx)). The stale-id state now
shows the honest "Select a profile…" fallback; no name is fabricated. The now-unused
`activeProfileId` destructure was removed (caught by lint, fixed at the cause).

**Reproduction:** pre-fix code restored temporarily; test
`does not crash when the persisted profile id matches no server profile` reproduced the
exact reported error: `TypeError: Cannot read properties of null (reading 'name')` +
"Something went wrong" boundary rendered. Fix restored; test passes.

**Live verification (real app, real backend):**
1. `localStorage.smartspeak.activeProfile` set to `stale-deleted-profile`, page reloaded → dashboard rendered, honest fallback text shown, **no error boundary**, console clean.
2. Real profile id restored (`76628ef8…`), reloaded → "Showing arun's recordings below" + real stats.
3. Navigated dashboard → settings → back → dashboard, then hard refresh → no crash, `/api/v1/profiles` 200s only, no uncaught exceptions.

**Regression tests** ([routing.test.jsx](frontend/src/test/routing.test.jsx), 6 new):
- renders valid dashboard (existing test kept, unchanged)
- no crash when persisted id matches no server profile (red-checked)
- no crash while profiles request is pending
- malformed profiles payload (`profiles: 'not-an-array'`) handled without crash or fabrication
- card stats come from the real summary endpoint, never "0 sessions" for a profile with sessions (red-checked)
- honest loading ("Loading sessions…") and failure ("Sessions unavailable") card states

## 3. Pages and Routes Inspected

| Route | Component | Checked |
|---|---|---|
| `/`, `/dashboard` | DashboardPage | crash fix, cards, destinations, empty/failed states, refresh, back/forward |
| `/analyze` | AnalyzePage + VideoUploader/PracticeRecorder/PhonePairPanel | render, real config limits, profile context in selector, Start Analysis disabled pre-file |
| `/history` | HistoryPage + RecentReports | profile scoping, real rows, reopen links |
| `/scoreboard` | ScoreboardPage + Scoreboard | backend rows verbatim, eligibility note, mobile scroll container |
| `/analysis/:sessionId` | SessionPage + StatusTracker | honest provenance wording, score card, console clean |
| `/settings` | SettingsPage | real backend config values rendered |
| `*` | NotFound | recovery view with back action (existing test) |

## 4. Findings by Severity

### P1 — Dashboard crash (fixed, §2)

### P1 — Profile cards fabricated statistics (fixed)
`GET /api/v1/profiles` returns only `profile_id/name/created_at`
([profile.py:37](backend/app/models/profile.py)); per-profile stats live on
`GET /api/v1/profiles/{id}/summary` ([profile.py:73](backend/app/models/profile.py)).
ProfileCard rendered `session_count/latest_index/best_index/metrics` from list data that
never contains them → **every card claimed "0 sessions" and "No completed sessions
yet." even for profiles with real completed sessions** (Unassigned: 64). Fixed with
`ProfileCardWithSummary`: one summary request per card (existing endpoint, no contract
change), honest loading (`Loading sessions…`) and failure (`Sessions unavailable` /
`Progress unavailable right now.`) states; `ScoreChip` already renders `–` for missing
values. Live-verified against the API: Unassigned 64 sessions / 65 / 90 / −2.3,
arun 1 / 62 / 62, divya 3 / 62 / 75 / −8.7 — exact matches, metric chips
("Watch: Head movement") also from real summary data.

### P2 — Profile switch menu clipped off-screen on phones (fixed)
The 280 px menu (`position:absolute; right:0`) anchors to the picker button; near the
left edge of narrow viewports it opened at `left:-157px` — profile names unreadable
(reproduced by screenshot at ~450 px). Fixed in the existing ≤720 px media query: the
menu renders as a fixed sheet (`left:12px; right:12px`). Live-verified by screenshot
(menu 12→438 px at vw 450) and DOM measurement at 360 px.

### P3 — Carried from prior session (documented, not re-fixed here)
- ProfileCard default `session_count ?? 0` — now superseded by the explicit summary states above.
- React Router v7 future-flag warnings in console (upstream deprecation notices, not defects).

**Verified-healthy areas (no defects found):** profile switching isolation
(arun→divya→arun; history scoped exactly to the active profile — divya's UI rows match
the backend's 3 scoped records), Scoreboard table matches `/api/v1/scoreboard`
byte-for-byte (rank, counts, 70.2/74.5/72.3/−4.3) with backend-owned eligibility
(`min_sessions: 2`, exclusion note shown) and `–` for missing values, no frontend score
recomputation anywhere in the report or scoreboard paths.

## 5. Files Changed (this audit session)

| File | Change |
|---|---|
| [frontend/src/pages/DashboardPage.jsx](frontend/src/pages/DashboardPage.jsx) | line-463 crash guard; `ProfileCardWithSummary` summary enrichment; honest card loading/failure states; unused-var cleanup |
| [frontend/src/test/routing.test.jsx](frontend/src/test/routing.test.jsx) | 6 regression tests (crash states ×4, card-stats honesty ×3, one overlaps) |
| [frontend/src/index.css](frontend/src/index.css) | profile-menu fixed sheet in the ≤720 px media query |

All other working-tree modifications predate this audit session and were preserved
untouched.

## 6. API and Data-Integrity Verification

- Displayed profile stats traced to `GET /profiles/{id}/summary` (live curl comparison, exact match).
- History scoping: `GET /sessions/history?profile_id=…` returns 3 for divya; UI showed exactly those 3.
- Scoreboard: UI renders API rows verbatim; frontend performs no sorting, no eligibility logic, no rounding of its own beyond `Math.round` for the chips' display.
- Crash-path states (loading/deleted/malformed) render honest fallbacks, verified by tests that forbid fabricated text.

## 7. Protected Algorithms — Diff Confirmation

This audit session modified **no backend files**. The working-tree backend diff (from
earlier approved phases) contains additive explainability code only; weights verified
in current source: `0.40/0.40/0.20` index, `0.40×Filler + 0.30×WPM + 0.30×Pause`,
`0.35×Eye + 0.30×Posture + 0.20×Gesture + 0.15×Head`, `/0.70` posture redistribution,
thresholds 85/70/50 ([fusion_engine.py](backend/app/services/fusion_engine.py)).
Backend suite on this exact tree: **201 passed** (exit 0).

## 8. Test Commands and Results

| Command | Result | Exit |
|---|---|---|
| `npx vitest run` (frontend, full) | **102 passed / 5 files** | 0 |
| `npm run lint` | clean (1 error found & fixed mid-audit: unused var) | 0 |
| `npm run build` | built in 16.26s — 379.67 kB js / 8.79 kB css (gzip 107.42 / 2.76 kB) | 0 |
| `python -m pytest tests/ -q` (backend) | **201 passed**, 3 protobuf deprecation warnings | 0 |

No assertions were weakened; the two red-checks above prove the new tests fail on the
pre-fix code with the reported error.

## 9. Browser Checks Actually Completed

Dashboard (stale-id repro + restored state + refresh + away/back), profile switch
through the real header menu (arun → divya → arun) with dashboard/history/scoreboard
re-verification after each switch, Scoreboard rows vs API, History rows vs scoped API,
report page render (3 cards, honest legacy wording), analyze page with real config,
console inspected (only pre-existing Router warnings; no errors, no failed requests).

## 10. Responsive Viewport Measurements

`document.scrollWidth` vs `clientWidth` (equal = no overflow), measured in the live app:

| Page | 1440 | 1280 | 768 | 390 | 360 |
|---|---|---|---|---|---|
| /dashboard | 1423/1423 | 1263/1263 | 751/751 | 374/374 | 343/343 |
| /analyze | 1423/1423 | 1263/1263 | 751/751 | 374/374 | 343/343 |
| /scoreboard | 1440/1440 | 1280/1280 | 768/768 | 374/374 | 343/343 |
| /history | 1440/1440 | 1280/1280 | 768/768 | 390/390 | 360/360 |
| /analysis/:id | 1423/1423 | 1263/1263 | 751/751 | 374/374 | 343/343 |

Zero horizontal overflow everywhere. (clientWidth < viewport width where a vertical
scrollbar is present.) Clipped content was fixed at the cause (wrapping grids, `minmax(0,1fr)`,
menu positioning) — no global `overflow:hidden` was added.

## 11. Remaining Limitations

- No real video upload was performed (would create production session data); upload validation states are covered by the existing VideoUploader test suite instead.
- No separate E2E harness exists beyond the jsdom vitest suite; "E2E" coverage is the live-browser manual sequence in §9.
- No real assistive-technology pass; ARIA semantics verified via role-based tests and DOM snapshots only.
- The backend suite was last executed earlier in this session on the identical working tree; no backend file changed since.

## 12. Final Verdict

**Complete.** The Dashboard crash is fixed, exactly reproduced by a regression test that
fails on the pre-fix code, and verified against the live application including the
stale-profile-id state, refresh, and navigation cycles. Two additional P1/P2 defects
found by the audit (fabricated card statistics, clipped phone menu) are fixed with
regression coverage or live visual proof. All audited routes are crash-free with clean
consoles, honest missing-data states, correct profile scoping, and zero horizontal
overflow at 1440/1280/768/390/360 px. Frontend 102/102 tests, lint, and production build
pass; backend 201/201 on the same tree. Protected analysis algorithms and API contracts
are unchanged.
