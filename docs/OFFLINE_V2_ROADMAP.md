# V2 Workstream Roadmap — Offline & PWA Readiness

This roadmap preserves the completed V2 workstream as a historical
record. The [development roadmap](DEVELOPMENT_ROADMAP.md) defines the
approved scope for future versioned phases.

**Document status:** V2-0 PASS. V2-1 PASS. OFFLINE-1 PASS. OFFLINE-2
PASS. **PWA OFFLINE REGRESSION GATE: PASS.** **V2 — Offline & PWA
Readiness: COMPLETE.** Genuine manual browser full-offline validation
(installability, Service Worker registration/activation, app-shell cache
completeness, complete network disconnection, browser restart, HYNC/SLNC/
ESG offline parity, TSV copy, List DT cache priority/bundled fallback,
honest Update List DT failure, the Revision A → B update-lifecycle
waiting/activation sequence, and no forced takeover) has been performed
and passed by the Supervisor/user — see `docs/OFFLINE_TEST_PLAN.md` for
the full scenario-by-scenario record.
**Baseline commit:** `5c6482b` (`fix(esg,ui): support fullwidth ore delimiters and reset navigation`).
**OFFLINE-1 starting commit:** `6165493` (`feat(ui): display application version in header`) — identical to `5c6482b` on every cleaning/validation/List DT join code path (only docs, `README.md`, `index.html`, `css/app.css`, and the V2-1 header subtitle in `js/main.js` changed in between).
**OFFLINE-2 starting commit:** `c2e1f93` (`feat(offline): bundle validated List DT fallback`) — the approved OFFLINE-1 implementation commit; see §9 for the baseline chain.

At completion, the application version was `1.3.0` and the milestone
created no Git tag. "V2" is the historical workstream name. See
`docs/VERSIONING_POLICY.md` §3.6 for current phase naming policy.

## Naming clarification (read first)

**"V2" is a workstream label, not an application version.** It names
this multi-phase roadmap only. It does not imply, promise, or reserve the
application version `2.0.0` or a `v2.0.0` git tag, and no application
version or tag is assigned, changed, or implied by this document. See
`docs/VERSIONING_POLICY.md` for the authoritative distinction between the
workstream label and the application version.

Planning a later phase in this roadmap does **not** authorize
implementation of that phase. Each phase requires its own explicit
go-ahead after its predecessor's exit gate passes.

## 1. Purpose

Define, in one authoritative document, the full sequence of phases
required to make the Weighbridge Data Cleaner reliably usable with a real
bundled contractor list offline, and — later — installable/cacheable as a
Progressive Web App (PWA), without changing the app's existing
architecture or any cleaning/validation behavior.

## 2. Scope

This workstream covers:

- Replacing the empty bundled List DT snapshot with real contractor
  master data (OFFLINE-1).
- Adding a web app manifest and service worker for application-shell
  caching and installability (OFFLINE-2).
- Establishing a single authoritative application version identifier and,
  later, displaying it in the UI (V2-1).
- Defining and running exact-parity regression validation after each
  offline-affecting change.

## 3. Non-goals

- No backend, database, ODBC, login, or real-time weighbridge
  integration is introduced at any point in this workstream.
- No change to HYNC/SLNC/ESG cleaning, validation, grouping, or output
  logic is authorized by this roadmap.
- No Windows portable packaging is implemented in this workstream (see
  §13).
- No new application version is assigned by this roadmap itself (see
  `docs/VERSIONING_POLICY.md`).
- No claim that offline or PWA support exists is made until the
  corresponding phase has actually passed its exit gate.

## 4. Baseline commit

`5c6482b` — `fix(esg,ui): support fullwidth ore delimiters and reset
navigation`. All phase descriptions in this document assume this starting
point. If a future phase begins from a different commit, that commit must
be recorded at the start of that phase's work.

## 5. Architecture constraints (PROTECTED)

The following technology boundary is unchanged by this workstream, in
every phase, without exception:

- Static HTML, CSS, and vanilla JavaScript only.
- SheetJS vendored locally under `lib/sheetjs/` (already true today) —
  never loaded from a CDN.
- Client-side processing only; no server-side execution of any kind.
- No Python, no Streamlit, no Node backend, no database, no ODBC, no
  cloud backend, no login.
