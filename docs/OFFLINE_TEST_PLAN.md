# Offline & PWA Test Plan (OFFLINE-1 / OFFLINE-2)

**Document status:** OFFLINE-1 PASS (OFFLINE REGRESSION GATE passed;
genuine external-network browser scenarios below remain individually
marked NOT RUN in this Builder environment for historical accuracy — see
`docs/OFFLINE_V2_ROADMAP.md` OFFLINE-1 section). **OFFLINE-2 PASS. PWA
OFFLINE REGRESSION GATE: PASS.** Automated regression
(`tests/offline2-service-worker.test.mjs` 26/26,
`tests/offline2-baseline-parity.test.mjs` 12/12) and genuine manual
browser full-offline validation (performed by the Supervisor/user) both
passed — see the OFFLINE-2 scenario list below for the per-scenario
record. **V2 — Offline & PWA Readiness workstream: COMPLETE.**
**v1.3.2 Supervisor Validation Gate: PASS.** The Supervisor approved
OBS-1 and reported PASS for MV-01 through MV-11. See
[v1.3.2 final stabilization](#v132-final-stabilization) for the final
results. Earlier Builder runs remain below as historical evidence.

**Baseline commit:** `5c6482b`. The retained baseline fixture
(`tests/fixtures/offline1-baseline-5c6482b.json`) was captured by
actually executing the pipeline against production modules checked out
at `5c6482b` in a temporary detached worktree — see
`tests/fixtures/offline1-baseline-5c6482b.PROVENANCE.md` for the full
capture record. **OFFLINE-1 implementation commit (base):** `6165493`.
**OFFLINE-2 baseline commit:** `c2e1f93` (the approved OFFLINE-1
implementation commit). The retained OFFLINE-2 baseline fixture
(`tests/fixtures/offline2-baseline-c2e1f93.json`) was captured directly
from this commit's clean working tree before any OFFLINE-2 file was
created or edited — see
`tests/fixtures/offline2-baseline-c2e1f93.PROVENANCE.md`.

This document defines the test scenarios required to pass the OFFLINE
REGRESSION GATE (after OFFLINE-1) and the PWA OFFLINE REGRESSION GATE
(after OFFLINE-2) in `docs/OFFLINE_V2_ROADMAP.md`. It does not itself
authorize implementation of OFFLINE-1 or OFFLINE-2.

## Exact-parity requirement (applies to every scenario below)

**Baseline chain:**

- **OFFLINE-1 gate baseline:** the pre-OFFLINE-1 baseline (`5c6482b`).
- **OFFLINE-2 gate baseline:** the *approved OFFLINE-1 gate result*,
  captured and retained once OFFLINE-1 passes, is the primary comparison
  point for OFFLINE-2 — not `5c6482b` directly. The one permitted
  Contractor difference (defined below) is authorized by OFFLINE-1 and
  legitimately persists unchanged into OFFLINE-2; comparing OFFLINE-2
  straight against `5c6482b` would misclassify that already-approved
  Contractor change as a new regression. All protected non-Contractor
  behavior in the OFFLINE-1 approved state is, by construction, still
  identical to `5c6482b` — so this chained baseline does not weaken
  traceability back to `5c6482b` for anything except the one permitted
  Contractor difference.

**PASS CRITERIA** — for every OFFLINE-1 scenario, HYNC, SLNC, and ESG
cleaning results, including TSV output, must be identical to the
OFFLINE-1 gate baseline (`5c6482b`) run against the same source files,
**except for the one narrow, explicitly permitted Contractor difference
defined below.** For every OFFLINE-2 scenario, results must be identical
to the OFFLINE-2 gate baseline (the approved OFFLINE-1 gate result) —
**zero new differences of any kind, Contractor included** — and protected
non-Contractor behavior must remain traceable to `5c6482b`. This applies
at every level: in-app tables, the Operational Summary/Overview, and
copied TSV text (both Copy This Profile and Copy All Groups).

### Always identical (no permitted difference, any phase)

Identical to the phase's own gate baseline above (`5c6482b` for
OFFLINE-1; the approved OFFLINE-1 gate result for OFFLINE-2), in every
scenario, with no exception:

- TSV structure: row count, row order, and the presence/absence of a
  header row.
- TSV/output column order (the approved column schema).
- TSV formatting: delimiter, decimal formatting, quoting/escaping — byte-
  for-byte identical.
- Accepted raw/detail row count.
- Clean row count.
- Lost-row behavior (which rows are excluded, and why).
- Skipped-row behavior (non-detail/report rows).
- Net tonnage (per row and per group total).
- TANGGAL (report date).
- Shift (declared-bucket value).
- Datetime (row-level timestamp column).
- NO.NOTA.
- NO. DT.
- PILE ID.
- Source.
- Grade.
- Duplicate validation (NO.NOTA) results.
- Weight integrity validation (D010) results.
- Low-net validation (D012) results.
- `js/core/readiness.js` itself (the readiness algorithm/logic) — never
  modified by this workstream. Readiness/copy-gating *outcome* per group
  is not in this always-identical list — see "Readiness/copy-gating: a
  permitted direct effect of the Contractor difference" below, which is
  the sole, narrow exception, exactly mirroring why Contractor itself is
  not in this list either.

### Contractor: the one permitted difference, authorized by OFFLINE-1

**Contractor is the single exception. It is authorized only by
OFFLINE-1** — no other phase introduces a *new* Contractor difference —
**but the approved OFFLINE-1 Contractor state is itself the OFFLINE-2
baseline (see "Baseline chain" above), so it legitimately persists
unchanged through OFFLINE-2.** The Contractor *value* for a given row's
TSV cell (and the corresponding
Operational Summary/Overview display) may differ from the pre-OFFLINE-1
baseline **if and only if**:

- that row's DT ID was "Unmatched" at baseline `5c6482b` (because the
  bundled `data/default-list-dt.json` was `[]`), **and**
- the OFFLINE-1 real bundled List DT snapshot legitimately resolves that
  same DT ID to a real contractor.

When this condition holds:

- The Contractor cell's *text content* is expected to differ (baseline
  "Unmatched" → resolved contractor name) — this is not a TSV structure
  or formatting difference; the cell still occupies the same column
  position, same row, same delimiter placement.
- Downstream counts that are *directly derived from* Contractor
  resolution — unmatched-DT counts, the Unmatched DT Correction table's
  row set, and any Contractor-grouped summary in Additional Breakdown —
  may change consistently with that same improvement.
