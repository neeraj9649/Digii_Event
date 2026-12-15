# Deployment

The project includes separate web and worker targets, an explicit migration service and a PostgreSQL service for local or single-host Compose environments. For live use, prefer a managed PostgreSQL instance with encrypted backups and a private object store. Provision separate database principals for schema migration and app runtime. The migration account must create or have access to the `pg_trgm` extension.

Configure the exact HTTPS `APP_URL`, a strong PostgreSQL password and the encryption key. When using the attached Compose database, use the host `postgres` in `DATABASE_URL`. Publish the reverse proxy only, terminate TLS there, and apply upload and request limits. Compose binds the web port to loopback. Supply provider credentials through your deployment secret manager and make the object bucket private.

```sh
docker compose build
docker compose up -d postgres
docker compose run --rm migrate
docker compose run --rm -e BOOTSTRAP_ORG_SLUG -e BOOTSTRAP_ORG_NAME -e BOOTSTRAP_ADMIN_NAME -e BOOTSTRAP_ADMIN_EMAIL -e BOOTSTRAP_ADMIN_PASSWORD migrate npm run bootstrap
docker compose up -d web worker
docker compose logs --tail=100 web worker
```

Export the five bootstrap variables in your shell before running the bootstrap command. Dispose of bootstrap credentials securely after account setup.

## Node deployment

```sh
npm ci
npm run db:migrate
npm run build
npm run start
```

Set server environment variables directly when using a service manager. Run `npm run worker` alongside the web server under a supervised process. Keep the source, generated client and dependencies available to the worker or use the Docker tools target. Use a separate migration runtime where your hosting platform supplies a build artifact only.

Monitor database connection usage, worker backlog, failed jobs and delivery uncertainty. Complete a restore rehearsal and configure provider and reverse proxy smoke tests before using live data.
