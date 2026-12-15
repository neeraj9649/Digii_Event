# School Engagement and Event Management ERP

The workspace started empty. Scope and acceptance criteria are defined in the supplied development brief. This checklist is updated against implemented and verified behavior.

## Completed checkpoints

- [x] Three checked-in schema and integrity migrations applied successfully.
- [x] Isolated demonstration seed and secure first-administrator bootstrap.
- [x] Shared API and server-side permissions for 45 record workspaces, with specialist workflows listed below.
- [x] Desktop and mobile browser verification against the standalone production artifact.
- [x] Runtime advisory audit, local database restore and 100,000-school query benchmark.
- [x] Local setup, deployment and operational handoff documentation.

## Remaining phase acceptance

- [ ] Foundation. Next.js App Router, strict TypeScript, PostgreSQL and Prisma migrations, tenant-scoped sessions, privileged MFA, role and scope administration, immutable audits and application shell.
- [ ] Core operations. Employee, team, school, contact, task, meeting, calendar and communication workflows with linked records, import and export.
- [ ] Event ecosystem. Event lifecycle, planning tasks, registration and check-in, speakers, feedback, certificates, live execution and closure.
- [ ] Partnerships and sales. Sponsorships, government correspondence, ecosystem and institutional partnerships, proposals and opportunity stages.
- [ ] Finance and supporting operations. Exact monetary amounts, controlled approval, invoices and payments, private document versions, marketing and approval inbox.
- [ ] Advanced workflows. Isolated external portals, durable automation, notifications, report exports, messaging and optional AI drafts.
- [ ] Release verification. Unit and database tests, end-to-end browser testing, type checking, lint, production build, repeatable deployment, restore drill and documented performance.

## Implementation approach

Use a modular monolith. A shared record identity lets modules link to each other and reuse search, timelines, exports and approval infrastructure. Separate tables hold sensitive data and invariants such as organisation access, events and registration, financial balances, communications, file versions, automated jobs and audits. Module definitions specify allowed fields, relationships and lifecycle actions. PostgreSQL constraints enforce organisation consistency on compound foreign keys. Transactions protect workflow changes, ownership, financial operations and audit history.

Opaque, revocable server sessions are issued after password verification and privileged MFA. All browser and API requests resolve the organisation and permissions from the authenticated membership. Record access is applied in queries as well as in write and reference validation. External portals use explicit allowlists and subject associations. Participant registration minimises personal data and verification endpoints expose minimal information.

The worker processes durable PostgreSQL jobs outside the web server. Provider status and failure state remain visible. Use a separate, explicitly provisioned development database for fictional seed records and tests. Deployment includes separate web and worker processes, migration and bootstrap commands, and an operational handover.

## Verification log

PostgreSQL migrations, local integration tests, standalone build, browser tests, runtime advisory audit and a restore rehearsal passed in the isolated environment. Docker and live-provider checks remain open.

## Implemented and open by phase

| Phase | Working coverage in this checkout | Open acceptance work |
|---|---|---|
| Foundation | App Router workspace, migrations and seed separation, onboarding CLI, MFA sessions, 18 role definitions, custom and direct grants, tenant-scoped references, audit history, responsive navigation and database dashboards | Platform-wide super-admin tenant control, account recovery, organisation-specific numbering, configurable field lifecycle and catalogue values, release IAM review |
| Core operations | School pipeline and related record tabs, contacts, transactional merging and consent flags, workspaces, teams and departments, tasks and recurrence, meeting actions, calendar and ICS, self attendance and approved corrections, leave requests and annual allowance checks, work reports and performance records | School branch lifecycle, employee assets/documents review, holidays and payroll rules, visual org chart, structured performance scorecards, catch-up escalation and meeting scheduling conflict rules |
| Event ecosystem | Event lifecycle, independent approvals and closure gate, planning templates, generated tasks/checklists, event execution views, speaker conflict checks, consent-aware group registration, capacity and waitlist, attendance, certificate PDF/QR and verification | Individual/team custom fields, guardian and school consent evidence workflows, offline queue and camera scanning, recurring events and batch duplication, certificate templates and bulk distribution, detailed live controls |
| Partnerships and business | Government correspondence and reference generation, ecosystem, sponsorship packages and deal pipeline, deliverables, institutional plans and partnerships, opportunity stages, linked proposals and contract approval constraints | Agreement generation and signing, comprehensive package scheduling and slots, full renewal calendars and campaigns, industry-specific opportunity reports and commercial handover automation |
| Finance and supporting operations | Precise ledger, independent approval, posting, linked receipt balance control, reversals, posted invoice PDF, S3 document versions, marketing and approval inbox | Line-item accounting and tax, purchase orders and payables, reconciliation workflows, flexible approval thresholds and delegation, configurable document sharing and retention, complete branding analytics |
| Advanced | School/speaker/sponsor scoped portals, school requests and event-date approval, speaker responses and availability, job-backed reminders, in-app inbox, automation rules, reports and exports, optional provider clients and one-way calendar sync | Complete external portal self-service and approved downloads, provider sandbox verification, full reporting and scheduling, richer consent and template settings, realtime push and external notification preferences, broader AI context with privacy review |
| Release | Type checking, lint, production build, Vitest/Playwright coverage, runtime dependency audit, measured scoped load test, backup restore, Docker and CI definitions, operational documentation | Docker/CI execution on target infrastructure, live provider verification, complete acceptance scenarios, independent security review and a production recovery drill |

## Record workspace inventory

- **Relationships.** Schools CRM, Contacts, Speakers & Mentors, Government Relations, Ecosystem Partners.
- **Operations.** Events, Tasks & Projects, Communication Centre, Marketing.
- **Related workspaces.** Meetings, Teams, Leave Requests, Daily Work Reports, Performance Reviews, Projects, Programmes, Event Templates, Event Checklists, Event Agenda, Event Issues, Event Feedback, Event Reports, Speaker Invitations, Speaker Availability, Government Correspondence, Sponsorship Packages, Deliverables, Membership Plans, Products & Services, Proposals & Agreements, Vendors, Marketing Campaigns, KPI Definitions, Leave Categories, Holidays, Communication Templates, External Requests.
- **Growth & Finance.** Sponsorships, Institutional Partnerships, Business Opportunities, Finance, Documents.
- **People.** Employee Management, Teams & Departments, Attendance & Leave.

The separate operational views are Overview, My Workspace, Calendar, Event Execution, Reports & Analytics, Approvals, Automation, Notifications, Administration, Settings and Audit Logs.

## Resume commands

Run `npm ci`, `npm run db:generate`, `npm run db:migrate`, `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. Use an isolated `_test` database and `RUN_DATABASE_TESTS=true` for the database suite. Use a separate seeded `_demo` database for Playwright. Keep external integrations disabled until the deployment credentials and consent requirements have been verified.

Provider configuration and production deployment steps are documented. Full acceptance remains open. See [test results](TEST_REPORT.md) and [deployment](DEPLOYMENT_GUIDE.md).
