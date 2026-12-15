# API documentation

Endpoints run on the application origin. Authenticated calls use the HTTP-only session cookie. Browser mutations use the configured `Origin`, and JSON writes require `Content-Type: application/json`. The response envelope is `{data: …}` or `{error: "…"}`. Files and provider challenges use direct response bodies.

| Endpoint family | Operations |
|---|---|
| `/api/auth` | POST login and logout. Privileged login returns a code challenge before issuing a session. |
| `/api/records/{kind}` | GET scoped records and POST create. Optional `Idempotency-Key` for create. |
| `/api/records/{kind}/{id}` | GET detail and PATCH with version for edit. |
| `/api/records/{kind}/{id}/{action}` | POST transition, note, reminder, event registration action, file upload, contact merge, communication queue or calendar sync action. Posted invoice PDFs have a dedicated GET endpoint. |
| `/api/records/{kind}/archive`, `/bulk` | POST archive selected IDs or apply an atomic bulk assignment or stage change. |
| `/api/records/{kind}/export` | GET filtered CSV, XLSX or PDF. |
| `/api/records/{kind}/template`, `/import/{mode}` | GET CSV template and POST preview or commit using multipart data. |
| `/api/records/{kind}/views`, `/assignees` | POST save a view or GET assignable staff. |
| `/api/search`, `/api/calendar/ics` | GET scoped results or month export. |
| `/api/administration` | Manage members, roles, workflow stages, custom fields and individual grants. |
| `/api/approvals/{id}`, `/api/settings/approval-levels` | Review an approval or write the policy. |
| `/api/automation/{type}` | POST create or update a rule or retry a failed job. |
| `/api/notifications` | GET the signed-in inbox or POST to mark read. |
| `/api/attendance`, `/api/assistant` | POST self attendance or an authorised AI draft request. |
| `/api/portal` | GET scoped portal data or POST a school request. Separate POST routes capture school date approval, speaker invitation responses and availability. |
| `/api/public/registration/{key}` | GET public event summary or POST authorised group registration. |
| `/api/public/withdraw/{withdrawalKey}` | POST withdraw group consent using the separate private key and invalidate associated certificates. |
| `/api/public/certificate/{key}` | GET minimal public validity and issue date. |
| `/api/webhooks/whatsapp` | GET provider challenge and POST signed status batches. |

Status codes include 400 for malformed JSON, 401 for invalid sessions, 403 for permissions or origin failures, 404 for absent or inaccessible records, 409 for workflow conflicts, 413 for size limits, 422 for input validation, 429 for throttled requests and 503 for an unconfigured provider. See the [OpenAPI specification](openapi.yaml) for public provider and registration endpoints.
