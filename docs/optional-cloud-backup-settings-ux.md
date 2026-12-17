# Optional Cloud Backup: Product and Settings UX

**Status:** UX specification only. No working cloud backup UI or service is implemented by this document.

## Product rule

The installed Super Store app uses its own local database as the working database. Cloud backup is optional, off until the owner enables it, and never required for daily operations. This screen must not imply that a backup is active merely because the device is online.

## Settings location

Add a section under Settings named **Backup and Restore**, available in the Windows and Android apps. Keep the same product language and state meanings on both platforms, adapting controls to native platform conventions.

## Initial state

When cloud backup has not been configured:
- Show Local database: Available.
- Show Local backup/export: Available.
- Show Cloud backup: Off.
- Explain that the app continues to work offline.
- Provide an explicit action to configure cloud backup.
- Explain recovery-key responsibility before enabling it. The owner must save the recovery secret somewhere safe; losing it may make cloud backups unrecoverable.

## Cloud backup opt-in flow

1. Explain what is uploaded: an encrypted snapshot of this business database plus limited technical metadata.
2. Explain what is not uploaded: plaintext business data, plaintext database files, or encryption/recovery keys.
3. Ask the owner to sign in or establish the account required by the backup service.
4. Generate and display the recovery secret once, with a clear confirmation that the owner has saved it. Do not send it to analytics or logs.
5. Ask for explicit confirmation to enable cloud backup.
6. Offer a backup frequency only after the service supports it. Do not show schedule controls before scheduling exists.
7. Create the first backup and show progress. Report success only after durable server confirmation.

## Status presentation

Use distinct truthful states:
- **Off** — cloud backup disabled by owner.
- **Not backed up yet** — enabled, but no completed backup exists.
- **Preparing** — local snapshot/checks in progress.
- **Uploading** — encrypted object is being transferred.
- **Complete** — server confirmed durable storage and digest verification.
- **Failed** — most recent attempt failed; local data remains available.
- **Restoring** — a selected snapshot is being validated and restored.

When available, show the timestamp of the last completed backup, source device, backup size, and the most recent error in plain language. Never use a green success state for an upload that has not been finalized.

## Restore flow

- List only completed restore points belonging to the authenticated owner/business.
- Show timestamp, source device, app/schema compatibility, and size.
- Warn that restoring replaces the current local business database with the selected point-in-time copy.
- Require recovery secret if the local device key is unavailable.
- Validate and restore into a temporary database first.
- Require a separate final confirmation before replacing the current database.
- Preserve a pre-restore local safety copy and provide a clear failure message if restore does not complete.
- Never silently merge two databases or imply that backup restore is live synchronization.

## Offline and failure behavior

- If offline, show that cloud backup is waiting for a connection or unavailable.
- Keep local sales, inventory, accounting, reports, and local export available.
- Retain retryable backup work safely; do not create duplicate completed restore points for one logical attempt.
- Do not block app startup or ordinary business operations because cloud backup failed.

## Acceptance criteria

- Cloud backup starts Off on a fresh installation.
- Owner must explicitly enable it.
- No cloud backup UI claims success without a completed server acknowledgement.
- User can create and restore local backups without a cloud account.
- Restore cannot replace live data until integrity, authentication, schema, and owner-confirmation checks pass.
- The UI clearly distinguishes point-in-time backup from optional live multi-device sync.
- Disabling cloud backup does not delete the local database.
- Windows and Android present consistent status and recovery wording.

## Implementation gate

Build this UI only after local database backup/restore works on the target platform and the backend backup lifecycle API, private object storage, tenant isolation, and encryption design have passed review and tests.
