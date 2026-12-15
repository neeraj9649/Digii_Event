# Database schema

The checked-in Prisma schema specifies the physical model. Records have a common tenant-scoped identity, typed module definitions, a configured status and a version for optimistic concurrency. RecordLink and the specialist tables reference the organisation and record together. Variable descriptive attributes use validated JSON. The schema currently covers the shared record model and critical typed subsystems. Additional domain-specific relational projections are tracked in the implementation plan. Registration stores separate check-in and withdrawal keys and a per-event idempotency key. The integrity migration adds tenant composite foreign keys, historical immutability, lookup indexes and approval uniqueness rules.

```mermaid
erDiagram
  ORGANISATION ||--o{ MEMBERSHIP : authorises
  USER ||--o{ MEMBERSHIP : joins
  MEMBERSHIP ||--o{ MEMBERSHIP_ROLE : receives
  ROLE ||--o{ MEMBERSHIP_ROLE : assigns
  ROLE ||--o{ ROLE_GRANT : grants
  MEMBERSHIP ||--o{ SESSION : authenticates
  MEMBERSHIP ||--o{ NOTIFICATION : receives
  ORGANISATION ||--o{ RECORD : owns
  STAGE ||--o{ RECORD : classifies
  RECORD ||--o{ RECORD_LINK : relates
  RECORD ||--o{ ACTIVITY : records
  RECORD ||--o{ APPROVAL : requests
  RECORD ||--o| EVENT_DATA : configures
  RECORD ||--o{ REGISTRATION : accepts
  REGISTRATION ||--o| CERTIFICATE : earns
  RECORD ||--o{ DOCUMENT_VERSION : versions
  RECORD ||--o| COMMUNICATION : sends
  RECORD ||--o| FINANCE_ENTRY : posts
  ORGANISATION ||--o{ AUTOMATION_RULE : configures
  ORGANISATION ||--o{ JOB : runs
```
