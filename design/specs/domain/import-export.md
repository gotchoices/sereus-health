# Import/Export (Data Portability)

This spec defines the **shared, user-observable** data portability contract for Sereus Health.

## What users can export

- **Logs (CSV)**: for sharing and external analysis (filtered or all, depending on the screen).
- **Catalog (canonical)**: for safe round-trip import/export.
- **Backup (canonical)**: for moving a setup between devices. A backup has a **scope** the user chooses:
  - **Whole record** — catalog, log entries, settings, **and the documents attached to entries**.
  - **Log history only** — catalog and log entries, **no documents**. Never has to collect anything
    first, so it is quick on any device and small enough to keep many of.

Canonical exports are **YAML**.

## Canonical format (YAML)

Everything the app writes is YAML. One format, everywhere, including inside a backup archive.

Direct import accepts:

- **YAML**: `.yaml` / `.yml` — the canonical format
- **JSON**: `.json` — accepted but no longer produced. JSON is a subset of YAML, so the same parser
  reads it; this exists so a file exported by an older version still restores.
- **Archive**: `.zip` — a whole-record backup that carries documents (see below)

The app **detects what it was given from the file's content, not its extension**, and never asks the
user which kind of file they have. Cloud providers and mail clients rename files; a restore must not
fail because of that.

**Every place that takes a file takes every kind, and imports all of it** (2026-12-25). GettingStarted's
"Import from a file" and Backup & Restore accept the same files: a catalog brings a catalog; a backup
brings its catalog, its entries and — from an archive — its documents. No screen imports part of a file
because of where it was given. The preview says first **what the file is** (a catalog, a log-history
backup, a whole-record backup) and then **everything it will add**, so the user learns before
committing whether history comes too. One implementation serves every screen and target:
`@serfab/health-core` → `readImportFile` / `previewImportFile` / `commitImportFile`.

All other formats (spreadsheets, screenshots, arbitrary files) are handled via the **assistant**, which converts them into canonical data and proposes a preview/approval plan.

### Canonical: Catalog file

A catalog export contains (names are illustrative; structure is canonical):

- `version` (integer)
- `exportedAtUtc` (ISO8601 string; may be omitted for hand-authored starter catalogs)
- `catalog`
  - `types[]`
  - `categories[]`
  - `items[]` (each may include `quantifiers[]`; may be empty/omitted for starter catalogs)
  - `bundles[]` (with member references; may be empty/omitted for starter catalogs)

### Canonical: Backup file

A backup export contains:

- `version` (integer)
- `exportedAtUtc` (ISO8601 string)
- `scope` (`whole-record` or `log-history`) — what the user asked for, so an import can say what it is
  about to restore and warn if a whole-record backup arrived without its documents
- `catalog` (taxonomy + bundles)
- `logs` (log entries, each carrying references to its documents when scope is `whole-record`)
- `documents` (metadata only: display name, media type, size, and the archive entry holding the bytes)
- `settings` (may be empty for now)

Imports apply **only what is present** (partial backups are allowed).

### Canonical: Whole-record archive

A whole-record backup **of a record that has documents** is a `.zip` holding:

- the canonical YAML file described above, and
- a `documents/` folder with one entry per document.

A whole-record backup of a record with **no** documents is a plain `.yaml` file — there is nothing to
put in an archive, and a readable text file is more useful than a zip around one. This is why the
container is chosen by content rather than declared: the user picks a *scope*, never a format.

**Archive entries are named by a fingerprint of their contents**, not by the document's display name.
Three things follow, and all three are the point:

- Two documents may share a display name without colliding, and a display name can hold characters
  that are not safe in a path.
- The same document attached to two entries is stored **once**.
- Import idempotency needs no separate rule for documents: re-importing finds the same bytes under the
  same name, so there is nothing to duplicate.

The display name the user sees lives in the YAML, beside the reference — never in the archive path.

## Running a whole-record backup

A device can only put a document in an archive if it has the bytes, and a device does not necessarily
hold every document in the record — it keeps the ones it added or opened. So a whole-record backup
**collects what it is missing first**, and that collecting is the slow part.

The rules this places on every device:

- **Say what it will cost, before starting.** If anything has to be collected, the user is told how
  many documents and how much data, and that a cadron holding them already would do the same job
  faster.
- **Never refuse.** A phone may always run a whole-record backup. The advice is advice. The user is
  offered three ways forward — proceed, **log history only** instead, or cancel — and nothing is
  decided for them.
- **Interrupted means no file.** A backup stopped part-way, by the user or by a failure, leaves no
  file at all. A half-written archive that someone later mistakes for a backup is worse than none.
- **Report the outcome honestly.** See Errors, below, for a document whose bytes could not be reached.

A device that already holds the documents — typically an always-on cadron — has little or nothing to
collect, which is the whole reason the advice points there.

## Backup as the way a record moves formats

A record can be left on an older format. A strand records a new schema version before applying it,
and the apply needs the members it knows about to be reachable; a record waiting on members that are
away, or that no longer exist, keeps running on the old schema (`docs/sereus-findings.md` §1).

