---
id: documents
name: Documents
description: Files attached to log entries — lab reports, imaging readings, letters — and what the app owes the user about them.
---

Most of a medical record arrives as paper and PDFs: a lab report after a blood draw, a radiologist's
reading, a letter from a specialist. A **document** is one such file kept with the log entry it belongs
to, so the record holds both the numbers and the thing they came from. Story
[11](../../stories/mobile/11-documents.md).

## What a document is not

- **Not a second filing system.** A document has no folder, no path and no name of its own in a tree.
  It is found through its entry — by date, type, item or filter — because the entry already is the
  record's spine.
- **Not a version chain.** To revise a document, attach the new one and remove the old. The app keeps
  no history of replaced files.
- **Not where values live.** Lab *values* belong in quantifier values on the entry, where they can be
  graphed and correlated (`logging.md`). The document is the source, not the data.

## Entity

### Document (`log_entry_documents`)

A file attached to one log entry.

| Field | Type | Nullable | Description |
|------|------|----------|-------------|
| id | UUID | no | Stable identifier |
| entryId | UUID | no | The entry this belongs to |
| name | string | no | What to show the user. Not a path, and not unique. |
| mediaType | string | yes | IANA media type (e.g. `application/pdf`, `image/jpeg`) |
| size | integer | no | Bytes, as known when attached |
| content | blob reference | yes | The bytes. Null only between attaching and the bytes being stored. |
| addedAt | timestamp (ISO-8601 UTC) | no | When it was attached |

#### Relationships

- Document belongs to exactly one LogEntry.
- An entry has 0–N documents.

#### Validation / Constraints

- `size` must be at or below the app's limit for one document (see **Limits**), checked **before** any
  bytes are stored.
- `name` is required but **not unique within an entry**: two files may legitimately share a name, and
  nothing is ever overwritten. The UI distinguishes them by media type, size and when they were added.
- The bytes are stored **before** the row that names them is written, so no reader ever sees a
  reference to bytes that were never stored.

## Where the bytes are

Not in the row. The bytes are a large value the stack keeps outside the database and the row names by
reference. Three user-observable consequences, and they are the whole reason this document exists:

- **A document is kept wherever there is room for it**, which is not necessarily every machine that
  holds the entry. A device keeps the documents it added or opened; a machine with room for them keeps
  the ones it is made responsible for.
- **Until a second machine has taken a copy, there is exactly one** — on whichever device attached it.
  That is true however many machines hold the *entry*, because rows and documents travel differently.
- **The record works with one copy.** A reference backed by only its writer's copy still resolves; a
  reader that cannot reach that copy is told "not here yet", never shown a broken file.

### What the user must be able to see

For every attached document the app shows whether a copy exists beyond this device, and **never
presents "only here" as though it were "kept elsewhere too"**. A lab result that exists once, on a
phone, is one dropped phone from being gone, and the user is entitled to know that before they rely
on it.

The app reads this from the stack's own report of who holds the document: a second holder means a
second copy. It must **never wait indefinitely** for one. A record whose only machine is a phone will
never get a second copy, so the app shows "only on this device", says that plainly, and carries on —
it does not hang, and it does not call it an error. Adding a machine with room is the remedy, and
saying so is how the user learns what their cadre is for (story
[10](../../stories/mobile/10-networking.md)).

## Limits

- **One document** has a maximum size, refused before any bytes move, with the limit named in the
  refusal.
- **Imaging series are out of scope.** A CT or MRI series is hundreds of megabytes to gigabytes of
  DICOM. Keep the radiologist's written reading, which is what patient and doctors actually read, and
  note where the series itself can be obtained. The app does not promise to hold one.
- Reading a document the device does not have takes time and may fail; the UI shows it arriving and
  says so if it cannot be reached, rather than appearing to hang.

## Removal

- Removing a document from an entry removes it from the record on every machine, and the stack
  reclaims the bytes once no row references them.
- **Deleting a log entry deletes its documents**, on the same terms (`logging.md` → Deletion /
  integrity).
- Neither reaches copies made outside the record. The UI says so when the user removes something:
  anyone who was already given a copy keeps it, and a device may hold its own readable copy.

## Import / export

Documents travel with a **whole-record** backup and not with a log-history one; CSV never carries them.
How they are packaged, named inside the archive, and merged on import is `import-export.md`.
