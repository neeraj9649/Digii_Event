# Security review

The application uses hashed opaque session tokens, scrypt password hashes, encrypted TOTP keys, code replay protection, scoped session revocation, strict same-origin mutation checks and database-backed throttling. The default administrator requires an authenticator. Bootstrap takes supplied credentials and emits the enrolment key once.

Tenant and module permissions are applied to queries, linked records, imports, exports and mutations. PostgreSQL compound foreign keys prevent cross-organisation record links and assignment references. Financial and activity history is protected by database triggers. Sensitive action logs omit credentials, bodies and full record payloads. Confidential documents require an owner, creator, assignee or document manager even when another role can view the document module.

File access is private and checked at download time. Uploads use bounded file signatures and private object keys. Spreadsheet imports use bounded decompression and CSV exports neutralise spreadsheet formula prefixes. Origin and provider signatures are checked on the appropriate ingress routes. Live messaging, cloud storage and AI require configuration.

Public registration collects a group label and count. A private consent withdrawal key is separate from the check-in reference. Public certificate verification returns validity and issue date. School, sponsor and speaker portals use an explicit per-subject record allowlist. The sponsor portal has no student record endpoint.

## Open release controls

- Live providers require sandbox round-trip testing and sender, bucket, scope and account validation.
- Rate-limit enforcement at a public reverse proxy, dedicated database deployment roles, log routing, alerting and backup retention are deployment responsibilities.
- An independent security review, comprehensive safeguarding workflow, identity recovery and controlled participant retention need completion before live use.
- Security testing and a dependency audit provide evidence for tested cases. They do not establish legal, statutory or regulatory compliance.

Use the [test report](TEST_REPORT.md) for the exact automated checks and audit coverage.
