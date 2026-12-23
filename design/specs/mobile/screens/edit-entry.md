# EditEntry Screen Spec

## Purpose
Single-screen form to create, edit, or clone a log entry — optimized for fast daily logging
(stories `02-daily.md`, `03-configuring.md`, `04-cloning.md`).

## Invariants
- **Modes**: new / edit / clone. Clone copies the entry but resets the timestamp to now.
- **Single-type per entry** (`domain/rules.md`): all of an entry's items are one Type. The user picks
  items across that Type's categories, plus optional bundles.
- **Inline creation**: items — and, as needed, their category and quantifiers — can be created on the
  fly while logging (see the inline-creation policy in `global/general.md`).
- **Timestamp** defaults to now and is editable (device zone; stored per `global/general.md` · Time).
- **Quantifiers** are optional; shown for selected items that define them.
- **Documents** are optional; an entry may carry 0–N (`domain/documents.md`, story `11-documents.md`).

## Documents section

A **Documents** section sits after Comment — last, because logging is the fast path and attaching is
not part of it.

- **Add** offers two routes: a file already on the device, and the camera for paper. Both already exist
  for the assistant (`global/assistant/attachments.md`); this is the same capture, kept in the record.
- Each attached document shows its **name**, its **size**, and a **keep mark** (see
  `global/general.md` · Documents) saying whether a copy exists beyond this device.
- **Tapping** one opens it. The app does not render documents itself: it hands the file to whatever the
  platform uses to view that type, the way GraphView and BackupRestore already hand over a file.
- **Removing** one explains that copies already shared elsewhere are not reached, then removes it.
- A document **over the size limit is refused before any bytes move**, naming the limit.
- An entry with **no items at all** but a document, a date and a comment is valid — that is how a
  record keeps something that did not happen on a date (an advance directive, an insurance card).

In **clone** mode, documents are **not** copied: a clone is a new occurrence of the same kind of event,
not the same paperwork. Items, bundles, quantifiers and comment are copied as before.

Layout, pickers, ordering, and empty states are inferred from the stories, `domain/*`, and `global/*`
— see the generated consolidation. Keep this file to what the stories don't already imply.
