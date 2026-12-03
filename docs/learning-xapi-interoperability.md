# Learning xAPI statement export

## Supported behavior

The platform records immutable xAPI-compatible Statements in the same database transaction as the source learning event, then exposes a tenant-authorized JSON export at `GET /v1/learning/exports/xapi.json?from=YYYY-MM-DD&to=YYYY-MM-DD`.

Statements currently cover:

- required course activities completed, course assignments completed, and certificates issued;
- assessment attempts, including objective score and pass result when available;
- SCORM 1.2 launches and completed activity results, including score and duration when supplied;
- named (non-anonymous) survey submissions; and
- session attendance recorded by learner code or trainer.

Each Statement has a provider-generated UUID, an xAPI Agent using a tenant-scoped opaque employee account identifier, an IRI verb and activity object, and the source event timestamp. Assignment ID is used as the xAPI registration when the event belongs to an assignment. Course-version and activity identifiers are stable UUID URNs. Assessment answers, survey answers, SCORM interaction answers, SCORM suspend data, employee names, and email addresses are not exported. Anonymous survey responses are omitted so the event stream cannot re-identify the respondent.

Certificate issuance uses the ADL `achieved` credential pattern: the object is a credential Activity with a unique credential UUID, and its optional expiry is carried as the xAPI credential-expiry context extension. Course completion remains a separate `completed` Statement.

Exports accept an inclusive date range, contain at most 10,000 Statements, and create an audit record. Narrow the date range if that limit is exceeded. The statements are stored when events occur; this is not a backfill of learning activity from before the migration is applied.

## Interoperability boundary

This implementation is an xAPI Statement provider and JSON exporter. It is not an LRS: it does not expose the xAPI Statement API, state/profile resources, xAPI authentication, or transport retry to a remote LRS. Administrators can import the downloaded statements into a compatible LRS. SCORM 1.2 import, isolated launch, core CMI state, student preferences, and indexed interaction/objective fields are implemented for a constrained profile; sequencing, suspend-data interpretation, and broad package compatibility are not. SCORM 2004 and cmi5 package launch/runtime are not implemented. Connector credentials and destination-specific mapping should be added only after an LRS and customer content sample are selected.

Statement identifiers are generated once and persisted with the immutable statement. This is important because the xAPI specification recommends provider-generated UUIDs and treats stored statements as immutable. The implementation follows the core required actor/verb/object structure and uses xAPI result/context fields for scores and assignment registration.

## References

- [ADL xAPI specification: data model](https://github.com/adlnet/xAPI-Spec/blob/master/xAPI-Data.md)
- [ADL xAPI specification: communication](https://github.com/adlnet/xAPI-Spec/blob/master/xAPI-Communication.md)

## Standard-package readiness review

The current JSON export is a one-way provider export. It is not a standards package runtime or an xAPI LRS endpoint.

| Capability | Current state | Remaining work |
| --- | --- | --- |
| Native xAPI event export | Implemented for recorded learning events | Validate against the target LRS and customer statements; the exported stream is not an LRS API |
| SCORM 1.2 | Constrained runtime profile implemented; validate against customer packages before broad rollout | Import ZIPs with a root `imsmanifest.xml`, one SCO launch resource, safe relative paths, at most 5,000 entries, 25 MB per expanded file, and 100 MB total expanded content. SCOs run on a separate origin; the parent supplies the eight SCORM 1.2 API methods. Core state, preferences, indexed interaction/objective values, per-session time, and cumulative total time are saved against a short-lived assignment grant. Only `completed`/`passed` finishes the activity. Sequencing, suspend-data interpretation, and broad package compatibility still need real-package validation. |
| SCORM 2004 | Not implemented | Add its distinct API/data model and sequencing behavior after a real package sample identifies the required edition/profile |
| cmi5 | Not implemented | Requires an LMS integrated with an LRS, including xAPI Statement, State, and Agent Profile APIs, package import, launch parameters, one-time token fetch, registration, and cmi5 statement validation |

The cmi5 specification explicitly requires an LRS-conformant LMS, State API behavior, launch interface, additional Statement API behavior, Agent Profile API behavior, and course-package import. Therefore, exporting xAPI JSON alone does not provide cmi5 compatibility. See the [official cmi5 specification](https://github.com/AICC/CMI-5_Spec_Current/blob/quartz/cmi5_spec.md) and [cmi5 project overview](https://aicc.github.io/CMI-5_Spec_Current/). SCORM 1.2 content expects the LMS-provided `API` object in an opener or parent window and calls `LMSInitialize`/`LMSFinish`; see the [ADL SCORM cross-domain guidance](https://adlnet.gov/assets/uploads/ADL_CrossDomainScripting_1_0.pdf).

Implementation sequence: collect representative customer packages and expand CMI coverage based on observed fields; then add the formats customers actually supply. Treat cmi5 as a separate LRS/runtime milestone, not as a label for the existing export. The current SCORM 1.2 runtime is a core profile and should not be described as SCORM 2004 or cmi5 support.

Credential statement profile reference: [ADL ELRR statement processing rules](https://github.com/adlnet/elrr-documentation/blob/main/rules.md#22-achieved-credential) defines the `achieved` verb, credential activity type, and optional expiry context extension.
