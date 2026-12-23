# Kenya Readiness Checklist & DPIA Summary — Church Connect

Before HKM Ministries (or any Kenyan church) processes real member and
financial data on the platform, the following gates must be completed. The
platform supplies the technical controls; the items marked **Operator** are
actions for the church/platform operator.

## Data-protection registration

| Item | Owner | Status |
| --- | --- | --- |
| Determine controller/processor roles (church = controller; platform operator = processor) | Operator | Pending — legal review recommended |
| ODPC (Office of the Data Protection Commissioner) registration of the church as a data controller | Operator | Pending — verify current requirements at odpc.go.ke |
| Data-processing agreement between the church and the platform operator | Operator | Pending template |
| Appointment/nomination of a data-protection contact | Operator | Pending |

Faith-based and religious institutions are among the categories expected to
register irrespective of size — the church must confirm its own obligations.

## Privacy notices & consent

| Item | Status |
| --- | --- |
| Public privacy policy (per tenant) | Provided — `/privacy`, tenant-configurable |
| Consent records with grant/withdrawal timestamps | Provided — `member_consents`, child media consents |
| Communication preferences respected in campaigns | Provided |

## Data-subject rights

| Right | Where provided |
| --- | --- |
| Access / portability | `/me/data-requests` (export) + platform export for offboarding |
| Correction | Via church office; tracked request type |
| Deletion | In-app + public web request page; processed with human review |

## Security gates

| Gate | Status |
| --- | --- |
| Tenant isolation tests | Automated, green |
| Backup + restore drill | Executed and green |
| Brute-force rate limiting, security headers, secrets policy | Implemented |
| Independent security review / penetration test | **Pending — required before production data** |

## Financial gates

| Gate | Status |
| --- | --- |
| Double-entry ledger with balancing + reversals | Implemented |
| Approved accounting & reconciliation procedures | Operator governance document |
| Live Safaricom Daraja credentials + callback testing | **Pending configuration** (simulated provider in dev) |
| Church governance sign-off on roles & financial authority | Operator |

## DPIA summary (draft)

- **Processing**: membership management, pastoral care, giving and
  accounting, communications, children's ministry check-in.
- **Categories of data**: identity + contact, church participation,
  giving/financial, pastoral/counselling notes (special category),
  children's data, safeguarding incident records.
- **Risks & mitigations**: unauthorized cross-church access (RLS + tested
  isolation); over-broad internal access (dedicated permission domains,
  explicit grants); confidential pastoral data exposure (separate access
  domain, never in notifications); data loss (encrypted backups + tested
  restore); unlawful retention (deletion workflow + retention rules to be
  finalized by the church); child data (safeguarding permission, media
  consent, secure pickup).
- **Residual risks**: none accepted without the pending gates above; live
  processing of real data must not start until they close.

This is a controlled draft baseline for the church's own DPIA process, not
legal advice.
