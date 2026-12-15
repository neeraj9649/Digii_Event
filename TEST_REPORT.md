# Verification report

Verification uses an isolated PostgreSQL 16 cluster, fictional demo data and a distinct integration database. Unit suites, integration suites and Playwright browser fixtures live under `tests/` and `e2e/`. The production build uses Next.js standalone output. The runtime dependency audit reported zero advisories after patched versions were installed.

## Result

| Check | Result |
|---|---|
| TypeScript and ESLint | Passed |
| Standalone production build | Passed |
| PostgreSQL migrations | Three applied on the demo and integration databases |
| Vitest | 19 passed with database tests enabled, including 7 unit and 12 PostgreSQL integration tests |
| Playwright | Two scenarios passed against standalone production output |
| Runtime dependency audit | Zero reported advisories |
| PostgreSQL restore | Passed for the fictional snapshot |

## Repeat

```sh
npm run db:generate
npm run typecheck
npm run lint
npm test
npm run build
```

For integration tests, apply migrations to an isolated database whose name ends in `_test`. Run `RUN_DATABASE_TESTS=true npm test` in that environment with `APP_ENCRYPTION_KEY` configured. For browser checks, start the app against a seeded `_demo` database and set `APP_URL`, `DEMO_ADMIN_PASSWORD` and `DEMO_AUTHENTICATOR_FILE` before `npm run test:e2e`. Install Chromium with `npx playwright install chromium`, or set `PLAYWRIGHT_CHROME` to an installed Chromium-family executable.

## Measured operation

`RUN_DATABASE_TESTS=true LOAD_SCHOOLS=100000 npm run test:load` populated 100,000 synthetic school rows in the isolated test database. The service performed 200 alternating scoped page queries and filtered title/city searches at concurrency 10. On the local development host, the measured p50 was 86.6 ms, p95 was 134.6 ms and p99 was 179.8 ms, at 107 operations per second. These are service-level measurements using a local database. Native browser latency, provider jobs, other domains, mixed write load and the full target scale require separate benchmarking.

A PostgreSQL custom-format demo dump restored successfully into a separate database. The restored snapshot contained 178 records at the time of the drill. Object-store restoration and production recovery time have yet to be measured.

Browser automation used Playwright and the host's Chrome because a browser connector was unavailable. The overview was captured on desktop and a 390 px mobile viewport. The interface uses the supplied operational navigation and actual seeded stage names, counts and dates.

## Browser comparison

| Visual check | Implementation |
|---|---|
| Sidebar and header | The sidebar, organisation selector area, search launcher and quick actions share the concept’s layout. Navigation adds the requested operational modules. |
| Headline and typography | The overview retains the concept’s heading, short description and compact control sizes. |
| Palette and panels | Neutral backgrounds, thin borders, indigo actions and lavender icon containers follow the reference. |
| Pipeline and schedule | Bars, status tags and calendar blocks preserve the reference layout and show real stages and seeded dates. |
| Density and mobile | The activity table uses compact rows. Metrics wrap into two columns and the navigation becomes a drawer at 390 px. |

## Unverified areas

Live SMTP, WhatsApp, S3, Google Calendar and OpenAI were unconfigured. Docker was unavailable on the verification host. Deployment requires provider round trips, an independent security assessment, a production-style recovery rehearsal and broader acceptance coverage. See the [implementation checklist](IMPLEMENTATION_PLAN.md).