That does **not** happen to an owner running alone. A record whose only member is one phone upgrades
in place, at once — tested on 2026-12-24 by installing a schema-2 build over a schema-1 record. An
earlier version of this section said the opposite, inferred from one test phone whose record held
members that had since gone away.

**Export, clear, import is the route out when a record is stuck, and it must stay lossless enough to
be one.** The user exports a backup, clears local data — which founds a fresh record on the current
format — and imports the backup back. Everything the backup carries survives; what it does not carry
is lost, which is why the whole-record scope exists and why the archive round trip is tested
byte-for-byte.

That makes a standing obligation on the format: **anything the app lets a user create must be
expressible in a backup.** A feature whose data a backup cannot carry is lost on the one path that
always works.

The app says so where the symptom appears — the Backup & Restore screen, when the record is behind —
rather than leaving the user to infer it from documents that will not attach.

## Backups of a record with more than one member

Once a guest can write (`logging.md` → Attribution), the obligation above reaches authorship:

- **A backup carries each entry's author**, and a restore puts it back. A provider's entry restored
  as the owner's would be a quiet falsification of the record — worse than losing the entry.
- **The author is part of an entry's identity on import.** `(timestampUtc, typeName, set(items))`
  alone would merge an owner's entry and a provider's that happen to share a time and a type, such as
  two comment-only notes about the same visit.
- **Restoring someone else's entries needs their proof, not the restorer's.** Once writes are signed
  (`docs/STATUS.md` → Write validity), the person restoring cannot sign on behalf of another member,
  so a backup has to carry each entry's original signature for the restore to replay. How, and what
  happens to an entry whose signature cannot be replayed, is part of that design and not settled.

Until attribution is implemented every entry's author is the owner, and none of this changes today's
format.

## Logs CSV export (stable header)

### Log entries CSV

- **Header**: `timestampUtc,type,category,item,quantifier,value,unit,comment`
- **Model**: one row per *entry × item × quantifier* (entries with multiple items/quantifiers span multiple rows)

Notes:
- CSV is export-only for logs in the MVP; direct CSV import is not part of the contract.
- CSV carries **log entries only**: no catalog of its own, and **no documents**. It is for someone who
  does not use the app, so the header above is stable and does not gain a column when documents exist.
  A user who wants a recipient to have the documents too shares those separately.

## Import behavior

### Preview-before-commit (required)

Before applying any import, the app shows a preview with:

- A scrollable list showing all records to import
- Summary data at end:
  - counts: **add / update / skip**
  - top warnings/errors (if any)
- explicit user choice: **confirm** or **cancel**

### Backup import modes

For **backup** imports, the app supports two user-intent modes:

- **Merge (default)**: idempotent import into existing local data (safe to re-run; does not duplicate).
- **Replace (optional)**: clear local data first, then import (device matches the backup more closely).

For **documents**, merge never destroys:

- a document in the archive that this device does not have is **added**;
- a document this device has that the archive does not mention is **kept**;
- a document present in both is left alone — identical contents mean identical archive entries, so
  there is nothing to reconcile.

Restoring a **log-history** backup never removes documents from entries it updates, even though that
backup names none. A backup that omits documents is not a statement that there are none.

### Idempotency / matching rules

Imports must be idempotent (re-importing does not multiply data).

- **String matching**: comparisons for user-defined names follow `rules.md` (case sensitivity / normalization policy).
- **Catalog item identity**: `(typeName, categoryName, itemName)`
- **Quantifier definition identity**: `(itemIdentity, quantifierName)`
- **Bundle identity**: `(typeName, bundleName)`
- **Log entry identity (MVP)**: `(timestampUtc, typeName, set(items))`
  - When a match exists, import **updates** differing values/comments rather than creating duplicates.
- **Document identity**: the document's **contents**. Two files with the same bytes are the same
  document however they are named, and the same file imported twice is stored once. This is the only
  identity in this contract that needs no name matching and no normalization policy.

### Missing taxonomy during log import

If an imported log references unknown types/categories/items, import must make the outcome explicit in the preview:

- either **create missing taxonomy** needed to represent the logs, or
- **skip** the affected rows with clear warnings.

## Errors

- Invalid format: show an error and abort.
- Partial success: show a summary (added/updated/skipped + failures) with the top reasons.
- **A document whose bytes cannot be reached** during a whole-record backup is **never silently
  omitted**. Either the backup stops (leaving no file), or it completes and names every document it
  could not include — and then it is not presented as a whole-record backup. A backup that quietly
  drops a lab result is the worst failure in this contract.
- **An archive missing an entry its YAML names** is reported on import, naming the documents affected.
  Everything else still restores; the entries keep their values and comments.

## Sharing / where exported files go

After export:

1. **Save to user-accessible storage** (Downloads on Android, Documents on iOS)
2. **Then** offer the system share sheet (cloud providers, email, etc.)
3. Show confirmation with file location, and for a backup its size

Rationale: users expect “export” to mean “saved to my device,” not “temporarily cached until shared.”

A whole-record archive can be far larger than anything else the app writes. Above a size the share
sheet cannot reasonably carry, step 2 is **skipped** rather than offered and failing: the file is
saved, its location is shown, and the user moves it themselves. Step 1 is never skipped.
