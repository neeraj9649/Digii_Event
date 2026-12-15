# Workflow documentation

## School engagement

A school record progresses through the configured engagement pipeline. Link contacts, meetings, tasks, documents, proposals, sponsorships or commercial records through their relationship fields. School detail assembles visible related records. Completed meetings generate tasks from their action-item lines. Relationship health lists its contributing factors.

## Events and attendance

Events require a start and end. A template generates connected checklist items and tasks from offsets relative to the start date. Lifecycle changes enforce the next stage with dedicated postponement and cancellation paths. Management approval and closure use the central approval inbox. Closure checks open checklist items, issues, an approved report and unsettled financial records. Reviewers see the recorded closure exception when used.

Public group registration checks the event window and locks capacity decisions. Internal staff can confirm or reject entries and check in confirmed groups while the event is live. Certificates require attendance and a completed event. Public verification returns validity and issue date. Consent withdrawal removes the stored group label and revokes its certificate.

## Finance

A draft financial record needs a positive amount and funding classification for submission. A separate authorised reviewer must approve it. An authorised operator can post the approved amount. PostgreSQL keeps financial ledger rows immutable. Incoming payments tied to an invoice must match the funding account and currency and fit its outstanding balance. Restricted CSR funding remains a separate reporting category. Post an equal-value adjustment to reverse a ledger entry. Invoice reversals require linked payments to be reconciled first. Configure invoice identifiers and tax treatment for the organisation before external use.

## Communications and automation

Staff log offline interactions or draft a message for approval. Queue email or WhatsApp after consent and configuration checks. Provider acceptance and delivery are separate states. A signed WhatsApp status event can mark delivery. A transport interruption may leave a delivery uncertain and requires review before another send.

Automation rules listen for creation or status change and can create a follow-up, assign an owner or send an in-app notice. Rules support delay, optional stage match and a recipient. Deadline notices are stored as durable jobs and use the current record schedule and owner at execution time. Execution history includes persisted attempts and manual retry of failed jobs.
