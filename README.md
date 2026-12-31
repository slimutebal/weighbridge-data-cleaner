# Weighbridge Data Cleaner

Offline-first local web app for cleaning weighbridge Excel source files.

See `docs/INFRASTRUCTURE_BLUEPRINT.md` for the confirmed infrastructure reference,
`docs/CLEANING_LOGIC_SPEC.md` for the exact cleaning rules per profile, and
`docs/LEGACY_PARITY_PROFILE.md` for the legacy baseline this app targets.

**Status:** the v0.2 Operational Pilot passed
(`docs/PILOT_VALIDATION_LOG.md`). Latest tagged release: **`v1.0.3`**.
The current application version is **2.0.0** (Operational Release 2027, Output
Schema Extension): the clean data output gains three appended columns,
`Loaded Datetime`, `Empty Datetime` and `Dumping Location` (see
[specification §23–§24](docs/CLEANING_LOGIC_SPEC.md)). It is built on the **1.4.1** Data
Integrity baseline `37ae278` (Final Supervisor Gate PASS, DI-01 through
DI-07). The v2.0.0 working tree is pending review and is not committed.
The committed v1.3.2 baseline `1f6ce65` includes the Supervisor-approved
OBS-1 upload protection.
See the [versioning policy](docs/VERSIONING_POLICY.md) and
[development roadmap](docs/DEVELOPMENT_ROADMAP.md).

The historical **V2 — Offline & PWA Readiness** workstream is
**complete**. "V2" is a workstream label only — it does
**not** mean the application version is `2.0.0`, nor does completing it
assign a `v2.0.0` git tag or any new application version; see
`docs/VERSIONING_POLICY.md`. The workstream's phases, protected behavior,
and validation gates are defined in `docs/OFFLINE_V2_ROADMAP.md`. V2-1 (a
small header subtitle displaying the current application version only,
e.g. `v1.3.0` — never the workstream label), OFFLINE-1 (replacing the
previously empty bundled List DT with a real contractor-mapping
snapshot), and OFFLINE-2 (a web app manifest and a service worker
providing full application-shell offline boot/reload, independent of the
local HTTP origin) have all passed their respective Supervisor gates,
including genuine manual/browser full-offline validation (installability,
cold-boot/reload with no network at all — including no local HTTP origin
— and update-lifecycle non-interruption) for the PWA OFFLINE REGRESSION
GATE; see `docs/OFFLINE_V2_ROADMAP.md` and `docs/OFFLINE_TEST_PLAN.md`
for the full gate record. See "Offline behavior" below for what this
means today.

For day-to-day controlled operational use, see
[docs/OPERATOR_GUIDE.md](docs/OPERATOR_GUIDE.md). For the release
checklist that preceded the `v1.0.0`–`v1.0.3` tags, see
[docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md) (historical; see
its status note).

Before v1.0, the app goes through an operational pilot that validates real
operational files (not just the fixed reference samples) against the
legacy workbook, run manually by a tester:

- [docs/PILOT_TEST_GUIDE.md](docs/PILOT_TEST_GUIDE.md) — step-by-step manual
  test procedure.
- [docs/PILOT_VALIDATION_LOG.md](docs/PILOT_VALIDATION_LOG.md) — validation
  matrix, issue log, and pass/fail decision record.
- [docs/PILOT_EXIT_CRITERIA.md](docs/PILOT_EXIT_CRITERIA.md) — the
  PASS / PASS WITH ISSUES / REVISE / REJECT criteria used to score the
  pilot.

## Opening the app locally

This is a static HTML/CSS/JavaScript app — no build step, no server-side code.

1. Open this folder in VS Code.
2. Install the "Live Server" extension if prompted (already recommended in
   `.vscode/extensions.json`).
3. Right-click `index.html` → **Open with Live Server**.

Opening `index.html` directly by double-clicking it (`file://`) will not work
reliably — the app's JavaScript modules and configuration files require a real
`http://` origin to load.

Once running, the app can also be opened as its own window via the
browser's "Install" / "Create shortcut..." feature (Chrome/Edge) and pinned
to the Windows Start menu — it keeps its own app icon and window, separate
from a regular browser tab, using only the same static files above. This
app does not implement a formal PWA (no manifest, no service worker, no
offline install prompt) — see "Current MVP limitations" below.

The technology boundary is intentional and unchanged across every
revision: static HTML, CSS, and JavaScript only — no Python, no backend
service, no database, no build step/bundler, and no UI framework
dependency.

This app is built and tested **PC/desktop-first** for weighbridge
operational use. Narrower/mobile widths remain fully functional (no
horizontal overflow, controls stay reachable, results stay readable) but
are a compatibility fallback, not the primary design target.

## Sticky header, tabs, and bottom action bar

