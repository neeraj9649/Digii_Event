# Backup and recovery

Take a consistent PostgreSQL custom-format dump using a backup account with read access. Store backups and private object versions encrypted, restrict restore credentials and maintain a recoverable copy of `APP_ENCRYPTION_KEY` separately. Coordinate object storage retention with database backup retention.

```sh
pg_dump --format=custom --no-owner --file=schoolbridge.dump "$DATABASE_URL"
pg_restore --list schoolbridge.dump
pg_restore --exit-on-error --no-owner --dbname="$RESTORE_DATABASE_URL" schoolbridge.dump
```

Use a new, empty target on a compatible PostgreSQL version. Validate record counts, login, file versions, ledger totals, pending jobs and verification keys in isolation. Do not start outbound workers in the restored environment until the operator verifies which sends were already accepted. A restored worker could otherwise deliver queued messages that were handled after the backup.

For an application recovery, suspend writes, restore and validate in parallel, then repoint web and worker processes to the approved recovered environment. Test the cutover and document the measured recovery time. Apply migrations only after validating the recovery point and schema versions.
