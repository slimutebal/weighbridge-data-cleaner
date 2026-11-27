# Offline & PWA Risk Register

**Document status:** OFFLINE-1 PASS. OFFLINE-2 PASS. PWA OFFLINE
REGRESSION GATE: PASS. R-01/R-02/R-03/R-18 (OFFLINE-1) and R-05 through
R-13 (OFFLINE-2) mitigations described below are implemented at the
code/structural level and have been confirmed by genuine manual browser
validation (Supervisor/user) — each row's "Validation / detection" column
records both.
**Baseline commit:** `5c6482b`. **OFFLINE-2 baseline commit:** `c2e1f93`.
**v1.3.2 Supervisor Validation Gate: PASS.** The user-controlled update
feature was introduced at `5fbe027`, built on `7dbd4b7`. The final
v1.3.2 baseline `1f6ce65` includes the Supervisor-approved OBS-1 upload
protection. The Supervisor reported PASS for
MV-01 through MV-11. The
[final validation record](OFFLINE_TEST_PLAN.md#v132-final-stabilization)
records the gate. The OFFLINE-2 PASS entries describe the original
OFFLINE-2 gate.

This register tracks risks from the V2 — Offline & PWA Readiness
workstream (`docs/OFFLINE_V2_ROADMAP.md`), now **COMPLETE**. OFFLINE-2
risks (R-05 through R-13, and the OFFLINE-2-only aspects of R-08/R-09)
have their code-level mitigation implemented in `service-worker.js`,
verified by `tests/offline2-service-worker.test.mjs`, and confirmed by
genuine-browser validation during the PWA OFFLINE REGRESSION GATE. The
v1.4.1 gate and remaining limitations are recorded below.

| Risk ID | Risk | Cause | Impact | Likelihood | Severity | Mitigation | Validation / detection | Phase |
|---|---|---|---|---|---|---|---|---|
| R-01 | Empty bundled List DT | `data/default-list-dt.json` shipped as `[]` before OFFLINE-1 | Every contractor showed "Unmatched" when no cache existed (pre-OFFLINE-1 MVP limitation) | N/A (resolved) | Medium | **Implemented:** `data/default-list-dt.json` now ships a real 724-record snapshot (see "OFFLINE-1 bundled List DT snapshot record" below) | `tests/offline1-list-dt.test.mjs` (bundled snapshot integrity, bundled fallback); Scenario B/F in `docs/OFFLINE_TEST_PLAN.md` (not run — no browser tooling available in this Builder environment) | OFFLINE-1 |
| R-02 | Stale List DT cache | `localStorage` cache from an old **Update List DT** run is never expired/versioned | Contractor mapping silently drifts from the Google Sheet source of truth over time | Medium | Medium | Still out of scope for OFFLINE-1/-2 to fully solve; documented as a known, accepted limitation; a cache-age indicator remains a candidate for a later, separately-scoped phase | Manual comparison of cached vs. current Sheet during pilot use | OFFLINE-1 (documented, not fixed) |
| R-03 | Browser localStorage cleared | User clears site data, uses private browsing, or storage is disabled | Loses List DT cache and pending-sync queue; falls back to bundled snapshot | Low–Medium | Low (post-OFFLINE-1, since bundled snapshot is real data) | **Implemented:** OFFLINE-1's real bundled snapshot is the mitigation; graceful fallback (no crash, no fatal error) verified by `tests/offline1-list-dt.test.mjs` scenario C | Scenario E in `docs/OFFLINE_TEST_PLAN.md` (not run — no browser tooling available in this Builder environment) | OFFLINE-1 |
| R-04 | Different localhost origins using different storage | Live Server / different ports / `file://` vs `http://` each have separate `localStorage` and Cache Storage per browser origin rules | Cache/pending-sync state silently "disappears" when the app is opened from a different origin/port than before | Medium (dev/test environments especially) | Medium | Document the origin-stability requirement for testers; standardize on one fixed local origin/port during OFFLINE testing | Explicitly recorded in test evidence (origin URL used) per `docs/OFFLINE_TEST_PLAN.md` | OFFLINE-1, OFFLINE-2 |
| R-05 | Service worker stale JavaScript | A new deploy's service worker cache serves old `.js` files after update | Operators run outdated cleaning logic without knowing it | Medium | High | **Implemented:** atomic, uniquely-named `CACHE_PREFIX`+`CACHE_REVISION` cache per app-shell revision; no `self.skipWaiting()`/forced `clients.claim()` (no auto-takeover mid-session); `CACHE_REVISION` is a deterministic fingerprint tied to the actual file contents (`tests/helpers/cache-revision.mjs`), so a stale `.js` file with an unbumped revision fails `tests/offline2-service-worker.test.mjs` automatically | Stale-cache-prevention and new-version-activation scenarios in `docs/OFFLINE_TEST_PLAN.md` (browser-level: PASS — Supervisor/user manual validation); cache-revision integrity: `tests/offline2-service-worker.test.mjs` (26/26 PASS) | OFFLINE-2 |
| R-06 | Service worker stale config | `config/app-config.json` or `config/shift-rules.json` served from an old cached version | Wrong `listDtEndpoint`, weight-integrity tolerances, or shift rules applied silently | Medium | High | **Implemented:** both config files are entries in `service-worker.js`'s `APP_SHELL_URLS`, included in the same atomic versioned precache/`CACHE_REVISION` fingerprint as JS/CSS — never cached independently or with a different lifetime | Old-cache-cleanup and new-version-activation scenarios (browser-level: PASS — Supervisor/user manual validation); coverage check: `tests/offline2-service-worker.test.mjs` "B. app-shell coverage" | OFFLINE-2 |
| R-07 | Mixed application versions | Partial cache update, failed activation, or a bug in the update lifecycle leaves `main.js`, `cleaner.js`, and `app-config.json` from different deployed versions active simultaneously | **Critical** — cleaning logic and config can silently diverge (e.g. new validation rule running against old tolerance config), producing incorrect results with no visible error | Low–Medium | **Critical** | **Implemented:** a single atomic `CACHE_PREFIX`+`CACHE_REVISION` cache-name identifier covers the entire application shell as one unit; no per-file cache versioning exists anywhere in `service-worker.js`; `install()` uses `cache.addAll()` (all-or-nothing — a failed precache never activates), and the fetch handler answers only from that one current-revision cache, never a mix. **v1.3.2 additions:** install precaches with `cache: "reload"` requests so a static host's HTTP cache (e.g. `max-age=600`) can never place a previous deployment's file inside the new revision's cache (R-20); per-page revision isolation (R-21, v1.3.2 REVISE): every page is answered only from the revision cache recorded for it at its own navigation, persisted in lifecycle metadata, so it survives worker restarts and covers pages created while an activation happens; a missing cache/asset is a network error, never another revision. (The first v1.3.2 submission's in-memory "affinity" did NOT guarantee this — Supervisor reproduced mixing after a worker restart, with several previous caches, and for a navigation crossing activation; superseded.) | Explicit check as part of the PWA OFFLINE REGRESSION GATE (browser-level: PASS — Supervisor/user manual validation); structural guarantee verified by `tests/offline2-service-worker.test.mjs` "D. update safety" and "E. cache revision integrity" | OFFLINE-2 |
| R-08 | `app-config.json` unavailable offline | Fetch fails before OFFLINE-2's service worker precache exists, or precache omits it | `loadAppConfig()` already falls back to `{}` (per `js/core/app-settings.js`) — but a `{}` fallback silently disables `listDtEndpoint`, weight-integrity, and low-net-weight config, changing validation behavior without any visible warning | Low post-OFFLINE-2 (precached); Medium pre-OFFLINE-2 if used offline before OFFLINE-1/2 land | High | **Implemented:** `config/app-config.json` is included in `APP_SHELL_URLS` and precached atomically | Scenario checks in `docs/OFFLINE_TEST_PLAN.md` (browser-level: PASS — Supervisor/user manual validation); coverage check: `tests/offline2-service-worker.test.mjs` "B. app-shell coverage" (R-08/R-09 assertion) | OFFLINE-1 (documented risk), OFFLINE-2 (mitigated) |
| R-09 | `shift-rules.json` (`config/shift-rules.json`) unavailable offline | `js/core/shift-classifier.js`'s `loadShiftRules()` does a bare `fetch("./config/shift-rules.json")` with no `try/catch` and no fallback value; `js/core/cleaning-orchestrator.js`'s `runCleaning()` awaits it via `Promise.all([loadShiftRules(), ...])` alongside List DT and app config loading | **Not informational-only** — a genuine fetch failure (offline with no cache of this file, or the file missing/blocked) throws inside `loadShiftRules()`, which rejects the `Promise.all()`, which rejects `runCleaning()` itself. Cleaning does not silently degrade to reduced shift-audit information; it can fail to run at all, blocking every profile for that run | Low post-OFFLINE-2 (precached); Medium pre-OFFLINE-2 if the app is used offline before OFFLINE-1/2 land | **High** | **Implemented:** `config/shift-rules.json` is included in `APP_SHELL_URLS`, precached in the same atomic, versioned application-shell cache as the JS/config assets described for R-06, so the fetch always succeeds offline post-OFFLINE-2 | Explicit offline boot/cleaning test proving shift rules are available and cleaning completes successfully, fully offline (browser-level: PASS — Supervisor/user manual validation); coverage check + full-pipeline non-regression: `tests/offline2-service-worker.test.mjs` + `tests/offline2-baseline-parity.test.mjs` (12/12 PASS, proves `runCleaning()` still completes with identical output) | OFFLINE-2 |
| R-10 | Accidental caching of the Google Apps Script endpoint | A broad service-worker fetch-handler (e.g. catch-all `fetch` interception) unintentionally caches or intercepts `listDtEndpoint` requests | Update List DT / Sync Pending DT could return a stale cached response instead of hitting the network, silently faking success/failure or serving stale contractor data | Medium (easy mistake in a naive service-worker implementation) | High | **Implemented:** the fetch handler returns immediately (no `respondWith`) for any request whose origin differs from `self.location.origin`, before any cache lookup — cross-origin requests, including the Google Apps Script endpoint, are never intercepted, never cached, and go straight to the real network exactly as without a service worker | Explicit test: confirm a Sync Pending DT request appears in the Network tab as a real network request with the service worker active (browser-level: PASS — Supervisor/user manual validation); code-level: `tests/offline2-service-worker.test.mjs` "C. exclusions" asserts the endpoint URL never appears in `APP_SHELL_URLS` or `service-worker.js`'s own source, and asserts the cross-origin bail-out exists | OFFLINE-2 |
| R-11 | Service-worker update during active operational work | A new version activates mid-session while an operator has files uploaded/results on screen | Operator's in-progress session could be disrupted, or a partially-updated app state could produce inconsistent behavior | Medium | High | **Implemented:** no `self.skipWaiting()`/forced `clients.claim()` anywhere in `service-worker.js` — a new worker precaches into its own new cache and then waits for the browser's default lifecycle (activates only once no page is still controlled by the previous worker); update takes effect on the next full load/reopen, never mid-session. **v1.3.2 narrow, user-confirmed exception (see R-19):** a waiting worker calls `self.skipWaiting()` only from its message handler, only for an explicit `WB_UPDATE_ACTIVATE` request with `userConfirmed: true` sent after the operator confirmed **Update Now** (with a data-loss warning) in Settings, only while no upload processing, cleaning, or List DT operation is in flight (checked in the page before the confirmation and again immediately before the request), and only if the worker itself finds no other open window of the app (controlled or uncontrolled). Still no `clients.claim()`, no skipWaiting in install/activate/fetch, and no automatic reload — the requesting page reloads itself once after activation | Update-during-active-work is an explicit OFFLINE-2 scenario in `docs/OFFLINE_TEST_PLAN.md` (browser-level: PASS — Supervisor/user manual validation); structural absence of both APIs verified by `tests/offline2-service-worker.test.mjs` "D. update safety" | OFFLINE-2 |
| R-12 | Cache invalidation failure | Old versioned cache is not deleted correctly on activation (e.g. an exception during cleanup) | Cache Storage grows unbounded; possible resource exhaustion; possible fallback to an old cache on a future failure | Low–Medium | Medium | **Implemented:** the `activate` handler enumerates all cache names, filters to those starting with `CACHE_PREFIX` and not equal to the current `CACHE_NAME`, and deletes each via `caches.delete()` inside `event.waitUntil()` (so activation itself doesn't complete until cleanup settles). **v1.3.2 (REVISE):** cleanup is `reconcileRevisionCaches()` (on activation and, throttled, on fetch/navigation — so it also runs after a worker restart). A revision cache is kept while any open page is recorded against it, or a page record is younger than 5 min (a page still being created); caches no record points at (empty failed installs, untracked old revisions) are removed only at activation; nothing is deleted while another worker is installing or waiting, and only the active worker deletes. Consequence: a previous revision's cache (~one app shell) can remain for as long as an old window stays open | Old-cache-cleanup scenario in `docs/OFFLINE_TEST_PLAN.md` (browser-level: PASS — Supervisor/user manual validation); prefix-scoping verified by `tests/offline2-service-worker.test.mjs` "D. update safety" | OFFLINE-2 |
| R-13 | Source Excel data accidentally persisted | A naive implementation caches all same-origin responses/requests indiscriminately, or an in-app blob URL/object gets swept into Cache Storage | Uploaded source Excel data or cleaning results (potentially sensitive operational data) persist on disk beyond the current session, contrary to the app's current in-memory-only handling | Low if scoped correctly; **must be actively prevented, not assumed away** | High | **Implemented:** `service-worker.js`'s fetch handler only ever calls `event.respondWith()` for a navigation request or a request whose URL exactly matches the fixed `APP_SHELL_ABSOLUTE_URLS` allowlist — every other same-origin GET request is left completely unintercepted; the only `cache.addAll()`/write call in the entire file is inside `install()` against that same fixed list. Uploaded files are read via FileReader/`arrayBuffer()` in-memory and never go through `fetch()`, so they cannot reach this cache by construction | Explicit OFFLINE-2 gate check: inspect Cache Storage contents after a full upload+clean+copy cycle (browser-level: PASS — Supervisor/user manual validation); code-level: `tests/offline2-service-worker.test.mjs` "C. exclusions" confirms no broad cache-on-every-request path exists | OFFLINE-2 |
| R-14 | Regression in HYNC | Any OFFLINE-1/OFFLINE-2 change unintentionally touches shared code paths (List DT join, config loading) used by the HYNC cleaner | Silent HYNC output change | Low (if scope is respected) | Critical if it occurs | Strict architecture boundary (`docs/OFFLINE_V2_ROADMAP.md` §5–6); exact-parity regression testing before every gate | **OFFLINE-1: NONE found.** `tests/offline1-baseline-parity.test.mjs` — HYNC group `samples/hync/16-05-2026 PAGI B.xlsx`: 337 rows, 14,421.19 t tonnage, all non-Contractor fields, TSV structure/order, and every validation count other than unmatchedDtCount byte-identical to the retained `5c6482b` baseline; zero production JS changed. **OFFLINE-2: NONE found.** `tests/offline2-baseline-parity.test.mjs` — same HYNC group: 337 rows, 14,421.19 t, byte-identical output including Contractor and readiness against `tests/fixtures/offline2-baseline-c2e1f93.json`; zero production JS changed; confirmed in-browser fully offline | OFFLINE-1, OFFLINE-2 |
| R-15 | Regression in SLNC | Same class of risk as R-14, for SLNC | Silent SLNC output change | Low (if scope is respected) | Critical if it occurs | Same as R-14 | **OFFLINE-1: NONE found.** SLNC group `samples/slnc/16-05-2026 PAGI B SLNC.xlsx`: 109 rows, 4,776.33 t tonnage, exact parity except Contractor resolutions. **OFFLINE-2: NONE found.** Same group: 109 rows, 4,776.33 t, byte-identical including Contractor; confirmed in-browser fully offline | OFFLINE-1, OFFLINE-2 |
| R-16 | Regression in ESG | Same class of risk as R-14, for ESG | Silent ESG output change | Low (if scope is respected) | Critical if it occurs | Same as R-14 | **OFFLINE-1: NONE found.** ESG group `samples/esg/(Data Timbangan Ore 16 Mei  2026) DAY SHIFT.xlsx`: 224 rows, 10,547.46 t tonnage, exact parity except Contractor resolutions. **OFFLINE-2: NONE found.** Same group: 224 rows, 10,547.46 t, byte-identical including Contractor; confirmed in-browser fully offline | OFFLINE-1, OFFLINE-2 |
| R-17 | False offline success caused only by browser HTTP cache | Tester assumes "app worked with network idle" proves offline capability, without verifying network was actually disabled | Either the OFFLINE REGRESSION GATE (OFFLINE-1) or the PWA OFFLINE REGRESSION GATE (OFFLINE-2) could pass on a false positive, later failing for real users on a genuinely disconnected/cold-offline load | Medium (easy testing mistake) | High (undermines the entire gate's validity) | Every offline test scenario requires a *verified* disabled-network condition appropriate to its phase — for OFFLINE-1, external network/WAN and the Google endpoint verified unreachable while the local HTTP origin is confirmed still reachable; for OFFLINE-2, full request-layer isolation (DevTools Offline throttling or OS-level disconnect, confirmed in the Network tab) — never just "didn't touch the network" | Explicitly called out in `docs/OFFLINE_TEST_PLAN.md`; evidence must include a screenshot/log of the verified offline state | OFFLINE-1, OFFLINE-2 |
| R-18 | Bundled List DT snapshot becoming operationally stale | OFFLINE-1's real snapshot is a point-in-time export; contractor list changes over time via Google Sheet, and the bundled file is not automatically regenerated | Over time, the "offline fallback" quality degrades back toward R-01's symptoms even though the file is no longer literally empty | Medium (ongoing, not a one-time event) | Medium | **Implemented (OFFLINE-1):** documented point-in-time snapshot with a defined manual refresh process — see "OFFLINE-1 bundled List DT snapshot record" below | Periodic manual comparison against the live Google Sheet; tracked as an operational task, not an automated check | OFFLINE-1 |
| R-19 | User-confirmed update activation interrupts or mixes another session (v1.3.2) | Settings → **Update Now** activates a waiting worker via `skipWaiting()` while the app may be open in other tabs/installed windows, or while upload processing, cleaning, or List DT work is running in this window | Another window could be switched to new assets mid-session; in-flight upload processing, cleaning, or List DT save/sync could be cut off by the reload; operator loses session work unexpectedly | Low | High | **Implemented (v1.3.2):** (1) confirmation dialog states the reload, that uploaded files / cleaning results / session approvals are lost, to copy/save output first, and what persists (local List DT, pending sync, preferences); default focus on Cancel; Cancel/Escape changes nothing. (2) In-flight work is read from `js/core/operation-activity.js`, which wraps the real entry points (`runCleaning`, `refreshFromEndpointInBackground`, `upsertLocalDtMappings`, `syncDtMappingsToGoogleSheet`, plus the multi-step DT-correction save and List DT button flows). OBS-1 adds upload batch tracking from selection or drop through acceptance or rejection, including the handoff to cleaning. Activity is checked before and after worker preflight and immediately before confirmed activation. (3) The **waiting worker itself** refuses activation unless the requesting window is the only window of the app in its scope (`clients.matchAll({type: "window", includeUncontrolled: true})`), and refuses requests without `userConfirmed: true`, from non-window/out-of-scope sources, or when it is not the waiting worker; duplicate requests never call `skipWaiting()` twice. (4) All waits are bounded (check 30 s, worker messages 5 s, activation 20 s) and end in a visible state with a retry or close/reopen path; a late activation after a timeout is surfaced as "Reload to Finish Update" (confirmed), never an automatic reload. (5) **Windows that exist at, or appear during, activation** — the requester until it reloads (indefinitely if its reload is deferred, fails, or the user ignores it), and any window whose navigation was being answered by the previous worker when the update was applied — keep running the previous revision, served only from its own recorded revision cache (R-21), for as long as they stay open; they show a notice to save output and reload and are never reloaded automatically. (The first v1.3.2 submission described this exposure as "sub-second" and covered it only in worker memory; that was incorrect and is superseded by R-21.) (6) Fail closed: the worker refuses activation unless the requester's revision is recorded, its revision cache exists, and lifecycle metadata is writable; the waiting update then stays waiting and the UI says to close all windows and reopen. (7) The worker replies "accepted" without awaiting `skipWaiting()`: Chromium holds the activation while the previous worker is still serving a newly created page (observed ≈300 s) — the page reports the bounded timeout, never reloads by itself, and offers a confirmed **Reload to Finish Update** when activation does happen. | `tests/app-update-service-worker.test.mjs` (real worker in `node:vm`: guard, confirmation, duplicates, cleanup scope), `tests/app-update-controller.test.mjs` (busy gating, cancel, timeouts, replaced worker, no auto-reload), `tests/operation-activity.test.mjs`; `tests/app-update-revision-isolation.test.mjs`; Builder local Chromium runs (see `docs/OFFLINE_TEST_PLAN.md` "v1.3.2" and "v1.3.2 REVISE"), including a navigation deliberately held across a confirmed activation and a real worker stop/restart. OBS-1 is implemented and Supervisor-approved. New automated coverage: 13/13 PASS; Builder OBS-1 browser validation: PASS; Supervisor gate: PASS (reported MV-01 through MV-11) | v1.3.2 |
| R-20 | New revision precached from stale HTTP-cached files (v1.3.2 finding) | `cache.addAll()` with the default request cache mode can be satisfied from the browser HTTP cache; static hosts such as GitHub Pages send `Cache-Control: max-age=600` | A new revision's cache could contain an old deployment's file under the new revision name — a mixed-version shell (R-07) that would then be served offline | Low–Medium | Critical if it occurs | **Implemented (v1.3.2):** install uses `cache.addAll(APP_SHELL_URLS.map((url) => new Request(url, { cache: "reload" })))`, bypassing the HTTP cache for every precached file; the service-worker script itself is already revalidated by the browser on update checks | `tests/app-update-service-worker.test.mjs` (every precache request has `cache: "reload"`), `tests/offline2-service-worker.test.mjs` install assertion; Builder local Chromium run served all files with `max-age=600` and observed no mixed assets | v1.3.2 |
| R-21 | Page served a different revision's assets after activation (v1.3.2 REVISE — Supervisor-reproduced) | (a) revision affinity held only in worker memory and lost on normal worker termination/restart; (b) the previous revision inferred from the number of existing caches, so an extra old or empty failed-install cache led to deleting a cache an open page needed; (c) a navigation answered by the previous worker whose document appeared after activation was not tracked | An open page silently combines files from two deployments (critical, see R-07) or loses its revision cache | Low–Medium (restart is routine) | Critical | **Implemented (REVISE):** each navigation persists `resultingClientId → revision cache name` (plus a timestamp, nothing else) in `weighbridge-cleaner-lifecycle-v1` **before** returning `index.html`; every app-shell subresource is answered from the cache recorded for `event.clientId`, read from that persisted record (memoized only after a positive read); a page's revision is never inferred from cache names; a missing recorded cache or asset yields `Response.error()` — never another revision, never the network; cleanup keeps every cache recorded for an open page or a <5-min-old record, removes never-recorded caches only at activation, defers all deletion while an install is pending, and lets only the active worker delete; activation refused (fail closed) for an untracked requester, a missing requester revision cache, or unwritable metadata. **REVISE 2 (unbound navigations — Supervisor-reproduced):** the REVISE text previously listed here — that untracked pages "are served the active revision and can never coexist with a confirmed activation", and that a page whose record write failed "is treated as the active revision" — was **wrong**: the Supervisor reproduced a crossing navigation whose record write failed receiving A's `index.html` and then B's `main.js` (refusing activation for an untracked *requester* does not protect a *different* untracked page crossing an already accepted activation; a successful storage probe does not guarantee later writes). Now: the app document is served only after the page's record is written **and read back**; with no `resultingClientId`, or a failed/unverified write, the navigation gets a static, script-free recovery page (HTTP 503, `no-store`, English/Indonesian guidance: close all app windows and reopen; Ctrl+Shift+R while online; use current Chrome/Edge in a normal window) that loads no other file; any page-requested shell file whose record is absent, malformed, or unreadable is `Response.error()` — never the active revision by assumption, never the network; only manifest/icons may be served without a requesting page. **Residual:** in a browser that does not report `resultingClientId`, or while site storage cannot be written, the app does not start in service-worker-controlled windows (recovery page; Ctrl+Shift+R works only online); a page restored from the back/forward cache after its record was pruned (>5 min closed) can fail to load further files until reloaded (fails closed, not mixed); an old window can keep the previous revision's cache alive indefinitely | `tests/app-update-revision-isolation.test.mjs` (23 cases. REVISE: 14 cases, 12 failed against the first submission's worker. REVISE 2: R15 exact Supervisor reproduction and R16–R20 failed against the REVISE worker; R21/R22 (first install/offline reload, 1.3.1 migration) passed before and after; R19 corrected and R23 added after the fix and proven by mutation. All 23 pass now — restart without re-firing install/activate, OLD+A+empty failed-install+populated stale caches, held crossing navigation, grace period, requester never reloading across restarts, chained updates, fail-closed cases, metadata minimality); 8 targeted mutations all detected; Builder Chromium runs: crossing navigation held 4 s across a UI-confirmed activation, real `ServiceWorker.stopAllWorkers` restarts, extra empty + stale caches; REVISE 2: injected record-write failure on a crossing navigation (see `docs/OFFLINE_TEST_PLAN.md` "v1.3.2 REVISE 2"); Supervisor gate: PASS (reported MV-01 through MV-11). See the residual availability risk below | v1.3.2 |

## v1.3.2 residual risks

- **Crossing-navigation availability (R-21) — unresolved and
  conditionally accepted for v1.3.2.** One historical Builder run failed
  to render a window navigating during activation. The available evidence
  showed failed requests and no evidence of mixed revision assets. The
  failure did not recur in five further attempts and its cause remains
  unknown.
- **Activation delay (R-19) — known limitation.** Chromium held an
  accepted activation for about five minutes while a previous-revision
  window was loading. The app reports its own activation timeout and
  offers **Reload to Finish Update** if the worker activates later.
  Reload still requires confirmation.

## v1.4.1 gate and remaining limitations

The Final Supervisor Gate passed for application `1.4.1` based on
`1f6ce65`, app-shell revision `58c1a059088cb27b`. DI-01 through DI-07 are
implemented and Supervisor-approved. The operator confirmed manual Supervisor
validation passed. See the
[final validation record](OFFLINE_TEST_PLAN.md#v141-final-supervisor-gate).

- The R-21 crossing-navigation availability issue remains unresolved.
  The R-19 Chromium activation-delay limitation remains recorded above.
- The v1.4.1 Builder browser record covers local Edge online and after a
  service-worker-controlled offline reload. Installed PWA windows, the live
  List DT endpoint, deployed HTTPS, and other browser engines remain outside
  that Builder verification. The operator supplied the overall manual result.
- Reconciliation covers the first worksheet of each workbook. Report
  structure recognition is limited to the documented layouts. Ambiguous
  source rows or incomplete coverage can block copying until resolved.
  [Cleaning logic specification](CLEANING_LOGIC_SPEC.md#22-data-integrity-v141-d014)

## Critical/high-severity risks requiring explicit gate sign-off

The following are classified **Critical** or **High** and required an
explicit, recorded PASS before their respective gate closed — a passing
regression test suite alone was not treated as sufficient sign-off for
these. **All are now signed off PASS** as part of the PWA OFFLINE
REGRESSION GATE:

- **R-07 — Mixed application versions (Critical). PASS.** Forbidden state
  example: `main.js` = new version, `cleaner.js` = old version,
  `app-config.json` = old version, all served simultaneously. The
  OFFLINE-2 service-worker design makes this state structurally
  impossible (single atomic versioned cache unit), not merely unlikely —
  confirmed both structurally (`tests/offline2-service-worker.test.mjs`)
  and by the manual Revision A → B update-lifecycle browser test (no
  mixed-version behavior observed).
- **R-09 — `shift-rules.json` unavailable offline (High). PASS.** Not
  merely informational: an unhandled `loadShiftRules()` fetch failure
  rejects `runCleaning()` via `Promise.all()`, so cleaning itself can fail
  to run offline unless `config/shift-rules.json` is precached. An
  explicit offline boot/cleaning test proved successful completion (not
  just an absence of console errors) — confirmed in the browser
  (HYNC/SLNC/ESG offline runs all completed) and by
  `tests/offline2-baseline-parity.test.mjs`.
- **R-14 / R-15 / R-16 — HYNC/SLNC/ESG regressions (Critical). PASS.** Any
  confirmed regression in any of the three profiles blocks the
  corresponding gate outright, regardless of how minor it appears. None
  found at either the OFFLINE-1 or OFFLINE-2 gate — see the table rows
  below for both gates' evidence.

## OFFLINE-1 bundled List DT snapshot record (R-18)

`data/default-list-dt.json` was regenerated from a one-time development
acquisition against the authoritative endpoint (`config/app-config.json`
→ `listDtEndpoint`). This record is the R-18 refresh/provenance
documentation required at OFFLINE-1 implementation time.

- **Source:** the configured Google Apps Script List DT endpoint (the
  same endpoint **Update List DT** uses; no second endpoint was
  hardcoded anywhere in application code).
- **Acquisition timestamp:** `2026-08-29T05:37:40Z` (UTC, ISO-8601).
- **Raw records fetched:** 738.
- **Invalid/skipped records:** 0.
- **Normalized unique DT count (records written):** 724.
- **Normalized harmless duplicates (same DT + same contractor,
  deduplicated):** 14.
- **Normalized contractor conflicts found:** 0 (none — if any had been
  found, the snapshot generation would have stopped rather than silently
  picking a contractor; see the canonicalization method below).
- **Canonicalization method:** each raw record's `dt_id` was matched via
  the existing `normalizeDtId()` (punctuation-free join key) and
  displayed via the existing `toCanonicalDtId()` (canonical master
  format, e.g. `SCM-HLG 958`) from `js/core/normalizers.js` — no new
  normalizer logic was introduced. Records are sorted by `dt_id`
  ascending for deterministic diffs, contain only `dt_id`/`contractor`
  fields, and carry no endpoint URL, timestamp, or provenance metadata
  inside the runtime file itself (this document is the provenance
  record, not the runtime file).
- **Checksum (SHA-256) of `data/default-list-dt.json` after
  generation:**
  `81da72f1c4eb43589204decf4322d391fc1641fef2b6cc3f5aac3360a7e582e9`

**Refresh rule:** the bundled file is a point-in-time fallback, not a
live sync. It must be manually refreshed periodically (recommended:
whenever the Google Sheet contractor list is known to have changed
materially, or at a routine operational review cadence chosen by the
Supervisor/operator — no automated schedule is implemented). To refresh:
fetch the current data from the configured `listDtEndpoint`, canonicalize
and validate it the same way (reject blank `dt_id`/`contractor`, dedupe
identical-contractor duplicates, **stop and escalate** rather than
silently resolve any normalized-DT conflict with different contractors
across records), sort by `dt_id` ascending, and replace
`data/default-list-dt.json` with only `dt_id`/`contractor` fields. This
does not require an application code change.
**Update List DT** (the existing manual, user-triggered Google Sheet
fetch, `js/core/list-dt-manager.js`) remains the mechanism for obtaining
newer contractor data during normal online operation — it is unaffected
by this bundled-snapshot refresh process. The existing `localStorage`
cache from a successful **Update List DT** still has priority over the
bundled snapshot in all cases (see `js/core/list-dt-manager.js`
`loadListDt()`), unchanged by OFFLINE-1.

**Public repository decision (Supervisor/user, recorded here once):**
this repository is public, and `data/default-list-dt.json` is
intentionally permitted to be committed to it in full. The file contains
only `dt_id` and `contractor` fields — a point-in-time, incomplete
operational fallback mapping — and is not classified as confidential
source data for this project. No encryption, obfuscation, redaction, or
private-deployment-artifact architecture is required or was introduced
because of the repository's public visibility; this decision applies to
this file specifically and does not itself reclassify any other data in
the repository.

## Out-of-scope risks (not tracked by this register)

Risks specific to Windows portable packaging are out of scope for this
register, since that work is future-only and unscoped per
`docs/OFFLINE_V2_ROADMAP.md` §13.
