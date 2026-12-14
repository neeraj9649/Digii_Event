# SchoolBridge ERP

SchoolBridge is a Next.js and PostgreSQL workspace for school engagement, event delivery and programme operations. It starts with an empty local database or an explicitly seeded fictional workspace. Read the [implementation checklist](IMPLEMENTATION_PLAN.md) for coverage and open production acceptance criteria.

## Run locally

Prerequisites are Node.js 24 LTS and PostgreSQL 16 or later. Create a PostgreSQL database with an account that can apply the migrations, then set the connection string and a generated encryption key in the local environment file.

```sh
cp .env.example .env
openssl rand -hex 32
npm ci
npm run db:generate
npm run db:migrate
npm run bootstrap
npm run dev
```

Set the five `BOOTSTRAP_*` variables before bootstrap. The command displays an authenticator setup key for the first Organisation Admin. In a second shell, run `npm run worker` to process queued work. Open the `APP_URL` origin in your browser. [Environment setup](ENVIRONMENT_SETUP.md)

## Read more

- [Architecture](ARCHITECTURE.md), [database schema and ERD](DATABASE_SCHEMA.md) and [permissions](PERMISSIONS_MATRIX.md)
- [API documentation](API_DOCUMENTATION.md) and [OpenAPI specification](openapi.yaml)
- [User guide](USER_GUIDE.md) and [workflow documentation](WORKFLOW_DOCUMENTATION.md)
- [Deployment](DEPLOYMENT_GUIDE.md) and [backup and recovery](BACKUP_AND_RECOVERY.md)
- [Security review](SECURITY_CHECKLIST.md) and [test report](TEST_REPORT.md)
# Digii_Event