- No real-time weighbridge integration.
- Supported profiles remain exactly: HYNC, SLNC, ESG.

Any implementation proposal in a later phase that would require deviating
from this boundary is out of scope for this workstream and must be
raised as a separate decision, not folded into OFFLINE-1 or OFFLINE-2.

## 6. Protected operational behavior (PROTECTED)

None of the following may change as a *side effect* of any phase in this
roadmap. A change to any of these is a regression, not a roadmap
deliverable:

- HYNC cleaner, SLNC cleaner, ESG cleaner logic.
- Profile detection.
- Source parsing, Grade parsing.
- PILE ID handling.
- DT normalization (`normalizeDtId`, `toCanonicalDtId`).
- Contractor join behavior.
- Date handling, Shift handling (declared-bucket-is-authoritative, D009).
- Grouping (Profile + Date + Declared Bucket Shift, D004/D009).
- Net calculation.
- Weight integrity validation (D010).
- Low-net validation (D012).
- Duplicate validation (NO.NOTA).
- Reporting (Validation Report, Operational Summary, Overview).
- Readiness/copy-gating logic (`js/core/readiness.js`).
- Output schema and column order.
- TSV formatting/copy behavior.

The only behavior explicitly expected to *improve* as a result of this
workstream is contractor-mapping match rate, once OFFLINE-1 replaces the
empty bundled List DT with real master data (see §9, OFFLINE-1 permitted
difference).

## 7. Full phase roadmap

```
BASELINE (5c6482b)
   │
   ▼
V2-0 — Documentation & Versioning Freeze   [PASS]
   │
   ▼
V2-0 GATE
   │
   ▼
V2-1 — App Version Display   [PASS]
   │
   ▼
V2-1 GATE
   │
   ▼
OFFLINE-1 — Real Bundled List DT   [PASS]
   │  (offline smoke test, zero-network validation)
   ▼
OFFLINE REGRESSION GATE
   │  (HYNC / SLNC / ESG exact parity)
   ▼
OFFLINE-2 — Manifest + Service Worker   [PASS]
   │  (atomic versioned cache)
   ▼
PWA OFFLINE REGRESSION GATE   [PASS]
   │  (HYNC / SLNC / ESG exact parity)
   ▼
V2 OFFLINE & PWA COMPLETE   [REACHED]
   │
   ▼
OPTIONAL, FUTURE-ONLY: Windows Portable Packaging (not started, not authorized by this document)
```

Each phase in this list is described in full below (§8–§10). No phase may
be started before its predecessor's gate has passed.

## 8. Phase definitions: entry/exit criteria

### V2-0 — Documentation & Versioning Freeze [PASS]

- **Entry criteria:** baseline commit confirmed, worktree clean.
- **Work:** documentation only — this roadmap, the versioning policy, the
  offline test plan, the offline risk register, and a minimal README
  pointer. No application code, config, or data changes.
- **Exit criteria (V2-0 GATE):**
  - The four V2-0 documents exist and are internally consistent with each
    other and with this roadmap.
  - README references this roadmap without overstating current
    capability.
  - No application code, `config/*.json`, or List DT data was modified.
  - No manifest or service worker file was created.
  - Documented version/release findings (see `docs/VERSIONING_POLICY.md`
    §2) are recorded accurately, and the blocking version-status
    inconsistency (§2.3 items 1–2) is resolved by explicit Supervisor
    decision (§2.4/§0), not silently patched over or guessed.
- **STOP CONDITION:** assigning a *new* release number (e.g. formally
  tagging `1.3.0`, or choosing a version beyond it) without unambiguous
  repository evidence remains deferred to the Supervisor/user — it is not
  made inside V2-0. This is distinct from, and does not block, the
  Supervisor's §2.4 confirmation that `v1.0.3` is the latest tag and
  `1.3.0` is the current correctly-untagged application version.

### V2-1 — App Version Display [PASS]

- **Entry criteria:** V2-0 GATE passed; `docs/VERSIONING_POLICY.md`
  approved as the source-of-truth policy. The current version value
  (`1.3.0`, from `config/app-config.json`, per `VERSIONING_POLICY.md` §0)
  is already resolved as of the V2-0 correction pass, so this entry
  criterion is satisfied on that point.
