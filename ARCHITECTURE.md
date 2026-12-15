# Architecture

SchoolBridge is a Next.js App Router application with React, TypeScript, Zod, Prisma and PostgreSQL. Dynamic pages and REST endpoints call shared domain services. Every record query starts with the authenticated organisation, permitted module and record scope. Module definitions map field names, relationships and workflow transitions into reusable list, form and detail views.

PostgreSQL stores memberships, scoped role assignments, sessions, pipeline configuration, domain records, links and activity. Workflows that update multiple rows write in one transaction. A durable worker claims pending jobs with PostgreSQL row locking and records attempts. The web process and worker share the same database but can scale independently. Files are private objects and only leave the service after a scoped download check. Transactional state and reporting use UTC timestamps, with user-facing dates presented in the organisation timezone.

See [database schema](DATABASE_SCHEMA.md), [permissions](PERMISSIONS_MATRIX.md) and [implementation checklist](IMPLEMENTATION_PLAN.md).