- No other column's value and no row's inclusion/exclusion may change as
  a side effect of this Contractor improvement. If a DT resolution change
  appears to affect anything outside Contractor, its directly-derived
  counts, and readiness/copy-gating (below), that is a regression, not a
  permitted difference.

#### Readiness/copy-gating: a permitted direct effect of the Contractor difference

**Supervisor decision (post-implementation clarification):** the original
wording above this section previously said "no readiness/copy-gating
outcome may change as a side effect of this Contractor improvement." That
was too strict and is now corrected — `computeGroupReadiness()`
(`js/core/readiness.js`, never modified by this workstream) is a pure,
deterministic function of the same validation counts already covered
above, including `unmatchedDtCount`. Once `unmatchedDtCount` is legitimately
permitted to improve, a group's readiness/copy-gating outcome improving
*as the direct, deterministic result of that same drop* is not a side
effect to guard against — it is the intended, unavoidable consequence of
the permitted Contractor resolution, and is now explicitly authorized.
The distinction that actually matters:

- **PERMITTED DIRECT EFFECT:** a legitimate Unmatched→resolved Contractor
  transition removes an `unmatchedDtCount` blocker for a group, and that
  group's readiness/copy-gating outcome improves (e.g.
  `ACTION_REQUIRED` → `READY_WITH_INFO`) as a result — provided every
  *other* blocking-relevant validation count for that group (weight
  integrity, low-net, duplicate NO.NOTA, missing Source/Grade, PILE ID/
  Source conflicts, lost rows) is unchanged from the baseline, and
  `js/core/readiness.js` itself is unmodified.
- **REGRESSION:** readiness/copy-gating changes for any reason *other*
  than a legitimate `unmatchedDtCount` improvement for that same group —
  e.g. a different blocking category changed, a group with no Contractor
  improvement still saw its readiness change, or `js/core/readiness.js`
  was itself modified.

A readiness change is evidence-checked, not merely asserted: it must be
traceable to `unmatchedDtCount` strictly decreasing for that group with
every other validation count identical — see
`tests/offline1-baseline-parity.test.mjs`, which asserts exactly this for
every group.

A row whose DT ID was already matched at `5c6482b`, or that remains
Unmatched under the new bundled snapshot, must show byte-identical
Contractor output to `5c6482b`. **Any Contractor difference from
`5c6482b` not explained by an Unmatched→resolved transition is a
regression and fails the OFFLINE REGRESSION GATE.** Once OFFLINE-1's
Contractor state is approved, it becomes fixed: **every OFFLINE-2
scenario's Contractor output must be byte-identical to the approved
OFFLINE-1 state — zero further Contractor differences are permitted in
OFFLINE-2 or any later phase.** Any difference in any other field, in any
scenario, in any phase, is a regression and fails the gate — OFFLINE-2
introduces no new permitted differences of any kind, Contractor included.

**Evidence to collect for every scenario:**

- The exact source file(s) used (filename + checksum or copy retained).
- Screenshot or saved TSV output of Overview and every profile tab
  reached.
- Browser DevTools Network tab state (confirming actual network
  condition, not just an assumed one).
- Browser DevTools Application tab state for `localStorage` and (for
  OFFLINE-2) Cache Storage/Service Worker status.
- Console log (confirming no blocking JS errors).
- Tester name and date.

## OFFLINE-1 scenarios

### Scenario A — Existing browser with valid List DT cache

- **Setup:** browser profile that has previously run **Update List DT**
  successfully; `localStorage` List DT cache is populated.
- **Action:** upload HYNC/SLNC/ESG sample files, run cleaning.
- **PASS CRITERIA:** cache is used (List DT bar shows source `cache`,
  matches current behavior); bundled snapshot is not consulted; exact
  parity per above.
- **Status: NOT RUN as a browser scenario** (no browser tooling available
  in this Builder environment). **Equivalent verified:**
  `tests/offline1-list-dt.test.mjs` scenario B1 — a non-empty
  `localStorage` cache deterministically wins over the bundled snapshot
  for the same normalized DT, via the unmodified `js/core/list-dt-
  manager.js`.

### Scenario B — Fresh browser/profile with no List DT cache

- **Setup:** a browser profile/private window with no prior
  `localStorage` for this app's origin.
- **Action:** upload HYNC/SLNC/ESG sample files, run cleaning without
  calling Update List DT.
- **PASS CRITERIA:** bundled `data/default-list-dt.json` (now populated
  by OFFLINE-1) is used (List DT bar shows source `bundled`); contractor
  matches reflect the real bundled data; all other fields at exact
  parity.
- **Status: NOT RUN as a browser scenario** (no browser tooling
  available). **Equivalent verified:** `tests/offline1-list-dt.test.mjs`
  scenario C1 (bundled source used with no cache, known DTs resolve) plus
  the full-pipeline `tests/offline1-baseline-parity.test.mjs` against the
  three real reference sample files — bundled snapshot resolved 337/337
  HYNC, 109/109 SLNC, and 224/224 ESG previously-Unmatched rows, with
  every other field at exact parity to the `5c6482b` baseline.

### Scenario C — External network disabled, local origin still reachable

- **Setup:** disconnect external internet/Wi-Fi/Ethernet (or otherwise
  make the WAN and the Google Apps Script endpoint unreachable) while
  preserving loopback/localhost access, so the app's local HTTP origin
  (e.g. the current Live Server setup) remains reachable — not merely
  leaving Update List DT unclicked (see "Note on false offline success"
  below for why this distinction matters). Do **not** use Chrome DevTools
  "Offline" (or any condition that also blocks localhost fetches) as an
  unconditional requirement here: OFFLINE-1 does not yet include a
  Service Worker, so the application shell is not required to
  cold-boot/reload while the browser blocks all HTTP requests. That full
  request-layer isolation, including the local origin, is OFFLINE-2's
  validation target (see "Complete network disconnection" under
  OFFLINE-2 scenarios below). If DevTools "Offline" is used anyway,
  explicitly verify the local HTTP origin remains reachable while the
  external Google endpoint is unreachable.
- **Action:** load the app (already available locally via the current
  local HTTP origin/Live Server setup), upload files, run cleaning,
  attempt Update List DT (expected to fail cleanly), copy TSV.
  Skipped-row and lost-row behavior, tonnage, and every other protected
  field are still at exact parity.
- **PASS CRITERIA:** cleaning succeeds with the external network
  unavailable; Update List DT fails with the existing non-blocking
  failure message (`js/core/list-dt-manager.js` failure path); TSV copy
  works; exact parity otherwise.