- **Work (IMPLEMENTED, V2-1 GATE PASS):** surface the
  authoritative application version (per `docs/VERSIONING_POLICY.md`) in
  the UI header, directly beneath the app title — read from one source of
  truth (`config/app-config.json` via the `appConfig` already loaded by
  `loadAppConfig()` in `js/main.js`), never hardcoded a second time in
  markup or a separate JS constant. Display string: `v1.3.0`
  (`docs/VERSIONING_POLICY.md` §3.2) — the application version only; per
  Supervisor decision the workstream label never appears in the
  application header. If the version is absent (e.g. `loadAppConfig()`'s
  `{}` fallback on fetch failure), the subtitle is omitted rather than
  showing a fake or hardcoded value.
- **Exit criteria:** the UI-displayed version matches the authoritative
  source with no drift, verified after a full rebuild/reload with no
  cleaning-logic or output changes. **V2-1 GATE PASS** (Supervisor
  decision recorded at OFFLINE-1 authorization).
- **STOP CONDITION:** if the authoritative version value has changed or
  become newly ambiguous by the time V2-1 actually starts (e.g. a tag or
  config bump happened in between), V2-1 cannot proceed on a stale
  assumption — it must re-confirm against `docs/VERSIONING_POLICY.md` §0
  first rather than use a cached value.

### OFFLINE-1 — Real Bundled List DT [PASS]

**Supervisor decision:** the OFFLINE REGRESSION GATE has passed. OFFLINE-2
was authorized to begin from commit `c2e1f93`, and its baseline capture
(`tests/fixtures/offline2-baseline-c2e1f93.json`) is the retained record
of the approved OFFLINE-1 gate state (§9). The genuine external-network
browser scenarios below (C, D, G, H) remain individually marked NOT RUN
in this Builder environment for historical accuracy — the gate PASS
reflects the Supervisor's authorization to proceed, not a claim that
those specific browser scenarios were executed here.

- **Entry criteria:** V2-1 GATE passed.
- **Zero-network scope (phase boundary):** OFFLINE-1 targets *external*-
  network independence — the WAN/internet and the Google Apps Script
  endpoint are unavailable, but the local HTTP origin serving the
  application's static files/config remains available, and cleaning
  succeeds using cached or bundled List DT. OFFLINE-1 does **not** yet
  include a Service Worker, so it must not require the application shell
  itself to cold-boot/reload while the browser blocks all HTTP requests
  (including localhost) — that full application-shell offline
  boot/reload capability is OFFLINE-2's target, once the Service Worker
  lands (see OFFLINE-2 below). See `docs/OFFLINE_TEST_PLAN.md` Scenario C
  for the validation method.
