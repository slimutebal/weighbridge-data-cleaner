# Versioning Policy

**Document status:** v2.0.0 Operational Release 2027 (Output Schema Extension) implemented on the v1.4.1 baseline; awaiting review. Not committed.
**Current baseline:** `37ae278` (v1.4.1).

This policy governs application versioning, phase naming, and status
reporting. Sections 0–2 preserve the V2-0 audit and its resolution.
Section 3 defines the current policy.

## 0a. Current status

Commit `7dbd4b7` recorded application version `1.3.1`. Commit
`5fbe027` added v1.3.2 user-controlled application updates. Commit
`1f6ce65` finalized v1.3.2 and incorporated the approved OBS-1 correction.
Commit `37ae278` recorded application version `1.4.1`.

| Item | Value |
|---|---|
| Latest Git-tagged release in the repository record | `v1.0.3` |
| Application version at HEAD | `1.4.1` at `37ae278` |
| Application version in the working tree | `2.0.0`, read from `config/app-config.json` |
| Working-tree `CACHE_REVISION` | `b24f338f0c94ab09`, computed with `tests/helpers/print-cache-revision.mjs` from LF-normalized (`.gitattributes`) sources |
| Git tag corresponding to `1.3.1`, `1.3.2`, `1.4.1`, or `2.0.0` | None in the local repository |
| OBS-1 correction | Approved by the Supervisor and included in the v1.3.2 baseline. |
| v1.3.2 Supervisor Validation Gate | PASS. The Supervisor reported MV-01 through MV-11 as PASS. |
| v1.4.1 Final Supervisor Gate | PASS. DI-01 through DI-07 approved. Manual validation PASS confirmed by the operator. [Validation record](OFFLINE_TEST_PLAN.md#v141-final-supervisor-gate) |
| v1.4.1 repository state | Committed as `37ae278`. |
| v2.0.0 | Operational Release 2027. Supervisor-approved application version. Scope: append `Loaded Datetime`, `Empty Datetime` and `Dumping Location` to the clean data output ([specification §23](CLEANING_LOGIC_SPEC.md#23-loaded-and-empty-datetime-output-columns-v200), [§24](CLEANING_LOGIC_SPEC.md#24-dumping-location-output-column-v200)). Working tree only; review pending. |

The header and Settings → Application Update show the running version
from the `config/app-config.json` the window loaded. When offline, the
window reads it from its cached app-shell revision. Settings shows the
waiting update's version when the waiting worker reports it from its own
precached config.

## 0. Historical status (Supervisor-resolved, V2-0 correction pass)

| Item | Value |
|---|---|
| Latest actual Git-tagged release | `v1.0.3` |
| Current application version at HEAD (`config/app-config.json`) | `1.3.0` |
| Git tag corresponding to `1.3.0` | **none** — not tagged |
| Authoritative source for the application version | `config/app-config.json` |
| Workstream label in progress | "V2 — Offline & PWA Readiness" (label only, not a release version) |
| V2-1 UI-displayed string (implemented, awaiting gate review) | `v1.3.0` (application header — version only, no workstream label) |

**No git tag was created and `config/app-config.json` was not changed as
part of resolving this status** — `1.3.0` is accepted as the current,
correctly-untagged development version at this baseline. See §2.4 for the
full resolution record.

## 1. Historical identifier model

| # | Identifier | Example | Meaning |
|---|---|---|---|
| A | **Workstream label** | "V2 — Offline & PWA Readiness" | Names a roadmap/body of work (see `docs/OFFLINE_V2_ROADMAP.md`). Never a release number. |
| B | **Application version** | `1.3.0`, `1.4.0-rc.1` | Semantic Versioning (SemVer 2.0.0): `MAJOR.MINOR.PATCH[-PRERELEASE]`. |
| C | **UI-displayed version** | text rendered in the app | IMPLEMENTED (V2-1), read from a single source of truth at runtime; awaiting Supervisor V2-1 GATE review. |
| D | **Git tag / release identifier** | `v1.0.3` | The repository's record of what was actually tagged as released. |

**Rule: "V2" (workstream label, A) must never be read as, or converted
into, application version `2.0.0` (identifier B), or a `v2.0.0` git tag
(identifier D).** They are independent axes. A workstream can span many patch/minor releases, and a
release can ship with no active workstream label at all.

*Update (v2.0.0):* application version `2.0.0` is now explicitly approved
by the Supervisor as the Operational Release 2027 (§3.4). It is a
release number chosen on its own authority. It is **not** the completion,
renaming or continuation of the retired "V2 — Offline & PWA Readiness"
workstream, which keeps its historical name and records unchanged.

## 2. Historical audit findings (baseline `5c6482b`)

This section is a factual record of what the audit found. It is
deliberately not reconciled into a single clean narrative, because the
sources materially disagree.

### 2.1 Identifiers found

- **`config/app-config.json`** — live, loaded at runtime by
  `js/core/app-settings.js` (`loadAppConfig()`) — `"version": "1.3.0"`.
  Nothing in the current codebase reads this field for UI display; it is
  fetched into an in-memory cache and otherwise unused today (confirmed
  by searching the JS tree — no other `version`/`appConfig.version`
  reference exists outside `app-settings.js` itself).
- **`README.md`** — states: *"Status: v0.2 Operational Pilot — PASS. v1.0
  preparation is now in its final release checklist stage — v1.0 has
  **not** been tagged yet."*
- **`docs/RELEASE_CHECKLIST.md`** — titled "Release Checklist — v1.0.0",
  states "v1.0 preparation in progress", "Latest pilot tag:
  `v0.2.0-pilot-pass`", and has every checklist item (including the final
  "READY FOR v1.0.0 TAG" decision) unchecked.
- **`docs/DECISIONS.md`** — attaches informal version labels to specific
  decisions: D010 "(v1.1.0)", D011 "(v1.2.0)", D012 "(v1.3.0, current
  `app-config.json` value)".
- **`docs/CLEANING_LOGIC_SPEC.md`** — mirrors the same informal labels
  (`v1.0.1-predeploy`, `v1.1.0`, `v1.2.0`, `v1.3.0`) against specific
  spec sections.
- **`docs/VALIDATION_CHECKLIST.md`** — same informal labels (`v1.1.0`,
  `v1.2.0`, `v1.3.0`) against specific check groups.
- **`docs/INFRASTRUCTURE_BLUEPRINT.md`** §18.1 — an illustrative example
  `app-config.json` snippet showing `"version": "0.1.0"`. This is
  documentation-example text, not a live config value, and does not match
  the real `config/app-config.json` (`1.3.0`). Stale example.
- **`docs/OPERATOR_GUIDE.md`** — describes the app as being in "controlled
  v1.0 use" and assumes the v0.2 Operational Pilot has passed.
- **`docs/PILOT_VALIDATION_LOG.md`** — records "App version / commit
  tested: `e1df503`" and "v0.2 Operational Pilot Result: PASS", "proceed
  toward v1.0 release."
- **`docs/PILOT_EXIT_CRITERIA.md`** — references "Pilot may proceed toward
  v1.0" as part of the PASS WITH ISSUES criteria.
- **`index.html`** — no version is displayed anywhere in the current UI;
  only `<title>Weighbridge Data Cleaner</title>`.

### 2.2 Git tag evidence

Actual annotated/lightweight tags present in this repository, all
confirmed ancestors of the current baseline `5c6482b`:

| Tag | Commit | Date |
|---|---|---|
| `v0.2.0-pilot-pass` | `eb0a21d` | 2026-07-08 |
| `v1.0.0` | `0bf91c2` | 2026-07-09 |
| `v1.0.1` | `d58aefa` | 2026-07-09 |
| `v1.0.2` | `c6eb59d` | 2026-07-09 |
| `v1.0.3` | `8e111bc` | 2026-07-09 |

The baseline commit `5c6482b` is dated 2026-08-29 and sits **27 commits
after** the `v1.0.3` tag, with no tag created since. No `v1.1.0`,
`v1.2.0`, or `v1.3.0` git tag exists, despite those labels appearing in
`docs/DECISIONS.md`, `docs/CLEANING_LOGIC_SPEC.md`, and
`docs/VALIDATION_CHECKLIST.md`, and despite `config/app-config.json`
already reading `"1.3.0"`.

### 2.3 Inconsistencies identified (as found, before Supervisor resolution)

1. README and RELEASE_CHECKLIST.md said v1.0 "has not been tagged yet" /
   "in progress," but git tags `v1.0.0` through `v1.0.3` already existed
   and were ancestors of the current baseline.
2. `config/app-config.json` already reads `"1.3.0"`, two minor versions
   past the last git tag (`v1.0.3`), with no corresponding `v1.1.0`,
   `v1.2.0`, or `v1.3.0` tag. The `docs/DECISIONS.md` /
   `docs/CLEANING_LOGIC_SPEC.md` / `docs/VALIDATION_CHECKLIST.md` version
   labels appear to track this config value informally (bumped in the
   same commits that changed behavior described by D010/D011/D012), but
   this has not been confirmed against commit-by-commit history, and no
   tag was created to formalize any of those three points.
3. No document defines who/what is authorized to bump
   `config/app-config.json`'s `version` field, or whether it is meant to
   track SemVer release versions at all versus being an informal
   development counter.
4. `docs/INFRASTRUCTURE_BLUEPRINT.md`'s example config (`0.1.0`) is
   stale relative to both the real config file and the informal labels
   elsewhere; it should not be read as evidence of any real historical
   version.

### 2.4 Supervisor resolution (V2-0 correction pass)

Items 1 and 2 above are **resolved** by explicit Supervisor decision,
recorded here as the authoritative interpretation:

- The latest actual Git-tagged release is `v1.0.3`. README and
  `docs/RELEASE_CHECKLIST.md` were factually wrong to state v1.0 "has not
  been tagged yet" — `v1.0.0` through `v1.0.3` are real, existing tags
  and are acknowledged as such throughout this repository's documentation
  from this point on.
- `1.3.0` (from `config/app-config.json`) is the current
  application/development version at HEAD. It is **correctly untagged**
  — this is not an error to fix. No corresponding `v1.3.0` Git tag exists,
  and none is created by this resolution.
- `config/app-config.json` is confirmed as the authoritative source for
  the current application version (identifier B).
- **This resolution explicitly does not:** change
  `config/app-config.json`'s version value, create any Git tag, create
  retroactive `v1.1.0`/`v1.2.0`/`v1.3.0` tags, or invent a new release
  number. It only corrects documentation that stated a false current
  status.

Items 3 and 4 remained open at the time of this audit.

## 3. Current versioning policy

### 3.1 Single source of truth

`config/app-config.json`'s `"version"` field is the authoritative
application version. The app reads it at runtime through
`loadAppConfig()`. A planned version becomes the running version only
when the app loads config carrying that value.

### 3.2 Running version display (implemented and approved in V2-1)

The UI-displayed version (identifier C) is read from
`config/app-config.json` at load time through the existing
`loadAppConfig()` path (the `appConfig` already loaded once in
`js/main.js`) — never hardcoded a second time in `index.html`, a JS
constant, or a CSS-generated string. If `app-config.json` is unavailable
(e.g. offline before OFFLINE-1/OFFLINE-2 land), the version subtitle is
omitted entirely, consistent with `loadAppConfig()`'s existing fallback to
`{}` on fetch failure — it never blocks cleaning or shows a stale
hardcoded value in its place.

The header subtitle (`#app-version-subtitle`) displays the app's
version prefixed with `v`, currently `v2.0.0` in the working tree. Phase descriptions
belong in the roadmap. The update panel reads the running version from
the same config and displays a waiting version only when reported by
the waiting service worker.

### 3.3 Status reporting

Report the application version, Git tag, release, and deployment
separately. Read the application version from the relevant commit or
working tree, verify tags against Git, and report release and deployment
only when there is evidence of publication or rollout, respectively.
Identify any uncommitted correction separately from its baseline.
README records the current application version and the latest tagged
release. The historical release checklist remains a record of its time.

### 3.4 Supervisor-approved version sequence

The [development roadmap](DEVELOPMENT_ROADMAP.md) records the approved
sequence `v1.3.2` → `v1.4.1` → `v1.4.2`. Final validation and release
both target `v1.4.2`. The Supervisor explicitly approved these numbers
for the listed feature additions as an exception to strict Semantic
Versioning increment conventions. Use the approved numbers for this
roadmap.

The Supervisor separately approved `v2.0.0` as the Operational Release
2027, built on the `v1.4.1` baseline `37ae278` (development phase: Output
Schema Extension). The planned `v1.4.2` phases remain planned and are not
superseded or renumbered by this approval.

### 3.5 Tags and release gates

A release tag must point to the approved release commit, with a version
that matches `config/app-config.json` at that commit. A Supervisor
validation PASS records the gate outcome. Record any later tag,
publication, and deployment as separate events.

### 3.6 Development phase naming

Each new development phase must name its explicit target application
version and use that version as its workstream identifier. Phase numbers
and descriptions in the roadmap can clarify scope under that target.
Independent numbered workstreams such as V2, V3, and V4 are retired
for future development. Historical names, including V2, V2-0, V2-1,
OFFLINE-1, and OFFLINE-2, remain in the records of those completed phases.