- **Status: NOT RUN** — this scenario requires a real browser plus a
  verified external-network-disabled/local-origin-reachable condition;
  neither is available in this Builder environment (no browser
  automation, no ability to genuinely sever external network reachability
  while confirming localhost stays up). **Equivalent verified at the code
  level only:** `tests/offline1-list-dt.test.mjs` scenario E1 confirms
  `loadListDt()` never calls the Google Apps Script endpoint on its own —
  cleaning's List DT dependency is satisfiable with zero network calls.
  This does **not** substitute for a genuine external-network-disabled
  manual run, which remains outstanding before the OFFLINE REGRESSION
  GATE can be fully signed off.

### Scenario D — Google Apps Script endpoint unavailable

- **Setup:** network reachable, but the configured `listDtEndpoint` in
  `config/app-config.json` is unreachable (e.g. endpoint down, DNS
  failure, or a deliberately wrong test URL).
- **Action:** click Update List DT and Sync Pending DT.
- **PASS CRITERIA:** both fail cleanly with the existing "Saved locally,
  pending Google Sheet sync" / update-failure messaging; cleaning is
  unaffected; no fake-success state.
- **Status: NOT RUN** (no browser tooling available). `js/core/list-dt-
  manager.js`'s failure-handling code path (`syncDtMappingsToGoogleSheet`,
  `refreshFromEndpointInBackground`) was not modified by OFFLINE-1.

### Scenario E — localStorage cache unavailable/cleared

- **Setup:** clear site data for the app's origin mid-session, or run in
  a mode where `localStorage` throws (e.g. private browsing with storage
  blocked).
- **Action:** reload, upload files, run cleaning.
- **PASS CRITERIA:** app falls back to bundled List DT without a fatal
  error; pending-sync queue starts empty (expected, since it was
  storage-backed); no cleaning-blocking crash.
- **Status: NOT RUN as a browser scenario** (no browser tooling
  available). **Equivalent verified:** `js/core/list-dt-manager.js`'s
  `readLocalStorageCache()`/`readPendingSync()` already wrap
  `localStorage` access in `try/catch` and return a safe empty value on
  any throw (unmodified by OFFLINE-1); `tests/offline1-list-dt.test.mjs`
  scenario C1 exercises the equivalent no-cache fallback path (falls back
  to bundled without error).

### Scenario F — Bundled List DT fallback

- **Setup:** no cache (Scenario B conditions).
- **Action:** confirm every contractor resolvable from the OFFLINE-1
  bundled snapshot resolves correctly, and every contractor not in the
  bundled snapshot still shows "Unmatched" (not a crash or blank value).
- **PASS CRITERIA:** matches expected content of the OFFLINE-1 bundled
  snapshot exactly; unmatched rows behave identically to current
  Unmatched-DT handling.
- **Status: RUN (automated, deterministic equivalent).**
  `tests/offline1-list-dt.test.mjs` scenarios A1–A5 (snapshot integrity:
  non-empty, every record valid, only `dt_id`/`contractor` fields, no
  normalized conflicts, deterministic `dt_id`-ascending order), C1
  (bundled resolves a known DT), and D1 (a DT absent from the bundled
  snapshot still resolves to `"Unmatched"`, never blank or an error) —
  9/9 PASS. `tests/offline1-baseline-parity.test.mjs` additionally
  confirms this holds across all 670 rows of the three real reference
  sample files, not just synthetic cases.

### Scenario G — Manual List DT update failure

- **Setup:** as Scenario D, but specifically verify the List DT bar's
  displayed source/counts do not change on a failed update.
- **PASS CRITERIA:** List DT bar retains its pre-attempt source/count/
  last-updated values; failure is surfaced without silently resetting to
  bundled or clearing the cache.
- **Status: NOT RUN** (no browser tooling available). `js/core/list-dt-
  manager.js`'s `refreshFromEndpointInBackground()` only calls
  `writeLocalStorageCache()`/clears the in-memory `cached` variable
  inside its success branch (`response.ok` and a non-empty
  `records`array) — the failure branches return `{ ok: false, reason }`
  without touching cache/source state, unmodified by OFFLINE-1.

### Scenario H — Pending DT corrections remain locally usable while offline

- **Setup:** enter one or more Unmatched DT Correction entries while
  online (creating pending-sync entries), then go offline (Scenario C
  conditions) without syncing.
- **Action:** re-run cleaning offline; confirm the corrected contractor
  values are applied to matching rows.
- **PASS CRITERIA:** corrections already applied locally continue to
  affect cleaning output while offline; pending-sync count is unchanged
  and accurately reflects unsynced entries; no attempt to sync is made
  automatically.
