# BackupRestore Screen Spec

## Purpose

Allow the user to export a backup of their data — their whole record, or just their log history —
clear local data, and import a backup later (e.g., when switching phones).

## Layout

- Header: title “Backup & Import”
- Primary actions:
  - **Export backup** — asks for a **scope** first (see below)
  - **Import backup**
- Danger zone:
  - **Clear local data** (destructive)

## Export backup

The user chooses a **scope**, never a file format (`design/specs/domain/import-export.md`):

- **Whole record** — catalog, log history, settings and the documents attached to entries.
- **Log history only** — catalog and entries, no documents. Always quick; nothing to collect.

Present these as a plain choice with one line each on what they hold and what they cost, not as a
default plus an advanced option.

### Whole record: advise, never refuse

If documents would have to be collected before the archive can be written, say so **before starting**:
how many, how much data, and that a cadron that already holds them does the same job faster. Then offer
three ways forward — **proceed**, **log history only**, **cancel**. A whole-record backup is never
refused on this device.

While it runs, show progress through the documents and allow cancelling. **A cancelled or failed
backup leaves no file**, not a partial one.

### After export

- Save to user-accessible storage (Downloads on Android, Documents on iOS).
- Then offer the system share sheet — **skipped**, not offered-and-failed, when the file is too large
  for it to carry. Saving is never skipped.
- Show confirmation with file location **and the file's size**.
- The file is YAML, or a `.zip` when a whole-record backup carries documents. The extension follows
  from what is in it; the user is not asked.

## Import backup

- One **Import backup** action and one file picker. It accepts `.yaml`, `.yml`, `.json` and `.zip`, and
  **works out what it was given from the file's contents, not its extension** — never ask the user
  which kind of backup they have (`design/specs/domain/import-export.md`).
- Imports what is present, per the same spec.
- Import must be **idempotent** (re-import does not duplicate).
- Preview-before-commit is required:
  - Show a scrollable list of records to be imported
  - Show summary counts (add / update / skip) and top warnings/errors
  - User can confirm or cancel

### Import mode

- **Merge (default)**: idempotent import into existing local data.
- **Replace (optional)**: clear local data first, then import.

Merge never removes a document: one in the backup that this device lacks is added, one this device has
that the backup does not name is kept. Restoring a **log-history** backup does not strip documents from
the entries it updates — a backup that omits documents is not a claim that there are none.

The preview states the backup's scope, so the user can see before committing whether documents are
coming back. If an archive is missing bytes its own manifest names, say which documents are affected;
everything else still restores.

## Clear local data (destructive)

- Clears the local database so it is truly empty (no reseed).
- Requires explicit confirmation.
- If “modified since last backup” is true, the UI should strongly encourage an export first (or require an explicit acknowledgement).
- **Stays in-session**: clearing empties all data but keeps the database live and writable **without a
  relaunch**, so the user remains on the Backup/Restore screen and can immediately tap **Import**. (This
  is the primary purpose of Clear — to prepare for an import.) Implemented as a data-only clear that
  leaves the storage session/strand intact, not a store-destroying reset.
- Navigating away after a clear (e.g. to Home) shows the normal **first-run empty state**, including the
  offer to import a starter catalog.

## Status & guardrails (recommended)

- Display basic status:
  - **Last backup**: timestamp, and its **scope** (or “Never”)
  - **Modified since last backup**: yes/no

A log-history backup does not count as a whole-record one for the purpose of the “export first”
encouragement before **Clear local data**: clearing removes documents that a log-history backup never
held.