The top header stays visible while scrolling (`position: sticky`) and holds
every global control: the app title, the **Excel Decimal Format** selector,
and **Clear / Reset**. The **Theme** mode selector used to live here too —
as of Phase C1 it has moved into **Settings** (see "Settings, theme, and
language" below); the header itself never carries Theme.

A bottom action bar stays pinned to the viewport (`position: fixed`) below
all cleaning results and holds the three primary operator actions:
**Start Cleaning / Refresh Cleaning**, **Copy All Groups**, and **Copy This
Profile**. These used to be scattered across the results area (a refresh
row above the tabs, a copy button on the Overview page, a copy button on
each individual date/bucket group) — they now live in one place so they're
reachable without scrolling back up or down through a long result set.
**Copy This Profile** now copies *every* Profile + Date + Bucket group
under the active profile tab in one action (previously one button per
group); it's disabled on the Overview tab and whenever no results exist.

The **Overview / HYNC / SLNC / ESG** result tabs are also sticky
(v0.2.0-prepilot revision 7): they sit directly below the app header and
stay there while you scroll through a long validation, summary, preview, or
warning table, so switching profile pages never requires scrolling back to
the top. The tab bar's stuck position is computed from the header's actual
rendered height (`--sticky-header-height`, kept in sync by a
`ResizeObserver` in `js/main.js`) rather than a hardcoded pixel value, so it
still lines up correctly if the header wraps onto two lines at a narrow
width or its height otherwise changes. The tabs are keyboard-accessible
(standard ARIA tab pattern, arrow/Home/End navigation) — see
*Accessibility* below.

The bottom action bar's own clearance works the same way: the main content
area's bottom padding reads a measured `--bottom-action-bar-height` custom
property (kept in sync by a second `ResizeObserver`, on
`#bottom-action-bar-container`, in `js/main.js`) instead of a fixed guessed
padding value — so the last bit of page content always stays fully
scrollable above the dock regardless of button wrapping, browser zoom, or a
narrowed desktop window.

## Accessibility

The profile result tabs (**Overview / HYNC / SLNC / ESG**) use the standard
ARIA tabs pattern — `role="tablist"` on the tab bar, `role="tab"` on each
tab with `aria-selected` and `aria-controls`, `role="tabpanel"` on the
result panel, and a roving `tabindex` so only the active tab is a normal
Tab stop. With focus on a tab:

- **Left / Right arrow** — move to and activate the previous/next tab
  (wraps: last → first, first → last).
- **Home** — jump to and activate **Overview**.
- **End** — jump to and activate the last available profile tab.
- **Enter / Space** — activate the focused tab (native `<button>` behavior).

Keyboard activation always goes through the exact same tab-selection code
path as a mouse click — there is no separate keyboard-only state, and every
generated tab/panel id is stable and unique even after results re-render.

A single, persistent, visually-hidden `aria-live="polite"` region
(`js/ui/live-announcer.js`, mounted once at startup) announces key state
changes to screen readers — in addition to, never instead of, the app's
existing visible feedback (button text, status chips, warning/validation
blocks). Currently announced: removing an individual uploaded file, Clear /
Reset, Copy succeeded/failed, List DT update succeeded/failed, and
contractor-mapping sync succeeded/pending. Announcements are deliberately
short and never include raw error text, internal ids, or endpoint details.
Every announcement is translated in the currently selected language (never
both languages at once).

The **Settings** dialog (Phase C1) is a native `<dialog>`, keyboard
reachable from its trigger button, closes on Escape or its Close button,
and returns focus to the trigger on close. Its Language control uses native
radio inputs (current selection is programmatically identifiable, not
color-only); its Theme control reuses the existing theme `<select>`
unchanged. The results tablist's `aria-label`, per-file remove-button
`aria-label`s, and other translated `aria-label`/`title` attributes update
immediately when the language changes.

## Uploading Day Shift / Night Shift files

The first page has two drop zones: **Day Shift Input** and **Night Shift Input**.

1. Drag Excel files (`.xlsx` / `.xlsm`) into the matching bucket, or click a
   drop zone to browse for files.
2. The bucket you drop a file into is your *declared* shift, but it must
   actually match the file's contents — the app reads every row's own
   timestamp, classifies the file's real shift, and **rejects the file
   on the spot if it belongs in the other bucket** (see "Wrong shift
   bucket rejection" below). It never silently accepts a file into the
   wrong bucket.
3. As soon as a file is accepted, the app reads it in the browser, detects
   the profile (HYNC / SLNC / ESG), cleans the rows, and groups the results
   for output by **Profile + Date + Declared Bucket** — the bucket you
   dropped the file into, not any individual row's own detected shift.
4. Each uploaded file is listed with its own **×** remove button. Removing
   one file keeps every other file in both buckets, in their original
   order, and immediately re-runs cleaning against whatever files remain —
   no re-upload needed. Removing the last file in a bucket returns that
   bucket to its empty state while the other bucket (and its results) is
   untouched; if both buckets end up empty, the results area returns to its
   normal no-files state. Removal is tracked by an internal per-upload
   identifier, not by filename, so two files that happen to share a name
   are never confused with each other.
5. Click **Clear / Reset** in the header to immediately remove every
   uploaded file in both buckets and all cleaning results in one step —
   the global "start completely over" action. It never asks for
   confirmation.

## Wrong shift bucket rejection

Before a file is added to a bucket's file list (and before it can reach
cleaning at all), the app determines that file's **file-level detected
shift** from its own detail rows:

- Every detail row is classified DS or NS from its own timestamp (the same
  per-row classification used elsewhere in the app); non-detail/report rows
  (headers, subtotals, blanks) are ignored, and rows with an unparseable
  timestamp are counted separately as "Unknown" rather than folded into
  either count.
- **Majority wins:** if DS rows outnumber NS rows, the file's detected
  shift is Day Shift, and vice versa. A small number of boundary rows on
  the "wrong" side of the shift window (e.g. a file starting a few minutes
  before/after the shift boundary) does **not** flip the file's detected
  shift or get it rejected — those rows still show up individually in that
  profile's **Shift Warning Rows** table after the file is accepted, exactly
  as before.
- If DS and NS rows are tied (including both zero, e.g. a file with no
  readable timestamps at all), the file's shift is **ambiguous** and it is
  rejected regardless of which bucket it was dropped into.

If the file's declared bucket doesn't match its detected shift, or the
detected shift is ambiguous, a popup appears immediately: the file is
**not** added to the bucket's file list, not included in Start/Refresh
Cleaning, and never reaches Overview or any profile page. The popup names
the file, the bucket you chose, the detected shift, the DS/NS/Unknown row
counts, and tells you which bucket to use instead. If several files are
rejected from one drag-and-drop or file-picker selection, one combined
popup lists all of them; files that passed validation in that same
selection are still accepted normally. A file whose profile can't be
detected at all (not HYNC/SLNC/ESG) is *not* rejected by this check — it's
still accepted and reported by the existing "Could not detect profile"
message once cleaning runs, since there's no shift to validate in that
case.

## Operational report date and worksheet scope

The **Date** in Profile + Date + Bucket always comes from the source
workbook's own report-date column, never from a row's own weigh-in
timestamp:

- HYNC / SLNC: the raw **日期** column.
- ESG: the raw **TANGGAL** column.

This matters for Night Shift files, whose row timestamps legitimately cross
midnight (e.g. some rows at 23:50, others at 00:15 the next calendar day).
Because grouping uses the report-date column and not the timestamp, a Night
Shift file stays in **one** operational group as long as its report-date
column holds one value — it is never split into two date groups just
because individual rows' clock times rolled over midnight.

The row-level timestamp (毛重时间 / JAM TIMBANG ISI) is still fully
preserved and used for: row-level shift detection, the **Shift Warning
Rows** table (shown as a full date+time, e.g. `2026-07-07 23:52:10`, since
that's exactly what needs reviewing there), and the **Datetime** output
column. The clean output **TANGGAL** column itself is always date-only
(e.g. `2026-07-07`) and always reflects the report-date column, not the
timestamp.

**Only the first worksheet of each uploaded workbook is processed for
detail rows.** HYNC/SLNC workbooks typically carry `汇总表` / `1 HARI`
summary sheets after the detail sheet, and ESG workbooks carry a summary
sheet after the detail report — these later sheets are never scanned for
raw rows, regardless of their content.

The **Start Cleaning / Refresh Cleaning** button in the bottom action bar
(labeled "Start Cleaning" before any run, "Refresh Cleaning" afterward)
re-runs cleaning against whatever files are currently selected — no
re-upload needed — using the current List DT cache and the current decimal
separator. It's disabled whenever no files are selected. This is the same
manual re-run path already used automatically after **Update List DT** and
after an Unmatched DT correction; the button just lets you trigger it
yourself at any time (e.g. after editing List DT elsewhere).

**Cleaning Results** is organized as an **Overview** page plus one page per
detected profile — only HYNC / SLNC / ESG pages that actually have uploaded
files appear. The Overview page shows a summary table (rows, net tonnage,
missing Contractor/Source/Grade counts and shift warning count) per
Profile + Date + Bucket group, along with file-level reconciliation.
The bottom action bar's **Copy
All Groups** copies every profile's rows at once, from any tab.

Each profile page shows, per Profile + Date + Bucket group: a validation
report, a main **Operational Summary** table (PILE ID / Source / Contractor /
Rows / Net Total / Remark — see "Operational Summary and PILE ID integrity"
below), the by-Contractor / PILE ID / Source / Grade tables tucked under a
collapsible "Additional Breakdown" (kept for reference, no longer the primary
summary), an unmatched-DT table, a Shift Warning Rows table, and a clean
data preview. All rows for the same profile/date/bucket stay together in
one copyable block, even if some of them have a row-level detected shift
that differs from the declared bucket — see "What the warnings mean" below.
The bottom action bar's **Copy This Profile** copies every group shown on
the active profile tab (all of that profile's dates/buckets at once) when
you're on a HYNC/SLNC/ESG tab; it's disabled on Overview. Both copy actions
produce tab-separated values (TSV) with no header row by default — paste
directly into Excel.

## Updating List DT

A compact **List DT** utility bar at the top of the page (Phase C1 — the
single authoritative List DT presentation in the app; a duplicate status
block previously shown again inside Cleaning Results has been removed) shows:

- the current List DT source (`bundled`, or `cache` if previously updated),
- how many contractor records are loaded,
- how many normalized DT IDs map to conflicting contractors,
- when the List DT was last updated, and
- the current pending Google Sheet sync count.

Click **Update List DT** to fetch the latest contractor mapping from the
configured Google Sheet endpoint. This is entirely optional and manual —
the app never calls this endpoint automatically. On success, the new list is
cached in the browser's `localStorage` and any files already uploaded are
automatically re-cleaned so contractor values reflect the update.

**Sync Pending DT**, next to Update List DT in the same bar, syncs whatever
DT corrections are currently queued (see "Local pending sync and Google
Sheet sync" below) without needing to open the Overview tab — the Overview
page's own Unmatched DT Correction section (with its per-row contractor
inputs) is unchanged and still the place to *enter* new corrections; this
button is a shortcut to (re-)sync ones already saved locally.

A **Settings** button sits at the right of this same bar — see "Settings,
theme, and language" below.

## Excel decimal format

An **Excel Decimal Format** selector sits in the sticky top header, with two
options: `1.20` (dot) and `1,20` (comma) — pick whichever your Excel's
regional settings expect. Your choice is saved in the browser's
`localStorage` and always wins over the `decimalSeparator` value in
`config/app-config.json` (that config value is only the first-run default,
before you've ever picked one yourself). Changing the selector immediately
re-formats, with no re-upload needed:

- Clean Data Preview,
- **Copy This Profile** and **Copy All Groups** TSV output,
- Validation Report tonnage metrics (Raw/Clean tonnage, Tonnage difference),
- and every Net Total column (Operational Summary and the Additional
  Breakdown tables).

In every case, Net and Grade are written as plain decimal numbers with
exactly 2 decimal places, with no thousands separator and no leading
apostrophe or other text-forcing — so they paste into Excel as native
numbers, not text. Grade is stripped down to its numeric value only; a raw
value like `NI:1.20` copies as `1.20` (or `1,20`), never with the `NI:`
prefix or its parentheses.

## Settings, theme, and language

**Settings** (Phase C1) is a native `<dialog>` opened from the button at the
right of the compact List DT bar. It contains two preference controls,
plus the **Application Update / Update Aplikasi** section added in v1.3.2
(see "Application updates" below):

- **Theme** — Auto / Light / Dark, moved here from the header. Behavior is
  unchanged from before: **Auto** follows the OS/browser
  `prefers-color-scheme` setting (and updates live if the OS setting
  changes), **Light** forces the light palette, and **Dark** forces the
  dark palette, regardless of OS setting. The whole UI — header, tabs,
  bottom action bar, cards, tables, forms, and every modal — is themed via
  CSS custom properties in `css/app.css`, applied instantly through a
  `data-theme` attribute on `<html>` (`js/ui/theme-selector.js`, reused
  as-is inside Settings — there is only one theme selector/state in the
  app) with no reload needed. Your choice is saved (`localStorage`, default
  Auto) and restored on the next visit. Theming is purely visual — it does
  not alter any cleaning logic, layout structure, or existing behavior.
- **Language** — **English** or **Indonesia**. Selecting a language updates
  all translated UI text immediately, in place, with **no page reload**.
  Your choice is saved in `localStorage` (`weighbridge-language`) and
  restored on the next visit; if the stored value is ever invalid, the app
  falls back to English rather than failing to start. The document's
  `<html lang>` attribute is kept in sync with the current language, both
  on first load and on every language change.

Settings closes via its **Close** button, the Escape key, or clicking
outside (native `<dialog>` behavior); focus returns to the Settings button
on close.

**Localization architecture.** All UI copy is translated through one
centralized module, `js/ui/i18n.js` — a dictionary keyed by short string
IDs (e.g. `"settings.title"`, `"listdt.update"`) with an `en` and `id` entry
each, a `t(key, params)` helper that looks up the current language and
performs `{{param}}` interpolation, and `getLanguage()` /
`setLanguage()` / `subscribeLanguage()` / `initializeLanguage()` for reading
and changing the active language. UI modules call `t()` when they render
text and, where a module stays mounted for the app's whole lifetime (the
header, the List DT bar, the bottom action bar, the results shell), they
also subscribe to language changes and re-render their own text in place.
There is no scattered `language === "id" ? ... : ...` conditional logic
anywhere outside this one module.

**Language changes never lose state.** Switching language re-renders
existing UI from data already in memory — it never reloads the page, never
re-parses uploaded Excel files, and never re-runs cleaning. Uploaded Day/
Night Shift files, current cleaning results, the active profile tab,
List DT data and pending-sync state, the Excel Decimal Format preference,
and the Theme preference are all unaffected by a language change.

**Localization is presentation-only.** Only UI chrome, labels, headings,
and messages are translated. Business data is never translated or altered:
Source values, grade codes, material codes, contractor and buyer names,
filenames, sheet names, date/time values, numeric values, PILE ID, NO.NOTA,
NO. DT, and every copied/exported TSV column name and value are identical
regardless of the selected language. Selecting Indonesian does not change
the Excel Decimal Format preference (and vice versa) — language and decimal
format are independent settings.

## Data reconciliation (v1.4.1)

Cleaning Overview shows the file reports, signed run difference, and unresolved
file issues. Each group's Validation & Issues shows independent source and clean
row counts, exact recorded-Net totals, and reconciled source row references.
The difference is **Clean Tonnage − Raw Tonnage**. KG-based profiles show three
tonne decimals and ESG shows two. Unavailable totals show a labelled incomplete
known-weight subtotal.

A lost or unclassified row, incomplete coverage, duplicate or unexpected
emission, or unavailable or changed recorded Net blocks copying in the affected
scope. A finding without a group stays on its file and blocks copy for that
profile and Copy All Groups. Detected files without emissions are reported,
including those rejected at shift preflight. The classification and status
rules are in the [cleaning specification](docs/CLEANING_LOGIC_SPEC.md#22-data-integrity-v141-d014).

For app-shell revision `58c1a059088cb27b`, all 50 Node runner entries passed.
The HYNC, SLNC, and ESG reference TSVs match the `1f6ce65` captures byte for
byte. Weight-exception and low-Net approvals are isolated by upload instance.
The operator confirmed that manual Supervisor validation passed. See the
[final validation record](docs/OFFLINE_TEST_PLAN.md#v141-final-supervisor-gate).

## Application updates (v1.3.2)

Settings → **Application Update / Update Aplikasi** lets the operator see
and apply a newer **deployed** version of the app, under their control.

**What an update is.** The app's static files (HTML/CSS/JS/config/bundled
List DT) as deployed at the **same web address and path** the app was
opened from — e.g. the same GitHub Pages URL, a company static host, or
`http://localhost` during development. It is **not** a download from
GitHub and does **not** update a local checkout or a folder on disk. To
publish a new version, deploy the new static files to that same address
(with `service-worker.js` updated — its `CACHE_REVISION` must be
regenerated whenever any app-shell file changes; see "Deploying an update"
below). Subdirectory hosting (e.g. `https://host/weighbridge/`) and
`localhost` both work; the service worker's scope is the folder that
contains `index.html`.

**Controls.**

- **Running version** — the version this window is actually running
  (`config/app-config.json` as loaded by this window, i.e. from its own
  cached revision).
- **Downloaded update** — shown only when a complete update is downloaded
  and waiting. Its version is shown only if the waiting update reports it
  from its own downloaded `config/app-config.json`; otherwise the app says
  "Ready, waiting (version not reported)" rather than guessing.
- **Check for Updates / Cek Update** — asks the browser to re-check the
  deployed `service-worker.js` at the same address. There is no background
  polling by the app itself (browsers may still check on their own when the
  app is opened; that never applies anything either).
- **Update Now / Update Sekarang** — enabled only when an update has been
  **completely** downloaded and installed into its own offline cache. While
  it is still downloading, the status says so and the button stays
  disabled. Nothing is ever applied automatically.

Status messages (also announced through an accessible `role="status"`
live region) distinguish: checking; downloading/installing; ready (with
or without a reported version); **no newer version found** (only after a
check that actually reached the deployed site); **check failed — offline,
timed out, or site unreachable** (never shown as "up to date"); download
failed (the current version stays in use and available offline); first-
time preparation of offline support (on a first visit — not an update);
unsupported browser; insecure origin (updates need `https://` or
`localhost`); and activation problems with a retry path.

**Confirmation and data loss.** Applying an update requires confirmation
and **reloads the app**: uploaded files, cleaning
results, and approvals/confirmations made in this session (weight
exceptions, low-net confirmations) **are lost — copy or save any output you
need before continuing.** Kept across the update: the local List DT
cache, pending Google Sheet sync entries, and saved preferences (language,
theme, Excel decimal format). **Cancel** (or Escape) leaves the session
and the downloaded update exactly as they were.

Update Now is refused while the app processes uploaded files, cleans data,
updates List DT, saves a DT correction, or syncs pending DT entries. The
app checks activity before opening confirmation and again immediately
before requesting activation. Upload tracking covers Excel reading,
profile and shift detection, and acceptance or rejection. When the app
accepts files, cleaning registers before upload tracking ends.

**Other open windows/tabs.** All tabs and installed-app windows of this app
share one service worker. To avoid switching another window's session to
new files mid-work, Update Now is **refused while any other window or tab
of this app is open** — the message says how many. Close the others (keep
only the one you are updating from) and choose Update Now again, or simply
close every app window and reopen the app, which also starts the new
version. This check is made by the waiting service worker itself at the
moment of activation, not only by the page.

**Each window keeps the version it was opened with.** When a page is
opened, the service worker records — before returning the page — which
cached version (revision) served it; every later file that page loads
comes only from that same revision, even after an update was activated,
after the service worker was stopped and restarted by the browser, or if
the page was still opening while the update was applied. A window that was
opened before an update was applied (for example one opened while the
operator was confirming Update Now elsewhere, or the updating window
itself if it has not reloaded yet) therefore keeps working consistently on
the previous version — **possibly for a long time, until it is reloaded** —
and shows a notice asking to copy/save output and reload. It is never
reloaded automatically, and it never receives the new version's files. The
previous version's cached files are kept while any such window is open
(plus a 5-minute grace period) and removed afterwards.

**When a window cannot be linked to one version, the app does not start
in it.** If the browser does not report the new page's identity, or the
small version record cannot be saved and read back (for example browser
storage is full, blocked, or failing), the window shows a plain
"could not open safely" page (English and Indonesian) instead of the app.
That page loads no app files, so it can never mix versions; nothing is
changed and List DT, pending sync, and settings are kept. To recover:
close every window/tab of the app and open it again; if it keeps
happening while online, press Ctrl+Shift+R (loads the app directly from
the site, bypassing the offline copy); if it still happens, use an
up-to-date Chrome or Edge in a normal (non-private) window and check free
disk space. Likewise, any file request from a window whose version record
is missing, damaged, or unreadable fails instead of being answered with
whichever version happens to be current. If the updating window's own
version cannot be confirmed, or its cached files are gone, Update Now
refuses ("cannot be updated in place") and the update stays waiting —
close every app window and reopen the app. See
`docs/OFFLINE_RISK_REGISTER.md` R-19/R-21.

**Offline and failures.** A check while offline fails with an honest
message and changes nothing. A failed or interrupted download never
replaces the current version — the previous version stays fully usable
offline. The browser itself may hold an accepted update back while a
window of the previous version is still loading (Chromium was observed
holding it for about 5 minutes); the app then reports that activation did
not finish in time and does not reload. If the update activates later, the
updating window shows **Reload to Finish Update**, which reloads only after
the same confirmation.

One historical crossing-navigation failure remains unexplained. The
Supervisor conditionally accepted it as an unresolved availability risk
for v1.3.2. See the [offline risk register](docs/OFFLINE_RISK_REGISTER.md).

**First transition from 1.3.1.** A window running 1.3.1 has no update
section, so 1.3.2 itself is applied the original way: once deployed, it
downloads in the background, waits, and starts the next time **all** app
windows have been closed and the app is reopened. From 1.3.2 onward,
Update Now is available.

**Deploying an update** (maintainers):

1. Change the app files. When a version change is approved, set
   `config/app-config.json` `"version"` to the approved target in
   `docs/VERSIONING_POLICY.md`.
2. Add every new runtime file (HTML/CSS/JS/config/data/icon) to
   `APP_SHELL_URLS` in `service-worker.js`, and finish every other
   runtime/service-worker change. The fingerprint covers these files, so
   this must happen **before** step 3.
3. Last, regenerate `CACHE_REVISION`: run
   `node tests/helpers/print-cache-revision.mjs` and copy the value into
   `service-worker.js` (the `tests/offline2-service-worker.test.mjs`
   fingerprint test fails until this matches; any later runtime edit means
   repeating this step).
4. Run the automated tests (`node tests/<name>.test.mjs` for each file).
5. Deploy all files together to the same address/path. Operators then use
   **Check for Updates** → **Update Now**, or simply reopen the app after
   closing all of its windows.

## Unmatched DT Correction

The Overview page has an **Unmatched DT Correction** section listing every
DT ID across the currently uploaded files whose Contractor is "Unmatched" —
one row per unique DT ID, a text input for the contractor name, and a
Status column.

**Unknown DT is standardized to canonical master format before display or
save.** The table shows the canonical master DT id, not the raw source
value — e.g. source cells reading `SCM-LIM 221 DT.`, `SCM LIM 221 DT`,
`SCM_LIM_221`, or `SCM-LIM-221-DT` all display as **`SCM-LIM 221`**;
`SCM HLG 958 DT`, `SCM-HLG 958 DT`, and `SCM_HLG_958` all display as
**`SCM-HLG 958`**. The canonical format for SCM unit ids is `SCM-<UNIT>
<NUMBER>` — a hyphen between `SCM` and the unit family (`LIM`, `HLG`,
...), a space before the number, uppercase, and the raw trailing "DT"
suffix removed regardless of how it was separated (`" DT"`, `"-DT"`,
`".DT"`, `"DT."`). Spaces, hyphens, and underscores are all treated as
equivalent separators, and runs of repeated separators collapse to one.
This canonical value (via
`toCanonicalDtId()` in `js/core/normalizers.js`) is used consistently for
the table display, the local List DT cache, the pending sync queue, and the
Google Sheet POST payload — never the raw "... DT" value. The raw source
value is still available as a hover tooltip on the DT cell for diagnostics.

Matching/duplicate-detection is kept separate from display: `normalizeDtId()`
still reduces any DT id to a fully punctuation-free key (e.g. both
`SCM-LIM 221` and `SCM LIM 221` become `SCMLIM221`) purely for comparing
whether two ids refer to the same truck. This means a Google Sheet row
already saved as `SCM HLG 958` (older, space-only format) still joins and
still de-duplicates correctly against a new correction canonicalized to
`SCM-HLG 958` — the app does not rewrite or migrate existing Google Sheet
rows; only newly saved/synced mappings use the canonical hyphenated format.

Type a contractor name into one or more rows and click **Update**. Before
writing anything, each correction is checked against the current List DT
cache/bundled map *and* the pending sync queue:

- **New** dt_id → written to the local List DT cache immediately, added to
  the pending sync queue, and all currently uploaded files are re-cleaned
  right away (no re-upload) so the corrected Contractor shows up.
- **Duplicate** (same normalized dt_id, same contractor already known
  locally) → not re-added; Status shows "Already exists / duplicate
  skipped".
- **Conflict** (same normalized dt_id, a *different* contractor already
  known locally) → not written, never silently overwritten; Status shows
  "Conflict: existing contractor differs" so it stays visible for manual
  review.

## Local pending sync and Google Sheet sync

DT corrections always apply locally first — cleaning is never blocked
waiting on a network call. Whether a correction has also reached the shared
Google Sheet is tracked separately:

- Every newly-applied correction is recorded in a local **pending sync**
  queue. The Unmatched DT Correction section shows the current pending count
  and a **Sync Pending DT** button.
- Clicking **Update** or **Sync Pending DT** is the *only* way a sync to
  Google Sheets is attempted — the app never auto-syncs on a timer or in a
  background loop.
- The sync POSTs to the same endpoint used for **Update List DT**:

  ```json
  { "action": "appendListDt", "data": [{ "dt_id": "SCM-LIM 992", "contractor": "..." }] }
  ```

  using **`Content-Type: text/plain;charset=utf-8`** (not
  `application/json`) — Google Apps Script Web Apps can trigger a CORS
  preflight on `application/json` that the endpoint may not handle, so
  `text/plain` keeps this a CORS-simple request. Only the standardized
  `dt_id` is ever sent, never a raw "... DT" value.
- The Apps Script's `appendListDt` mode is expected to do its own
  server-side duplicate prevention and report back per-DT-ID outcomes:
  `appended` / `updated_blank` (treated as synced — removed from the
  pending queue), `duplicate_skipped` (Google Sheet already had this exact
  dt_id + contractor — also removed from pending, Status shows "Already
  exists on Google Sheet"), `conflicts` (Sheet has a different contractor —
  **kept pending**, Status shows the conflict, never silently overwritten),
  and `errors` (kept pending with the endpoint's message). If the response
  doesn't use this shape at all, or isn't valid JSON, or the request fails
  for any reason (offline, CORS, endpoint doesn't support POST), the app
  does **not** fake success — the entry stays in the pending queue and
  Status shows "Saved locally, pending Google Sheet sync." Cleaning and
  contractor matching keep working normally either way; only the shared
  sheet is out of sync until a sync actually succeeds.
- This app does not modify the Apps Script itself — only how the web app
  calls it and interprets its response.

## Operational Summary and PILE ID integrity

Each profile page's main table is now the **Operational Summary**: one row
per PILE ID + Source + Contractor combination, with Rows, Net Total, and a
Remark column that flags operational issues directly on the row instead of
requiring a cross-reference to a separate issue table — Unknown DT, Missing
Source, Missing Grade, Missing PILE ID, and/or "PILE ID has multiple
Sources". Rows are sorted A-Z by PILE ID, then Source, then Contractor (not
by tonnage) so an operator can find a specific PILE ID by eye; rows with a
blank/missing PILE ID always sort to the bottom.

**PILE ID integrity rule:** within one Profile + Date + Bucket group, a
single PILE ID must resolve to exactly one Source. If it resolves to more
than one, every Operational Summary row for that PILE ID is flagged "PILE ID
has multiple Sources" (also counted in the Validation Report as "PILE ID /
Source conflicts") — this is a data-quality signal, not something the app
silently resolves for you. The reverse is expected and fine: one Source
legitimately spanning several PILE IDs is never flagged.

## Table presentation and headline metrics (Phase C2)

Each profile page's Validation Report now opens with four **headline
metric tiles** — Rows, Tonnage, Tonnage Difference, and Readiness — above
the existing detailed metric list, which remains unchanged and is still
the authoritative detail view. The tiles never recompute anything: every
figure (raw/clean row counts, raw/clean tonnage, the difference, the
readiness status) is read from the same validation and readiness objects
already used elsewhere on the page, so the tiles and the detailed report
always agree. The Readiness tile reuses the same translated readiness
label already shown on the group header chip and profile-tab badge (e.g.
"Ready", "Ready with Information", "Action Required") — never a new
readiness decision, and never color-only (the label text is always
visible alongside the tile's accent color). Tile labels ("Rows", "Tonnage",
"Tonnage Difference", "Readiness") are translated through the same
centralized `js/ui/i18n.js` module as the rest of the UI (English/
Indonesia) — see "Settings, theme, and language" above.

**Numeric columns are right-aligned** across the app's data tables (Rows,
Net/Net Total, tonnage, and count columns), while identifier/text columns
(Profile, Contractor, Source, PILE ID, NO.NOTA, NO. DT, dates) stay
left-aligned. Alignment is applied via explicit classes the renderer sets
per column identity (`table-header-numeric` / `table-cell-numeric`), never
by column position — column order, values, and the copied/exported schema
are unaffected.

**Sticky table headers** are used only where a table sits inside a real,
bounded vertical scroll region: today that's the **View All Rows** modal
table (already the case before Phase C2), which has its own fixed-height
scroll container. Every other table in the app grows with its content
(inside a collapsible section or the normal page flow) rather than
scrolling vertically inside a fixed box, so a sticky header would have
nothing to stick to there — those tables intentionally do not get one.

Data tables also get a very subtle **zebra stripe** on alternating rows
and a **row-hover highlight** on devices with a real pointer (`hover: hover`
and `pointer: fine` — never on touch-only devices, and never a "stuck"
highlight after a tap). Both are intentionally low-contrast and never
override a status-flagged row's own color (e.g. an Operational Summary row
flagged "PILE ID has multiple Sources" always keeps its own highlight,
regardless of stripe or hover).

Wide tables that scroll horizontally now show a subtle **left/right edge
fade** (`js/ui/scroll-edge-indicators.js`) indicating there are more
columns off-screen in that direction — it disappears once you've scrolled
to that edge, and never appears at all if the table doesn't overflow. It's
purely decorative (`aria-hidden`, not keyboard-focusable, never part of
copied/exported output) and supplements the table's normal scrollbar,
which remains fully usable. Every table wrapper's indicator is
reattached on re-render (profile/tab switch, language change, decimal
format change, View All open) and explicitly cleaned up beforehand, so
switching around the app repeatedly never accumulates duplicate listeners.
The Overview summary table (below) is a deliberate exception — it is
designed to never scroll horizontally in the first place, so it does not
attach an edge-fade indicator at all.

### Overview: compact columns and Copy Status

The Overview summary is a **decision summary**, not a detailed validation
table, so it stays intentionally compact: **Profile, Date, Bucket, Rows,
Net Tonnage, Missing, Information, Copy Status** — eight columns, fixed
column widths, no horizontal scrolling at any PC-first width this app
targets (1024px and up).

- **Missing** combines Missing Contractor / Missing Source / Missing Grade
  into one compact cell (e.g. `C 0 · S 0 · G 0`); hovering or using a
  screen reader exposes the full "Missing Contractor: 0. Missing Source:
  0. Missing Grade: 0." wording — the same field labels already used in
  the detailed Validation Report, not a new phrase. The underlying counts
  are unchanged; this is presentation only.
- **Information** combines Timestamp Window Notes and Skipped Rows into
  one compact cell (e.g. `Time 3 · Skip 33`), with the same full-sentence
  accessible label/title pattern. Neither value is treated as a blocker —
  that classification is unchanged.
- **Copy Status** shows a pill — **✓ Ready to Copy** (green) or **✕ Copy
  Blocked** (red), icon plus visible text, never color-only — reflecting
  the *exact same* readiness/copy-gating decision (`computeGroupReadiness`)
  that already governs the profile-tab readiness badge and the bottom
  action bar's Copy buttons. Ready and Ready with Information both show
  **Ready to Copy**; only Action Required shows **Copy Blocked**. Overview
  never computes a second copy decision.

The full, detailed Validation Report (every individual count, not the
compact combined view) remains available on each profile page — Overview
is a summary of it, never a replacement.

At narrow widths (≤640px, the same breakpoint the rest of the app already
uses for its mobile/narrow layout) the Overview table is replaced by
stacked summary cards — one card per Profile + Date + Bucket group, each
showing the same values (Rows, Net Tonnage, Missing, Information, and the
Copy Status pill) as labeled fields instead of table columns. Both the
table and the card layout are always rendered; a CSS media query, not a
JavaScript resize listener, decides which one is visible.

## Offline behavior

Cleaning does not require **external** internet/WAN access — Contractor
matching and file reading both work with the external network
unavailable. As of OFFLINE-2, a Service Worker (`service-worker.js`,
registered by `js/core/service-worker-registration.js`) precaches the
complete application shell — `index.html`, `css/app.css`, every runtime
JS module, vendored SheetJS, `config/app-config.json`,
`config/shift-rules.json`, the bundled `data/default-list-dt.json`, the
web app manifest, and both PWA icons — into one atomic, versioned cache
after the first successful online load, so the application shell itself
can boot and reload with **no network access at all, including to the
local HTTP origin it was originally served from**. A web app manifest
(`manifest.json`) also makes the app installable (Chrome/Edge "Install"/
"Create shortcut..."). This has both automated regression coverage
(`tests/offline2-service-worker.test.mjs`,
`tests/offline2-baseline-parity.test.mjs`) and passed genuine
manual/browser full-offline validation performed by the Supervisor/user
(the PWA OFFLINE REGRESSION GATE; see `docs/OFFLINE_V2_ROADMAP.md`
OFFLINE-2 and `docs/OFFLINE_TEST_PLAN.md` for the full scenario record).
Service worker registration itself is entirely best-effort and
non-blocking — its success or failure never gates cleaning startup, and
a hard reload against the network always still produces a correct,
current application even if the cache is stale or absent.

**Update lifecycle (v1.3.2).** A newly deployed version still downloads
into its own separate, atomic cache and then **waits**; it never takes
over an open window by itself. It starts either when every app window has
been closed and the app is reopened (the original OFFLINE-2 behavior), or
when the operator explicitly confirms **Update Now** in Settings from the
only open app window — the single, narrowly scoped exception to the
original "never skipWaiting" policy, with the safeguards described in
"Application updates" above and in `docs/OFFLINE_RISK_REGISTER.md`
(R-11, R-19, R-21). The new version's files are downloaded bypassing the
browser HTTP cache, so a static host's caching headers cannot mix files
from two deployments into one cached version. Each open page is served
only from the cached version that served it (tracked by a small record of
page id → cached version; no files or results are stored there). If that
cached version's file is missing, the request fails rather than being
answered from the network or another version — a hard reload
(Ctrl+Shift+R, which bypasses the service worker) or closing and
reopening the app recovers.

The Google Apps Script List DT endpoint remains strictly network-only:
the service worker never intercepts, caches, or synthesizes a response
for it (or for any cross-origin/non-GET request), so **Update List DT**
and **Sync Pending DT** behave exactly as before — they fail honestly
when offline, never fake success from a stale cached response. Uploaded
Excel files and generated cleaning results are never written to Cache
Storage; they remain in-memory/session-scoped exactly as before OFFLINE-2.

- Contractor matching uses, in priority order: the `localStorage` cache from
  a previous successful **Update List DT**, then the bundled
  `data/default-list-dt.json` — which now ships a real, point-in-time
  contractor-mapping snapshot (OFFLINE-1) rather than an empty list, so a
  fresh browser with no List DT cache can still resolve most contractors
  without any network access at all. This bundled snapshot is not
  automatically kept in sync with the live Google Sheet; see "Current MVP
  limitations" below for its refresh process.
- If **Update List DT** fails (no internet, endpoint down, bad response), the
  app shows a failure message and keeps using whatever cached or bundled
  List DT it already has — cleaning is never blocked by a failed update.
- SheetJS (the Excel-reading library) is vendored locally in `lib/sheetjs/`,
  not loaded from a CDN, so file reading works without external network
  access too.

## What the warnings mean

- **N row(s) have timestamps outside the declared shift window.** — shown
  on the relevant profile page for a Profile + Date + Bucket group. Some
  rows' own timestamps land in a different shift than the bucket you
  dropped the file into (e.g. a file that legitimately starts a few minutes
  before/after the shift boundary, or one file containing a genuine mix of
  Day/Night rows). These boundary rows are **not** split into a separate
  group or hidden — they stay inside the declared operational output group
  so operators can still copy/paste one contiguous block, and they are
  listed in that page's **Shift Warning Rows** table for review. The app
  never silently drops or re-buckets them.
- **N row(s) in "file" appear to be detail rows but have an invalid or
  missing timestamp and were excluded** — a real data quality issue: rows
  that look like genuine tickets (they have a ticket number and, for ESG, a
  weight) but no usable date/time. These rows are not included in any
  Profile + Date + Bucket output group.
- **N non-detail/report row(s) in "file" were skipped** (blue, informational)
  — not a problem. ESG source files are repeated header/subtotal report
  blocks, not a single flat table; this message just confirms the app
  correctly skipped section headers, subtotal lines, and blank separator
  rows rather than treating them as data.
- **Could not detect profile** — the file doesn't match HYNC, SLNC, or ESG's
  known header signatures and was not processed at all.

## Current MVP limitations

- `data/default-list-dt.json` ships a real, point-in-time contractor-mapping
  snapshot (OFFLINE-1) rather than an empty list — a fresh browser with no
  List DT `localStorage` cache resolves known DT IDs without running
  **Update List DT** first. This bundled snapshot is a manually-refreshed
  fallback, not a live sync: it can go stale as the Google Sheet source of
  truth changes, and is not automatically regenerated. Running **Update
  List DT** (or restoring a previous `localStorage` cache) always takes
  priority over it and is the way to get current data while online. See
  `docs/OFFLINE_RISK_REGISTER.md` ("OFFLINE-1 bundled List DT snapshot
  record", risk R-18) for the acquisition date, record counts, and the
  manual refresh procedure. A DT ID absent from both the cache and the
  bundled snapshot still shows Contractor = "Unmatched", exactly as before
  — this does not affect row counts or tonnage.
- `Source` / `Grade` parsing assumes the `"<code> (<grade>)"` pattern
  confirmed in the three reference sample files; a source file using a
  meaningfully different format for 规格 / KODE ORE may need the parser
  extended (see `docs/CLEANING_LOGIC_SPEC.md` §17, R-1).
- No XLSX export, no desktop packaging — output is TSV-to-clipboard only,
  by design for this MVP. A basic PWA install path (`manifest.json` +
  Service Worker, OFFLINE-2) does now exist and has passed genuine
  manual/browser full-offline validation — see "Offline behavior" above.
- Application updates (v1.3.2) only come from the deployed address the app
  was opened from; there is no GitHub/download updater. Update Now needs
  every other window of the app closed, always reloads (session work is
  lost — the confirmation says so), and is refused while upload processing,
  cleaning, or List DT work is running. A window that already existed when
  an update was applied (including one still opening at that moment)
  stays on the previous version until it is reloaded — that can be a long time if the
  operator ignores its notice — and the previous version's cached files are
  kept for as long as it stays open (R-19/R-21). The browser may also hold
  an accepted update back for minutes (observed ≈5 min in Chromium) while
  such a window loads. Windows already running 1.3.1 cannot use Update
  Now; they move to 1.3.2 by closing all app windows and reopening.
- Version tracking needs a browser that reports page identity to the
  service worker (verified only in Chromium) and writable site storage.
  Where either is missing, a service-worker-controlled window shows the
  "could not open safely" page instead of the app (online, Ctrl+Shift+R
  still loads the site directly; offline there is no fallback by design).
- Automated coverage lives in `tests/` as individually runnable `*.test.mjs`
  scripts — lost-row reconciliation, weight integrity, weight exception
  resolution, low net weight, DT correction, ESG full-width ORE
  delimiters, bundled List DT integrity/cache-priority/fallback and
  exact-parity baseline comparison (OFFLINE-1), and manifest/service-worker
  structural policy plus a second exact-parity baseline comparison
  (OFFLINE-2), and the v1.3.2 user-controlled update flow
  (`tests/app-update-service-worker.test.mjs` runs the real
  `service-worker.js` in `node:vm` with fake worker APIs;
  `tests/app-update-controller.test.mjs` drives `js/core/app-update.js`
  with fake registrations; `tests/app-update-revision-isolation.test.mjs`
  covers worker restart, several previous/failed-install caches,
  navigation crossing activation, late activation, and unbound (unrecorded)
  navigations against the real
  worker; `tests/operation-activity.test.mjs` covers the
  busy-operation tracking; `tests/upload-activity.test.mjs` covers OBS-1).
  The v1.3.2 validation recorded **220/220** previous automated tests
  passing and **13/13** new OBS-1 tests passing, for **233/233** total.
  OBS-1 browser validation passed, and the Supervisor reported **PASS**
  for MV-01 through MV-11. Run each automated test file directly with
  Node. `tests/offline1-baseline-parity.test.mjs` and
  `tests/offline2-baseline-parity.test.mjs` each run the full pipeline
  against the three real reference sample files in `samples/` and assert
  exact row-count/tonnage parity against their respective retained
  baselines (see `docs/OFFLINE_TEST_PLAN.md`); this supplements, rather
  than replaces, the separate/manual validation against
  `docs/LEGACY_PARITY_PROFILE.md`.
- For files with multiple report dates, reconciliation attributes each
  date-owned issue to its matching Profile + Date + Bucket group once.
  Unattributed issues and structural counts stay with the file. Group
  ownership follows the report date when it is available, including when
  a row timestamp crosses midnight.
- The List DT Google Sheet endpoint is expected to support the
  `appendListDt` action with the bucketed appended/updated_blank/
  duplicate_skipped/conflicts/errors response (see "Local pending sync and
  Google Sheet sync" above). If it doesn't — or returns a different shape —
  the app treats the sync as unsupported rather than faking success, and
  every DT correction stays in the local pending-sync queue indefinitely.
  Either way this does not block cleaning or contractor matching.
- Pending DT corrections and their sync status are stored per browser
  (`localStorage`), the same as the List DT cache itself — they are not
  shared across machines until a sync to Google Sheets actually succeeds.
- Localization (Phase C1) covers the UI shell, List DT, Settings, import,
  results, validation, and dialog text. A small number of dynamically
  generated messages produced by the cleaning/validation core (e.g. some
  file-level warning and error strings) remain English-only, since core
  cleaning logic files were intentionally left unmodified in this phase.
  This does not affect cleaned data, tonnage, or copied/exported output.

---

## License

This project is proprietary and not open source.

Copyright © 2026 Illofiajie. All rights reserved.

Public visibility on GitHub is provided only for deployment and maintenance purposes.  
Use, copying, modification, redistribution, rebranding, resale, or ownership claims are prohibited without prior written permission.

Authorized use is limited to the approved internal company/work environment only.