- **Scope (IMPLEMENTED):**
  - Replaced the previously empty `data/default-list-dt.json` (`[]`) with
    a real, validated, 724-record contractor-mapping snapshot (see
    `docs/OFFLINE_RISK_REGISTER.md` "OFFLINE-1 bundled List DT snapshot
    record" for acquisition/provenance evidence).
  - `localStorage` cache-priority behavior is unchanged — verified by
    `tests/offline1-list-dt.test.mjs` scenario B; `js/core/list-dt-
    manager.js` was not modified.
  - Manual **Update List DT** (Google Sheet fetch) behavior is unchanged
    — `js/core/list-dt-manager.js` was not modified.
  - Pending-sync-queue behavior (`js/core/list-dt-manager.js`, §"Local
    pending sync and Google Sheet sync" in README) is unchanged — same
    reason.
  - Zero-external-network validation (external WAN/Google endpoint
    unreachable, local HTTP origin still reachable): **not run** in this
    Builder environment — no browser or network-condition automation
    tooling is available here to genuinely sever external network access
    while preserving localhost. The equivalent code-level guarantee (no
    automatic remote List DT fetch on load) is verified deterministically
    by `tests/offline1-list-dt.test.mjs` scenario E. See
    `docs/OFFLINE_TEST_PLAN.md` for the full manual-scenario status.
- **Exit criteria (OFFLINE REGRESSION GATE):** HYNC/SLNC/ESG exact parity
  per `docs/OFFLINE_TEST_PLAN.md` against baseline `5c6482b`, with the one
  permitted difference being improved contractor-match/unmatched counts
  (§9 below). Verified by `tests/offline1-baseline-parity.test.mjs`
  against the retained baseline `tests/fixtures/offline1-baseline-5c6482b.json`
  — 13/13 assertions pass, zero unexplained differences on all three
  reference sample files. This automated result is captured and retained
  as the OFFLINE-2 comparison baseline (§9). **OFFLINE REGRESSION GATE:
  PASS** (Supervisor authorization to begin OFFLINE-2 from commit
  `c2e1f93`).

### OFFLINE-2 — Manifest + Service Worker [PASS]

- **Entry criteria:** OFFLINE REGRESSION GATE passed.
- **Starting commit:** `c2e1f93` (`feat(offline): bundle validated List DT
  fallback`) — the approved OFFLINE-1 implementation commit.
- **Zero-network scope (phase boundary):** OFFLINE-2 targets full
  application-shell offline boot/reload — the Service Worker provides
  HTML/JS/CSS/config/assets so the app loads and functions with no
  network fetch at all, including the local HTTP origin. This is what
  validates localhost/network fetch independence; OFFLINE-1's
  external-network-only scope (above) is superseded here, not repeated.
- **Scope (IMPLEMENTED):**
  - `manifest.json` at the repository root (name, short_name, relative
    `start_url`/`scope`, `display: "standalone"`, local 192x192 and
    512x512 PNG icons — the 512x512 variant,
    `assets/icons/weighbridge-cleaner-icon-512.png`, was derived from the
    existing approved icon via a local bilinear-upscale script using only
    Node's built-in `zlib`, preserving transparency and introducing no
    new dependency or CDN reference).
  - `service-worker.js` at the repository root, precaching a fixed,
    explicit application-shell allowlist (`APP_SHELL_URLS`) — index.html,
    manifest.json, css/app.css, vendored SheetJS, `config/app-config.json`,
    `config/shift-rules.json`, `data/default-list-dt.json`, both icon
    files, and every tracked `js/**/*.js` runtime module — into one
    uniquely-named cache per `CACHE_PREFIX` + `CACHE_REVISION`.
    `CACHE_REVISION` is a deterministic SHA-256-derived fingerprint of the
    actual app-shell file contents plus the worker's own caching/
    lifecycle strategy source (never the application SemVer) — see
    `tests/helpers/cache-revision.mjs`, `tests/helpers/
    print-cache-revision.mjs`, and `tests/offline2-service-worker.test.mjs`
    ("E. cache revision integrity"), which fails automatically if any
    precached file or the worker's strategy changes without regenerating
    this value.
  - `js/core/service-worker-registration.js` — a small, isolated bootstrap
    module (the one authorized new file under `js/core`) that feature-
    detects `navigator.serviceWorker` and registers `./service-worker.js`
    non-blockingly (`.catch()`, never awaited by callers); `js/main.js`
    imports and calls it once, after the rest of the app has already
    mounted, with no cleaning-path dependency on its outcome.
  - A controlled update lifecycle: no `self.skipWaiting()`, no forced
    `clients.claim()`. A newly-installed worker precaches into its own new
    cache and waits for the browser's default lifecycle to activate it
    (only once no page is still controlled by the previous worker) —
    never a mid-session forced takeover. Activation deletes only old
    caches under this app's own `CACHE_PREFIX`.
- **Explicit exclusions (STOP CONDITION if violated) — VERIFIED:**
  - Google Apps Script requests (List DT update/sync endpoint) are never
    served from, or captured by, the application service-worker cache —
    the fetch handler bails out on any cross-origin request before any
    cache lookup, and never on a non-GET request. Verified by
    `tests/offline2-service-worker.test.mjs` ("C. exclusions").
  - Uploaded source Excel files and cleaning results are never persisted
    in Cache Storage. The fetch handler only ever answers a fixed,
    explicit allowlist (`APP_SHELL_URLS`) plus navigation requests, and
    never writes to the cache outside of `install()`'s one atomic
    `cache.addAll()` call — there is no generic same-origin caching path
    for uploaded/generated data to reach, and file reading itself never
    goes through `fetch()` in the first place (FileReader/arrayBuffer
    only, unchanged).
- **Automated validation status:** `tests/offline2-service-worker.test.mjs`
  (26/26) and `tests/offline2-baseline-parity.test.mjs` (12/12) pass — see
  `docs/OFFLINE_TEST_PLAN.md`.
- **Manual validation status (Supervisor/user, PASS):** genuine
  browser-based full-offline validation was performed and passed,
  including: first online install without forcing a page reload; Service
  Worker registration/activation with the correct scope; app-shell Cache
  Storage contents matching the approved allowlist exactly, with no
  Google Apps Script entry and no uploaded Excel/results entry; complete
  network disconnection (including localhost) followed by cold-open,
  offline reload, tab close/reopen, and full browser restart, all serving
  the cached shell correctly; HYNC/SLNC/ESG cleaning fully offline at
  exact parity (§9) including Contractor and readiness; TSV copy (Copy
  This Profile / Copy All Groups) fully offline; `localStorage` List DT
  cache priority over the bundled snapshot preserved offline; bundled
  List DT fallback resolving correctly with no cache; an honest, non-fake
  **Update List DT** failure while offline with prior state preserved; and
  the Revision A → B update-lifecycle sequence (a new worker installing
  and entering WAITING while Revision A continued serving an open page
  uninterrupted, activating only after that page closed, deleting the old
  cache, with no mixed-version asset serving observed at any point and no
  blocking console errors). See `docs/OFFLINE_TEST_PLAN.md` for the full
  scenario-by-scenario record.
- **Exit criteria (PWA OFFLINE REGRESSION GATE): PASS.** HYNC/SLNC/ESG
  exact parity per `docs/OFFLINE_TEST_PLAN.md` against the approved
  OFFLINE-1 gate state (§9) confirmed both by automated regression
  (`tests/offline2-baseline-parity.test.mjs`, 12/12) and by the manual
  browser validation above — zero new Contractor or other output
  differences, with protected non-Contractor behavior (§6) remaining
  traceable to `5c6482b`, plus full installability, offline-reload, and
  update-lifecycle validation.

### V2 OFFLINE & PWA COMPLETE [REACHED]

Both the OFFLINE REGRESSION GATE and the PWA OFFLINE REGRESSION GATE
passed by Supervisor decision. The milestone closed the workstream at
application version `1.3.0`. No tag was created at the milestone.

### Post-workstream change — v1.3.2 user-controlled application updates [SUPERVISOR GATE PASS]

The user-controlled update baseline was built on `7dbd4b7` (v1.3.1) and
committed as `5fbe027` (v1.3.2). The approved OBS-1 correction remains
local and uncommitted, with no push, tag, release, or deployment. The
Supervisor reported MV-01 through MV-11 as PASS. The
[final validation record](OFFLINE_TEST_PLAN.md#v132-final-stabilization)
includes the automated and Builder browser results.

- **Authorized exception (narrow):** the OFFLINE-2 rule "no
  `self.skipWaiting()`" is relaxed for exactly one path — a WAITING worker
  may call `skipWaiting()` from its message handler when, and only when,
  an app window sends `WB_UPDATE_ACTIVATE` with `userConfirmed: true`
  after the operator confirmed Settings → **Update Now**, and the worker
  itself verifies that this window is the only open window of the app in
  its scope. No `clients.claim()`, no skipWaiting in install/activate/
  fetch, no automatic reload (the requesting page reloads itself once).
- **Safeguards:** confirmation with explicit session-data-loss warning,
  refusal while upload processing, cleaning, or List DT update/save/sync
  is in flight, worker-level other-window refusal (controlled
  and uncontrolled windows); bounded timeouts with visible failure and
  retry or close/reopen guidance; precache bypasses the HTTP cache.
- **OBS-1:** upload tracking spans selection or drop through acceptance
  or rejection. Cleaning starts under its own tracker before the upload
  tracker clears. The Supervisor approved the correction.
- **Residual risks:** the unexplained crossing-navigation failure remains
  unresolved and conditionally accepted as an availability risk. The
  observed Chromium activation delay of about five minutes remains a
  known limitation. See the
  [risk register](OFFLINE_RISK_REGISTER.md#v132-residual-risks).
- **Revision isolation (REVISE pass, after the Supervisor reproduced
  mixing in the first submission):** every navigation persists "page id →
  revision cache" (lifecycle metadata only) before returning `index.html`;
  each page's app-shell files come only from that recorded revision —
  across worker restarts, for pages that existed at activation (possibly
  for a long time if not reloaded), and for a navigation crossing
  activation; a missing cache/asset is a network error, never another
  revision; caches are deleted only when no open/just-created page needs
  them and no install is pending; activation fails closed when the
  requester's revision is untracked or its cache is missing. REVISE 2: a
  navigation whose page cannot be bound (no page id, failed/unverified
  record write) gets a static recovery page instead of the app, and files
  requested by a page without a usable record fail — unknown is never
  treated as the current revision. See
  `docs/OFFLINE_RISK_REGISTER.md` R-07/R-11/R-12/R-19/R-20/R-21 and
  `docs/OFFLINE_TEST_PLAN.md` "v1.3.2 scenarios" (historical first
  submission) and "v1.3.2 REVISE pass".
- **Protected behavior (§6):** unchanged. Cleaning, profile detection,
  normalization, output schema/formatting, contractor matching,
  validation/readiness, and exception workflows were not modified.
  `js/core/cleaning-orchestrator.js` and `js/core/list-dt-manager.js`
  received only behavior-neutral wrappers that register in-flight
  operations (original bodies untouched; parity suites unchanged and
  passing). The List DT endpoint URL is unchanged.
- **New runtime modules** (all in `APP_SHELL_URLS`):
  `js/core/app-update.js`, `js/core/operation-activity.js`,
  `js/ui/app-update-panel.js`. `CACHE_REVISION` regenerated with the
  existing deterministic helper.

## 9. OFFLINE-1 permitted difference and baseline chain

The Contractor value for a row whose DT ID was "Unmatched" at baseline
`5c6482b` (bundled List DT was `[]`) **may legitimately change** to a
resolved contractor name once OFFLINE-1 ships a real bundled List DT
snapshot that resolves that same DT ID — and unmatched-DT counts /
Contractor-derived summaries may change consistently with that same
improvement. Contractor is part of the TSV output, so this difference
does show up in copied TSV text for the affected cell only; it is not an
exception to TSV structure, column order, or formatting, which remain
identical. This is the one and only difference *authorized* to appear
anywhere in this workstream, and it is authorized only by OFFLINE-1 — no
other phase introduces a new Contractor difference. No other field, no
row-count, no tonnage, no grouping, and no other TSV/formatting
difference is permitted, in any phase, without being treated as a
regression. "No other validation outcome" here means the raw validation
counts computed by `js/core/validation-engine.js` (duplicate NO.NOTA,
missing Source/Grade, weight integrity, low-net, PILE ID/Source conflict,
lost rows, etc.) — a group's readiness/copy-gating status
(`js/core/readiness.js`, unmodified) improving *as the direct,
deterministic result of* the same permitted unmatched-DT-count drop is a
narrow, explicitly authorized exception (Supervisor readiness decision;
see `docs/OFFLINE_TEST_PLAN.md` "Readiness/copy-gating: a permitted
direct effect of the Contractor difference"), not a second uncontrolled
exception — a readiness change for any other reason is still a
regression.

**Baseline chain:** the OFFLINE REGRESSION GATE (after OFFLINE-1)
compares directly against `5c6482b`, with this Contractor difference as
the sole exception. Once that gate passes, its approved result —
including the resolved Contractor values — is captured and retained as
the primary comparison baseline for the PWA OFFLINE REGRESSION GATE
(after OFFLINE-2), superseding a direct `5c6482b` comparison for that
gate. This is why the approved OFFLINE-1 Contractor state legitimately
persists unchanged through OFFLINE-2: OFFLINE-2 is not introducing a
*new* Contractor difference, it is inheriting an already-approved one.
OFFLINE-2 itself introduces **zero new differences of any kind,
Contractor included** — its Contractor values must be byte-identical to
the approved OFFLINE-1 state, and all protected non-Contractor behavior
(§6) must remain traceable to `5c6482b` (true by construction, since the
OFFLINE-1 approved state already matches `5c6482b` on every
non-Contractor field). See `docs/OFFLINE_TEST_PLAN.md` ("Exact-parity
requirement") for the full rule.

## 10. Validation gates

Four gates exist in this roadmap:

1. **V2-0 GATE** — documentation consistency (this phase). **PASS.**
2. **V2-1 GATE** — version display correctness. **PASS.**
3. **OFFLINE REGRESSION GATE** — HYNC/SLNC/ESG exact parity after
   OFFLINE-1 against baseline `5c6482b`, with the one permitted Contractor
   difference (§9) (see `docs/OFFLINE_TEST_PLAN.md`). **PASS.**
4. **PWA OFFLINE REGRESSION GATE** — HYNC/SLNC/ESG exact parity after
   OFFLINE-2 against the approved OFFLINE-1 gate state (§9), plus PWA
   lifecycle correctness (see `docs/OFFLINE_TEST_PLAN.md`). **PASS** —
   automated regression (`tests/offline2-baseline-parity.test.mjs` 12/12,
   `tests/offline2-service-worker.test.mjs` 26/26) and genuine manual
   browser PWA validation (Supervisor/user) both passed.

A gate is a hard stop: the next phase does not begin until its
predecessor's gate has a recorded PASS.

## 11. Rollback principles

- Each phase is implemented as its own commit series, so a phase can be
  reverted independently without unwinding an earlier, already-gated
  phase.
- OFFLINE-2's service worker must never be the only path to a working
  app: if the service worker or its cache is corrupted/stale, a hard
  reload against the network must still produce a correct, current
  application (no permanent offline lock-in from a bad cache).
- Rolling back OFFLINE-2 (removing/disabling the service worker) must not
  require also rolling back OFFLINE-1 (the bundled List DT snapshot is
  independent of PWA caching).
- The existing legacy Excel/Power Query/Macro workflow (referenced in
  `docs/RELEASE_CHECKLIST.md` §8) remains the operational fallback
  throughout this workstream, unchanged.

## 12. Definition of V2 completion [REACHED]

The V2 — Offline & PWA Readiness workstream is complete when:

- OFFLINE-1 has shipped a real bundled List DT snapshot and passed the
  OFFLINE REGRESSION GATE. **Done.**
- OFFLINE-2 has shipped manifest + service worker and passed the PWA
  OFFLINE REGRESSION GATE. **Done.**
- HYNC/SLNC/ESG exact parity is confirmed at both gates. **Confirmed** —
  automated (`tests/offline1-baseline-parity.test.mjs`,
  `tests/offline2-baseline-parity.test.mjs`) and manual browser
  validation (Supervisor/user).
- No protected operational behavior (§6) changed as a side effect.
  **Confirmed** — every protected path (`js/profiles/**`,
  `js/core/cleaning-orchestrator.js`, `js/core/validation-engine.js`,
  `js/core/readiness.js`, `js/core/output-formatter.js`,
  `js/core/list-dt-manager.js`, `config/app-config.json`,
  `config/shift-rules.json`, `data/default-list-dt.json`) has zero diff
  against baseline across both phases.
- Documentation (this roadmap, versioning policy, test plan, risk
  register) reflects the actually-shipped behavior, not aspirational
  behavior. **Done** — this update.

**All five conditions are met. V2 — Offline & PWA Readiness is COMPLETE**
as a workstream. This does not itself assign a new application version or
Git tag — see §"V2 OFFLINE & PWA COMPLETE" above and
`docs/VERSIONING_POLICY.md`.

Completion of this workstream does **not** by itself define or require a
new application version or git tag — see `docs/VERSIONING_POLICY.md`.

## 13. Windows portable packaging (FUTURE-ONLY, OUT OF SCOPE)

Windows portable packaging (e.g. wrapping the static app for offline
desktop distribution outside a browser) is explicitly **out of scope**
for the current V2 workstream implementation. It appears in this roadmap
only as an optional, later, separately-scoped item that follows *after*
"V2 OFFLINE & PWA COMPLETE." No design, dependency, or implementation
decision for it is made, implied, or reserved by this document. Listing
it here does not authorize starting it.
