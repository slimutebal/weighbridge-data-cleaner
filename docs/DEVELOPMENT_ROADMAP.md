# Development Roadmap

| Version | Scope | Status |
| --- | --- | --- |
| v1.3.2 | Final Stabilization & Supervisor Gate | PASS |
| v1.4.1 | Phase 1 — Data Integrity | Planned |
| v1.4.2 | Phase 2 — Advanced Data Validation | Planned |
| v1.4.2 | Final Validation & Release | Planned |

The v1.3.2 stabilization phase is closed. The Supervisor approved OBS-1
and reported PASS for MV-01 through MV-11. The committed baseline is
`5fbe027`. The OBS-1 correction remains uncommitted in the local working
tree. Tagging, release, and deployment are separate milestones. See the
[validation record](OFFLINE_TEST_PLAN.md#v132-final-stabilization).

## v1.4.1 — Data Integrity

- Independent Raw & Clean Data Reconciliation.
- Lost Row Classification.

## v1.4.2 — Advanced Data Validation

- Missing PILE ID.
- Cross-Group Duplicate NO.NOTA.
- Unknown Buyer.
- Unrecognized Selling Code.
- Missing Required Headers.

## v1.4.2 — Final Validation & Release

Final validation and release remain planned under the same target
application version, v1.4.2.

## Development workflow

Each version follows **Audit → Implementation → Testing → Supervisor
Review**. Preserve legacy parity, D009 shift behavior, profile separation,
TSV compatibility, offline functionality, and existing operational
validation workflows.

The scope listed above is the full approved feature scope. Phase names
use their target application versions under the
[versioning policy](VERSIONING_POLICY.md).
