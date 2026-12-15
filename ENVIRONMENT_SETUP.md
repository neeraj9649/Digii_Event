# Environment setup

Copy `.env.example` to `.env` and supply the database connection and application origin. Generate `APP_ENCRYPTION_KEY` with `openssl rand -hex 32`. Keep it in your secret manager and include it in recoverable configuration backups. It protects authenticator keys already enrolled.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL 16+ connection. Use TLS outside a trusted local network. |
| `APP_URL` | Exact browser origin, including scheme and port. Use HTTPS in production. |
| `APP_ENCRYPTION_KEY` | 64 hex characters used for authenticated encryption. |
| `DB_POOL_SIZE` | Connections per app process. Defaults to 10. |
| `BOOTSTRAP_ORG_SLUG`, `BOOTSTRAP_ORG_NAME` | Name and sign-in slug for a new organisation. |
| `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` | Initial administrator identity and password of at least 14 characters. |
| `SMTP_URL`, `SMTP_FROM` | TLS-capable SMTP server URL and approved sender. |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_API_VERSION` | Meta Cloud API credentials and version. Configure an approved template and language per message. |
| `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | Verify signed webhook requests at `/api/webhooks/whatsapp`. |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT` | Private bucket, region and optional compatible endpoint. Use workload credentials or the AWS environment variables. |
| `AI_API_KEY`, `AI_MODEL` | Optional OpenAI Responses API access for drafting from authorised aggregate counts. |

## Fictional workspace

Create a separate database whose name ends in `_demo`. Configure `DATABASE_URL`, `ALLOW_DEMO_SEED=true` and a local `DEMO_ADMIN_PASSWORD` of at least 14 characters. Run the following with the same environment as the web application and worker.

```sh
npm run db:migrate
npm run db:seed
npm run dev
```

Sign in with slug `schoolbridge-demo`, email `admin@schoolbridge.example`, the password you set and your authenticator code. The seed script prints the setup key once. Set `DEMO_AUTHENTICATOR_FILE` to a new private file path to save it instead. Keep demo data and test credentials in disposable local databases. The production bootstrap command provisions a fresh organisation and does not insert fictional records.

## Google Calendar

Enable the Calendar API and provision an OAuth client. Obtain an offline refresh token with the Calendar Events scope for an account with write access to the destination calendar. Set `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `GOOGLE_CALENDAR_REFRESH_TOKEN`, `GOOGLE_CALENDAR_ID` and `GOOGLE_CALENDAR_ORG_SLUG`. The slug limits the shared server credential to one organisation. The event and meeting detail pages then offer an explicit one-way sync. [Google OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server)