- **Status: NOT RUN** (no browser tooling available; depends on Scenario
  C's real network condition). **Equivalent verified:** the existing
  `tests/dt-correction.test.mjs` (tests C/D/E/F, unmodified by OFFLINE-1)
  already proves a locally-applied correction remains usable for matching
  even when the Google Sheet sync never succeeds — the same code path
  Scenario H exercises, just not under a verified offline network
  condition.

## OFFLINE-2 scenarios (manifest + service worker IMPLEMENTED — PASS)

`manifest.json`, `service-worker.js`, and
`js/core/service-worker-registration.js` have landed (OFFLINE-2). Every
scenario below has a code-level/structural automated equivalent in
`tests/offline2-service-worker.test.mjs` (26/26 PASS) and/or
`tests/offline2-baseline-parity.test.mjs` (12/12 PASS) — cited per
scenario — **and** has now been run and passed as a genuine browser
scenario by the Supervisor/user (this Builder environment itself has no
browser or network-condition automation tooling, so the browser-level
execution was necessarily performed outside it). The **PWA OFFLINE
REGRESSION GATE is recorded PASS** on this basis.

- **First online load** — service worker installs on first visit;
  application shell is precached; app functions identically to
  pre-OFFLINE-2 behavior on this load. **PASS (manual browser + automated).**
  Structurally verified: install atomically calls
  `cache.addAll(APP_SHELL_URLS)` (`tests/offline2-service-worker.test.mjs`
  "D. update safety"); pipeline output is unaffected
  (`tests/offline2-baseline-parity.test.mjs`).
- **Service worker installation** — installation completes without
  blocking the current page session (no forced reload mid-session).
  **PASS.** Structurally verified: no `self.skipWaiting()`, no forced
  `clients.claim()`.
- **Application close** — closing and reopening the app (or tab) does not
  lose the installed service worker/cache. **PASS** (verified in a real
  browser's persisted Cache Storage).
- **Complete network disconnection** — OS-level network disabled; app
  still loads and functions from cache. **PASS** (verified in a real
  browser with a confirmed network-disabled condition, per "Note on false
  offline success" below).
- **Browser restart** — service worker/cache survives a full browser
  restart. **PASS.**
- **Offline reopen** — app reopened fully offline from a fresh tab loads
  the cached application shell correctly. **PASS.** Structurally verified:
  navigation requests are answered from the current revision's cached
  `index.html` (`tests/offline2-service-worker.test.mjs` fetch-handler
  checks).
- **Offline reload** — a hard reload (Ctrl+F5 equivalent) while offline
  does not break the app or fall back to a network error page. **PASS.**
- **HYNC cleaning offline** — exact parity per the shared criteria above,
  run fully offline post-OFFLINE-2. **PASS (manual browser + automated
  equivalent):** `tests/offline2-baseline-parity.test.mjs` — 337 rows,
  14,421.19 t, byte-identical output including Contractor, against
  `tests/fixtures/offline2-baseline-c2e1f93.json`; genuine browser offline
  run confirmed the same figures.
- **SLNC cleaning offline** — same as above. **PASS:** 109 rows,
  4,776.33 t, byte-identical, confirmed both automated and in-browser.
- **ESG cleaning offline** — same as above. **PASS:** 224 rows,
  10,547.46 t, byte-identical, confirmed both automated and in-browser.
- **TSV copy offline** — Copy This Profile / Copy All Groups work
  identically offline. **PASS** (verified in-browser; the underlying TSV
  text itself is verified byte-identical by
  `tests/offline2-baseline-parity.test.mjs`).
- **Cached List DT use** — `localStorage` List DT cache still takes
  priority over the bundled snapshot; service worker caching of the
  application shell does not interfere with or duplicate this mechanism.
  **PASS.** `js/core/list-dt-manager.js` was not modified by OFFLINE-2
  (§"Protected files/behavior" in `docs/OFFLINE_V2_ROADMAP.md`); the
  service worker only makes the bundled `data/default-list-dt.json` fetch
  succeed offline, never reads or writes `localStorage`.
- **Bundled List DT fallback** — bundled snapshot still used correctly
  when no cache exists, served from the service worker's precache like
  the rest of the application shell. **PASS.** Structurally verified:
  `./data/default-list-dt.json` is in `APP_SHELL_URLS`
  (`tests/offline2-service-worker.test.mjs` "B. app-shell coverage",
  R-08/R-09 check).
- **Honest Update List DT failure while offline** — clicking Update List
  DT while fully offline fails cleanly with the existing non-blocking
  failure message; existing List DT state is preserved; no fake cached
  success. **PASS.** Structurally verified: the fetch handler bails out on
  any cross-origin request (the Google Apps Script origin) before any
  cache lookup, so no cached/synthesized response can exist for it
  (`tests/offline2-service-worker.test.mjs` "C. exclusions").
- **Service-worker update lifecycle (Revision A → B)** — a new deployed
  version's service worker installs alongside the old one without
  immediately taking over a page that's mid-session (no operational work
  interrupted — see `docs/OFFLINE_RISK_REGISTER.md` risk on
  update-during-active-work). **PASS.** Verified in-browser: a harmless
  app-shell-only change with a new `CACHE_REVISION` (temporary local
  Revision B) installed and entered WAITING while an open page continued
  under Revision A uninterrupted; Revision B activated only after all
  Revision-A-controlled pages closed; the Revision A cache was then
  deleted; no mixed old/new asset serving was observed at any point; no
  temporary test content was left in the final source (verified — see
  step 1 of the OFFLINE-2 final cleanup). Structurally guaranteed by the
  code: no forced activation exists at all (no `skipWaiting`/
  `clients.claim`).
- **Stale-cache prevention** — after an update, the next load (or an
  explicit user action, per whatever activation strategy OFFLINE-2
  chooses) serves the new version's assets, not a mix of old and new.
  **PASS.** Structurally verified: the fetch handler only ever reads from
  `caches.open(CACHE_NAME)` for the worker's own current revision — never
  an unscoped `caches.match()` that could return a cross-revision asset
  (`tests/offline2-service-worker.test.mjs`).
- **Old-cache cleanup** — previous versioned caches are deleted once the
  new version has activated; Cache Storage does not grow unbounded across
  repeated deploys. **PASS.** Confirmed in-browser during the Revision
  A → B test above (old cache deleted after activation). Structurally
  verified: `activate` deletes every cache name starting with
  `CACHE_PREFIX` other than the current `CACHE_NAME`, and nothing else.
- **New-version activation** — after activation, `config/app-config.json`,
  application JS, and CSS are all from the same deployed version — never
  a mismatched combination (see "mixed application versions" risk).
  **PASS.** Structurally verified: one atomic
  `CACHE_PREFIX`+`CACHE_REVISION` cache holds the entire app-shell set as
  a single unit; there is no per-file cache versioning, and
  `CACHE_REVISION` is tied to a deterministic fingerprint of every
  precached file plus the worker's own strategy source
  (`tests/offline2-service-worker.test.mjs` "E. cache revision
  integrity") — an inconsistent/partial shell cannot be declared without
  the test failing first.
- **Cache privacy** — after an upload+clean+copy cycle, Cache Storage
  contains no Excel filename/content, no result payload, no TSV data.
  **PASS.** Verified in-browser by inspecting Cache Storage contents.
  Structurally verified: the fetch handler only ever answers a fixed,
  explicit allowlist (`APP_SHELL_URLS`) plus navigation requests, and file
  reading itself never goes through `fetch()` in the first place
  (FileReader/`arrayBuffer()` only) — there is no path by which uploaded
  or generated data could reach Cache Storage.

**Note on false offline success (applies to all OFFLINE-1 and OFFLINE-2
scenarios):** a browser's ordinary HTTP cache (distinct from Cache
Storage/service worker) can make an app appear to "work offline" even
with no service worker installed, if the tester merely leaves the
network idle rather than actually severing it. Every offline scenario
above must use a verified network-disabled condition appropriate to its
phase — for OFFLINE-1, verified external-network/WAN and Google-endpoint
unreachability with the local HTTP origin confirmed still reachable; for
OFFLINE-2, verified full request-layer isolation (DevTools "Offline"
throttling confirmed active, or OS-level adapter disabled, checked in the
Network tab) — not just "I didn't click anything that needs network."

## v1.3.2 scenarios — user-controlled application updates (historical Builder evidence)

v1.3.2 adds Settings → Application Update and one narrowly scoped,
user-confirmed exception to the OFFLINE-2 "no `skipWaiting`" lifecycle
(see `docs/OFFLINE_RISK_REGISTER.md` R-11/R-19/R-20). The OFFLINE-2
records above are **historical evidence** for the OFFLINE-2 design as it
was gated; in particular the "Service worker installation" scenario's
structural note "no `self.skipWaiting()`" no longer describes the code
exactly — it now holds for install/activate/fetch, with the single
confirmed-activation call site described below. Nothing above is
re-asserted as proof of v1.3.2 behavior.

> **Historical — first v1.3.2 submission (Supervisor result: REVISE).**
> The two subsections below record the first submission exactly as run.
> They are kept as evidence of what was tested then, not as proof of the
> current design: the Supervisor reproduced revision mixing after a worker
> restart, with more than one previous cache, and for a navigation
> crossing activation, and the "sub-second" characterization of the
> remaining exposure was wrong. The revision-isolation design and its
> evidence are in **"v1.3.2 REVISE pass"** further below.

### Automated (Builder, first submission, run on the v1.3.2 working tree)

| Suite | Result | What it proves |
|---|---|---|
| `tests/app-update-service-worker.test.mjs` | 17/17 PASS | Real `service-worker.js` in `node:vm`: atomic precache with `cache: "reload"`; failed precache leaves revision A serving offline; waiting worker reports its own precached version (not the network); dry-run never activates; worker-level refusal with other app windows (controlled or not) even when the UI is bypassed; other-scope windows ignored; `userConfirmed: true` required; invalid/non-waiting requests refused; duplicate requests never call `skipWaiting()` twice; natural activation cleanup unchanged; confirmed activation pins pre-existing windows to revision A, new pages get B, pinned cache released once unused and never recreated; allowlist-only interception under `/wb/` scope |
| `tests/app-update-controller.test.mjs` | 28/28 PASS | `js/core/app-update.js` with fake registrations: first install vs upgrade; existing waiting worker; ready only after `installed`; network/offline/timeout check failures never "up to date"; failed download; duplicate checks; lifecycle events never activate/reload; cancel; exactly-one confirmed activation then one reload; busy gating before confirm and at confirm; other-window refusal at dry run and at activation; replaced/missing waiting worker; bounded timeouts; late activation needs a confirmed reload; persisted storage keys untouched (any `localStorage` access throws in this suite) |
| `tests/operation-activity.test.mjs` | 9/9 PASS | `runCleaning`, Update List DT, local DT save, Google sync register as in-flight for their whole duration; tracking is result/error transparent and ref-counted |
| `tests/offline2-service-worker.test.mjs` | 29/29 PASS | Adapted: the blanket "never skipWaiting" assertion is replaced by "exactly one call site, never in install/activate/fetch, preceded by confirmation/waiting/other-window guards"; app-shell coverage now also walks `js/` on disk so uncommitted modules are caught; fingerprint matches |

Mutation check (Builder): 15 deliberate safety regressions were injected
one at a time into `service-worker.js` / `js/core/app-update.js` (e.g.
removing the other-window guard, the confirmation check, revision
pinning, the HTTP-cache bypass, the busy re-check; adding skipWaiting to
install or an automatic reload on controllerchange); each one made at
least one of the suites above fail; originals restored byte-identically.

### Browser (Builder, first submission, local controlled deployments — NOT the Supervisor gate)

Environment: Chromium 1234 build driven by Playwright 1.57 (headless) on
Windows, **in-memory browser profile** (Chromium's on-disk Cache Storage
failed with "Unexpected internal error" for any on-disk profile in the
Builder environment). Two local test deployments served by a throwaway
Node static server under `http://localhost:<port>/wb/` (subdirectory
scope) with `Cache-Control: max-age=600` on every file: Revision A = exact
v1.3.2 working-tree shell; Revision B = A + version `1.3.3-test-b` + one
JS and one CSS marker + recomputed `CACHE_REVISION`. Nothing was
published.

| Check | Result |
|---|---|
| First visit: "offline support being prepared", not an upgrade; Update Now disabled | PASS |
| Revision B with one file returning 404: reported as failed download, never ready, A still controls | PASS |
| B downloading (4 s delayed file): "installing", Update Now disabled; HYNC+SLNC re-clean completes on A meanwhile | PASS |
| B ready only after install completed; version `1.3.3-test-b` read from B's own precache; page still on A JS/CSS/config | PASS |
| Reopen Settings + switch English/Indonesian: ready state kept, single section, localized controls, `role="status"`/`aria-live="polite"` | PASS |
| Second tab open: Update Now refused with count; direct `WB_UPDATE_ACTIVATE` to the worker (UI bypassed) refused `other-windows`; B still waiting | PASS |
| Confirmation text (reload, session loss, copy first, what is kept; versions A→B); default focus Cancel | PASS |
| Cancel: no navigation, results and in-page sentinel intact, B still waiting | PASS |
| Confirm: exactly one navigation, JS/CSS/config/header all B, no reload loop over a further 4 s | PASS |
| Session data gone after update (as warned); List DT cache, pending sync, language, theme, decimal keys unchanged | PASS |
| After update: running version `1.3.3-test-b`, "updated (previous v1.3.2)"; only B's cache remains | PASS |
| Origin down + offline: Check fails "offline" (not "up to date"); HYNC/SLNC/ESG results unchanged | PASS |
| Cold boot of a new window with origin down: B loads, HYNC 337 / 14421,19 · SLNC 109 / 4776,33 · ESG 224 / 10547,46 | PASS |
| Console errors/warnings across all windows | 0 |
| Deployed 1.3.1 (`7dbd4b7`) → 1.3.2: 1.3.1 window has no update UI; 1.3.2 installs and waits; no takeover/reload; after closing all windows, reopening runs 1.3.2 with the new section, old cache removed | PASS (4/4) |

The unmatched-DT counts in the browser rows reflect a deliberately seeded
one-record List DT `localStorage` cache (used to prove preservation); row
counts and tonnage match the approved baselines.

**NOT RUN (browser):** full browser restart / on-disk persistence (on-disk
profile unavailable in this environment); installed PWA standalone
window; real HTTPS host (e.g. GitHub Pages); Firefox/Safari; busy-operation
refusal in a live page (cleaning completes too fast to catch mid-run —
covered by automated tests only); the sub-second "window opened between
the worker's check and activation" race (covered by the vm tests only);
activation/worker timeouts in a live browser (automated only). Supervisor
browser gate was pending at the time of this run.

## v1.3.2 REVISE pass — revision isolation (historical Builder evidence)

> **Historical — REVISE pass as submitted (Supervisor result: REVISE).**
> Kept as run. Its handling of *unrecorded* navigations was unsafe: a
> page whose record write failed (or that had no `resultingClientId`) was
> still given the app and then treated as the active revision, which the
> Supervisor reproduced as old `index.html` + new `main.js`. Corrected in
> **"v1.3.2 REVISE 2"** below; everything else here still applies.

Design (see `docs/OFFLINE_RISK_REGISTER.md` R-21 and the header of
`service-worker.js`): each navigation persists "page id → revision cache
name" (+ timestamp) in `weighbridge-cleaner-lifecycle-v1` **before**
returning `index.html`; every app-shell subresource is answered only from
the cache recorded for the requesting page; missing cache/asset → network
error; cleanup keeps caches recorded for open pages or <5-min-old records,
removes never-recorded caches only at activation, defers deletion while an
install is pending; confirmed activation fails closed for untracked
requesters, a missing requester cache, or unwritable metadata; the worker
replies "accepted" without awaiting `skipWaiting()`. Final
`CACHE_REVISION`: `8d74e3243b2c7720`.

### Failing-then-passing regression suite

`tests/app-update-revision-isolation.test.mjs` (real `service-worker.js`
in `node:vm`; a worker "restart" re-creates the runtime with the same
Cache Storage and windows **without** re-firing install/activate):

| Case | First-submission worker | REVISE worker |
|---|---|---|
| R1 restart keeps a pre-activation page on its revision | FAIL (got `B:/wb/js/main.js`) | PASS |
| R2 old revision kept while its page is open after restart; released after close | FAIL | PASS |
| R3 OLD + A + empty failed-install + populated stale caches; open OLD and A pages | FAIL (OLD page not served OLD: "w0 stays on OLD") | PASS |
| R4 empty failed-install cache never used / never triggers deletion | FAIL | PASS |
| R5 other apps' caches untouched | PASS | PASS |
| R6 navigation answered by A (record write held) crossing B's activation → only A subresources, also after restart | FAIL (got `B:/wb/js/main.js`) | PASS |
| R7 crossing page not yet a visible client keeps A within the grace period | FAIL | PASS |
| R8 requester never reloads (late activation / reload failure / busy deferral): A across three restarts; status reports previous revision | FAIL | PASS |
| R9 recorded revision cache missing → network error, cache not recreated | FAIL (got B) | PASS |
| R10 untracked requester → activation refused `revision-unknown` | FAIL | PASS |
| R11 requester revision cache missing → refused `revision-cache-missing` | FAIL | PASS |
| R12 no deletion while another worker is installing/waiting | PASS | PASS |
| R13 metadata minimal (client id key → `{cacheName, at}` only; puts only to metadata cache) | FAIL | PASS |
| R14 chained A→B→C: B page pinned to B after C activates and after restart | FAIL | PASS |

Mutation check (8 targeted regressions in the REVISE worker, each restored
byte-identically): not awaiting the record before `index.html`; in-memory
only lookup; open pages not protected; never-recorded caches deleted at
any time; missing revision falling back to the own revision; no
install/waiting guard; no `revision-unknown` refusal; no grace period —
**all 8 detected**.

The former test "confirmed activation with an ambiguous previous revision
(two old caches) pins nothing and cleans up" asserted the unsafe deletion
and was replaced by "two previous caches (one an empty failed install)
never cause deletion of the cache an open page uses".

### Browser (Builder, REVISE, local controlled deployments — NOT the Supervisor gate)

Same environment as above (Chromium 1234 via Playwright 1.57, headless,
in-memory profile, local static server under `/wb/` with `max-age=600`).
Revision A = exact working tree (`8d74e3243b2c7720`); Revision B = A +
version `1.3.3-test-b` + JS/CSS markers (`41c8cc864e2d1f9c`); for the
crossing scenario a test-only Revision A variant (`d99d75e2e9bbb95c`)
holds navigations with `?wbSlowNav` for 4 s **before** recording the
page's revision. Worker restarts use CDP `ServiceWorker.stopAllWorkers`
(confirmed `runningStatus: stopped`).

| Scenario / check | Result |
|---|---|
| **X — navigation crossing a UI-confirmed Update Now** | |
| Window 2 navigation starts (held 4 s by A); window 1 confirms Update Now at 0.96 s; worker accepts; Chromium holds activation; window 1 shows "did not finish activating in time", **no reload** | PASS |
| While held: both windows run and receive only revision A (loaded JS/CSS, fetched `main.js`, `app.css`, `app-config.json`, `shift-rules.json`) | PASS |
| Chromium activated B late — ≈301 s after the navigation began | PASS (observed) |
| After late activation: window 1 offers **Reload to Finish Update**, still not reloaded, still all A | PASS |
| After late activation: window 2 (index from A, now controlled by B) receives only A, shows the previous-version notice, not reloaded | PASS |
| Revision A cache retained while its windows are open | PASS |
| Window 2 cleans HYNC (337 rows / 14,421.19 t) on A after activation | PASS |
| Real worker stop/restart: both A windows still receive only A | PASS |
| Confirmed **Reload to Finish** moves window 1 to all-B; window 2 stays A until it reloads | PASS |
| **Y — requester stays on its old document; extra caches** | |
| Direct confirmed `WB_UPDATE_ACTIVATE` accepted; requester not reloaded (late activation / reload failure model) | PASS |
| Old document receives only A after activation; previous-version notice; no auto reload | PASS |
| Activation kept A (open page) and removed an empty failed-install cache and a populated unreferenced stale revision cache | PASS |
| Real worker stop/restart: old document still only A; then cleans HYNC 337 rows (lazy `shift-rules.json` from A) | PASS |
| New window opened after activation runs B while A stays retained for the old document | PASS |
| Old document moves to B only when reloaded | PASS |
| Console errors/warnings (X and Y) | 0 |
| **Original A → B gate rerun (18 steps)** — all PASS; the old-cache step now expects A kept right after the update and released once its page is gone and the 5-min grace period passed (observed ≈314 s) | 18/18 PASS, 0 console errors |
| **Deployed 1.3.1 → 1.3.2 transition rerun** | 4/4 PASS |

**NOT RUN (browser):** full browser restart / on-disk persistence
(on-disk Cache Storage unavailable in this environment); installed PWA
standalone window; real HTTPS host; Firefox/Safari (and therefore
browser-specific `resultingClientId`/activation-holding behavior outside
Chromium); busy-operation refusal in a live page (automated only); a
lifecycle-metadata write failure in a live browser (automated structural
coverage only). The Supervisor browser gate was pending at the time of
this run.

## v1.3.2 REVISE 2 — unrecorded navigations (historical Builder evidence)

**Policy (fail closed where a page's revision cannot be established):**

| Situation | Behavior |
|---|---|
| Navigation, record written **and read back** | App `index.html` from this worker's revision (normal) |
| Navigation without `resultingClientId` | Static recovery page (HTTP 503, `no-store`, script-free, EN/ID guidance); app not started |
| Navigation whose record write throws, or resolves but cannot be read back | Same recovery page; app not started |
| App-shell file requested by a page with an absent, malformed, or unreadable record | `Response.error()` — never the active revision by assumption, never the network |
| Recorded revision cache or file missing | `Response.error()` (unchanged) |
| Request with no requesting page (browser-initiated) | Manifest and icons only, from this worker's revision; anything else `Response.error()` |
| Confirmed activation | Unchanged refusals (untracked requester, missing requester cache, metadata probe); these protect only the requester — other pages are protected by the navigation-time binding above |

Recovery guidance on the page: close every window/tab of the app and
reopen; if it persists while online, Ctrl+Shift+R (bypasses the service
worker, loads the site directly); otherwise use a current Chrome/Edge in a
normal window and check storage. No data is touched. This revision was
committed at `5fbe027` with `CACHE_REVISION` `db2433b611d3bfbd`.

### Failing-then-passing regression cases (`tests/app-update-revision-isolation.test.mjs`)

| Case | REVISE worker (`8d74e3243b2c7720`) | REVISE 2 worker |
|---|---|---|
| R15 exact Supervisor reproduction (A active; w1 recorded; B accepts confirmed ACTIVATE; `putHook` throws only for `/w2`; w2 navigates through A; B activates; w2 requests `main.js`) | FAIL: `nav=A:/wb/index.html js=B:/wb/js/main.js` | PASS: recovery page; `main.js` network error |
| R16 crossing navigation with no `resultingClientId` | FAIL: got `A:/wb/index.html` | PASS |
| R17 absent record (before and after confirmed activation) | FAIL: A served `main.js` to an untracked page | PASS |
| R18 malformed records (bad JSON, no name, foreign cache, non-string) | FAIL (threw) | PASS |
| R19 metadata read failure | FAIL (threw) — test later corrected to use an installed worker (it could otherwise pass vacuously) | PASS |
| R20 no-client requests: only manifest/icons | FAIL: `main.js` served without a client | PASS |
| R21 first install + controlled boot + full offline reload of every shell file + restart | PASS | PASS |
| R22 legacy 1.3.1 (`7dbd4b7` worker source) → 1.3.2 natural activation and reopen | PASS | PASS |
| R23 record write that resolves but is not stored (read-back verification) | added after the fix; proven by mutation | PASS |

Raw output of the failing run is kept in the Builder scratchpad. Mutation
check of the new safeguards (each restored byte-identically): app served
after a record failure; app served without a page id; unrecorded page
assumed current; any file served without a client; malformed record
assumed current; no read-back verification; metadata read failure assumed
current — **all 7 detected**.

### Browser (Builder, REVISE 2, local controlled deployments — NOT the Supervisor gate)

Same environment as above. Revision A = working tree (`db2433b611d3bfbd`),
Revision B (`d40808b26bf2068b`). Scenario Z uses a test-only A variant
(`57dee4b56a508a67`) that holds `?wbSlowNav` navigations 4 s and, for
`?wbFailRecord`, throws inside the real record-writing `try` block
(injected lifecycle write failure).

| Check | Result |
|---|---|
| Z0 write failure, no update: HTTP 503 recovery page, 0 scripts/stylesheets, no app header; an attempted `main.js` fetch from it is a network error | PASS (first run FAILED only on a harness predicate that counted the browser's own `/favicon.ico` request at the site root — outside the app scope, never intercepted; predicate corrected) |
| Z0 reopening normally starts the app consistently on A | PASS |
| Z1 crossing navigation (held 4 s, record write failing) during a UI-confirmed Update Now: recovery page, never the app | PASS |
| Z1 B activated 4.15 s after the crossing navigation began (not held this time) | PASS (observed) |
| Z1 after activation the unbound page still loads nothing; its `main.js` attempt is a network error, not B | PASS |
| Z1 requester consistent: all A until its own confirmed reload, then all B; reloaded exactly once | PASS |
| Z1 reopening the unbound window starts the app consistently on B | PASS |
| Z1 only app shell revisions + lifecycle metadata in Cache Storage | PASS |
| Z total | 9/9 (rerun); console entries are the expected 503 (recovery page), 404 (`/favicon.ico`), and `ERR_FAILED` from the deliberate fail-closed `main.js` probes |
| X/Y (REVISE scenarios) rerun twice | 17/17 and 17/17, 0 console errors; late activation again ≈301–302 s |
| Original 18-step A → B gate | 18/18, 0 console errors |
| Deployed 1.3.1 → 1.3.2 transition | 4/4 |

**Unexplained, not reproduced:** in the first batch run of this pass,
scenario X aborted once — window 2 (crossing navigation, record write
expected to succeed) did not render within 30 s, with four
`net::ERR_FAILED` console errors and no evidence of any Revision B file
reaching a Revision A page. It did not recur in five further attempts
(three targeted diagnostics with request-level logging, plus the two full
X/Y reruns above). Its cause is unknown; the observed behavior was fail
closed (an availability failure, not version mixing).

**NOT RUN (browser):** browsers that do not report `resultingClientId`
(recovery-page path verified in the sandbox only); a genuine storage-quota
write failure (only the injected failure was run); full browser restart /
on-disk persistence; installed PWA window; real HTTPS host;
Firefox/Safari.

## v1.3.2 final stabilization

Commit `5fbe027` added v1.3.2 user-controlled updates. Commit
`1f6ce65` incorporated the approved OBS-1 correction and finalized
v1.3.2. `CACHE_REVISION` moved from `db2433b611d3bfbd` at
`5fbe027` to `9033efd97faff138` at `1f6ce65`.

| Validation | Result |
|---|---|
| Previous automated tests | 220/220 PASS |
| New OBS-1 automated tests (`tests/upload-activity.test.mjs`) | 13/13 PASS |
| Full automated regression | 233/233 PASS |
| OBS-1 Builder browser validation | PASS |
| Manual Supervisor validation MV-01 through MV-11 | PASS, as reported by the Supervisor |
| Supervisor Validation Gate | PASS |

In the Builder's local Chromium run with a real waiting service worker,
upload processing lasted 6.81 seconds with 6× CPU throttling and a held
workbook read. Update Now was refused in English and Indonesian, and
cleaning registered before upload activity cleared. The confirmation
also refused activation after a drop event was dispatched while the
dialog was open. A fresh confirmation after processing activated the
test update and reloaded the page exactly once.

The manual evidence supplied for this record is the Supervisor's
aggregate result for MV-01 through MV-11. The earlier unexplained
crossing-navigation failure remains unresolved and conditionally accepted
as an availability risk. The previously observed Chromium activation
delay of about five minutes remains a known limitation. See the
[offline risk register](OFFLINE_RISK_REGISTER.md#v132-residual-risks).

## Regression comparison method

For both gates, comparison uses the fixed local reference workbooks below
and, where available, real operational files from the v0.2 Operational
Pilot (`docs/PILOT_VALIDATION_LOG.md`).

| Profile | Local reference workbook |
|---|---|
| HYNC | `samples/hync/16-05-2026 PAGI B.xlsx` |
| SLNC | `samples/slnc/16-05-2026 PAGI B SLNC.xlsx` |
| ESG | `samples/esg/(Data Timbangan Ore 16 Mei  2026) DAY SHIFT.xlsx` |

The ESG filename has two spaces between `Mei` and `2026`. All three
workbooks were present locally, and their SHA-256 hashes matched both
[OFFLINE-1 fixture provenance](../tests/fixtures/offline1-baseline-5c6482b.PROVENANCE.md)
and [OFFLINE-2 fixture provenance](../tests/fixtures/offline2-baseline-c2e1f93.PROVENANCE.md).
The workbooks are gitignored. A checkout without local copies requires
these same files to rerun the sample-based tests.

- The pre-OFFLINE-1 baseline run (at commit `5c6482b`) was captured and
  retained before OFFLINE-1 began
  (`tests/fixtures/offline1-baseline-5c6482b.json`), so the OFFLINE
  REGRESSION GATE has a fixed reference point rather than relying on
  memory or re-deriving expected values.
- The approved OFFLINE-1 gate result was captured and retained at commit
  `c2e1f93` (`tests/fixtures/offline2-baseline-c2e1f93.json`, see
  `tests/fixtures/offline2-baseline-c2e1f93.PROVENANCE.md`), so the PWA
  OFFLINE REGRESSION GATE has its own fixed reference point. This is the
  OFFLINE-2 baseline described in "Exact-parity requirement" above,
  superseding a direct comparison to `5c6482b` for OFFLINE-2 — verified by
  `tests/offline2-baseline-parity.test.mjs` (12/12 PASS).

## v1.4.1 Builder verification

- Approved baseline `1f6ce65` reproduces the six data-integrity defects.
  The local v1.4.1 build passes `node --test` with 42/42 runner entries,
  including legacy regression files and the new reconciliation cases.
- Direct first-sheet XML checks confirm HYNC 337 / 14,421.190 t, SLNC
  109 / 4,776.330 t, and ESG 224 / 10,547.46 t. ESG has 82 structural
  rows and the first hauling record is on Excel row 5. The current TSVs
  match all three captures from `1f6ce65` byte for byte.
- Playwright drove Microsoft Edge on a local origin. It verified approved ESG
  upload and clipboard output, a wrong-shift rejection, physical row evidence
  in zero-emission preflight, two same-named uploads, unavailable Net and copy
  gating. After switching the context offline, a service-worker-controlled
  reload and fresh workbook uploads verified both eligible copy and integrity
  blocking. All three new integrity modules were present in app-shell cache
  `ba83ffb073318410`.
- The installed PWA window, live List DT endpoint, deployed HTTPS and other
  browser engines remain outside this Builder verification.

## v1.4.1 DI-07 Builder verification

- At `ba83ffb073318410`, four collision cases failed. For both approval
  types and both filename configurations, approving upload A returned its
  confirmation for upload B, reported two approved rows, and enabled copy.
- With upload-instance ID in both approval keys, the same eight-case
  suite passed 8/8. The full `node --test` run passed 50/50 runner
  entries. The legacy weight-exception and low-Net suites passed 10/10
  and 18/18 individual cases, respectively.
- All three approved TSVs match the `1f6ce65` captures byte for byte.
  Current sample reconciliation, validation, and readiness snapshots
  match the preceding v1.4.1 capture.
- Edge verified both approval forms, independent revocation, and both copy
  actions on matching same-name uploads. The workflows passed online and
  after a service-worker-controlled offline reload using app-shell
  revision `58c1a059088cb27b`. The v1.4.1 offline reconciliation smoke
  checks also passed on that revision.

## v1.4.1 Final Supervisor Gate

| Item | Result |
| --- | --- |
| Approved build | Application `1.4.1` based on `1f6ce65` with `CACHE_REVISION` `58c1a059088cb27b` |
| Data Integrity findings | DI-01 through DI-07 implemented and Supervisor-approved |
| Full automated regression | PASS, 50/50 entries reported by `node --test` |
| App-shell fingerprint | PASS, the computed fingerprint is `58c1a059088cb27b` and matches the service worker |
| DI-07 approval identity | PASS, 8/8 individual cases for weight-exception and low-Net approvals |
| Manual Supervisor validation | PASS, as confirmed by the operator |
| Final Supervisor Gate | **PASS** |
| Roadmap status | **PASS — Pending Commit & Push** |

The Node runner total includes file-level entries for legacy scripts that
count their own cases. The weight-exception script passed 10/10 individual
cases and the low-Net script passed 18/18. Keep these script-level counts
with their respective suites.

Workbook parity passed for all three approved first worksheets. The
cleaned TSVs match the `1f6ce65` captures byte for byte.

| Profile | Hauling rows | Recorded Net |
| --- | ---: | ---: |
| HYNC | 337 | 14,421.190 t |
| SLNC | 109 | 4,776.330 t |
| ESG | 224 | 10,547.46 t |

DI-07 verifies independent confirmation and revocation for both approval
types when uploaded workbooks share worksheet coordinates and applicable
weight values. Cases cover identical and different filenames, new-run
reset, and copy blocking while another row or reconciliation issue remains
unresolved.

The operator supplied the overall manual result. Per-case manual results,
screenshots, execution dates, and environment details were not supplied.
The preceding Builder records provide their own browser test evidence.
The [risk register](OFFLINE_RISK_REGISTER.md#v141-gate-and-remaining-limitations)
records the remaining limitations.
