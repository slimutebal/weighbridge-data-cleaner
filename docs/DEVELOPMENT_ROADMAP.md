# Development Roadmap

| Version | Scope | Status |
| --- | --- | --- |
| v1.3.2 | Final Stabilization | COMPLETE |
| v1.4.1 | Phase 1 — Data Integrity | PASS — Committed (`37ae278`) |
| v1.4.2 | Phase 2 — Advanced Data Validation | Planned |
| v1.4.2 | Final Validation & Release | Planned |
| v2.0.0 | Operational Release 2027 — Output Schema Extension | Implemented — Pending Review |

The v1.3.2 stabilization phase is closed. The Supervisor approved OBS-1
and reported PASS for MV-01 through MV-11. The committed baseline `1f6ce65`
includes OBS-1. Tagging, release, and deployment are separate milestones. See the
[validation record](OFFLINE_TEST_PLAN.md#v132-final-stabilization).

## v1.4.1 — Data Integrity

- Independent Raw & Clean Data Reconciliation.
- Lost Row Classification.
- File and group evidence in Cleaning Overview and Validation & Issues, plus copy gating.
- Upload-instance isolation for weight-exception and low-Net approvals.

DI-01 through DI-07 are implemented and Supervisor-approved. The operator
confirmed manual Supervisor validation passed. See the
[Final Supervisor Gate record](OFFLINE_TEST_PLAN.md#v141-final-supervisor-gate).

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
