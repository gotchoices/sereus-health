---
id: logging
name: Logging
description: Log entries, logged items, and recorded quantifier values (bundle expansion at log-time).
---

This covers the data model for what the user actually logs over time.

## Bundle expansion (key semantic rule)

When a user logs a Bundle, the system **expands** it into its member Items at log-time and stores those Items on the entry. This preserves historical accuracy if the bundle definition changes later.

Implications:

- Historical entries should not “change” when a bundle definition changes.
- Entries may retain an optional **source bundle** reference for UI grouping, but the logged facts are the Items.

## Entities

### LogEntry (`log_entries`)

One entry at a point in time, containing 0–N items and optional notes.

#### Fields

| Field | Type | Nullable | Description |
|------|------|----------|-------------|
| id | UUID | no | Stable identifier |
| typeId | UUID | no | Entry’s Type (single-type rule) |
| timestampUtc | DATETIME (UTC instant) | no | Absolute instant of the event; user-editable. The sort/correlation key. |
| eventUtcOffsetMinutes | integer | yes | Local UTC offset in effect where/when the entry was logged (local = UTC + offset). Used to display history in the originating zone. |
| comment | string | yes | Optional free-form note |
| authorMemberKey | string | yes | Which **member of the record** made this entry — the public half of that party's strand membership key. Null on entries written before attribution existed, and on a record with one member it is the owner's own. |

#### Relationships

- LogEntry belongs to Type
- LogEntry has many LoggedItems
- LogEntry has many QuantifierValues

#### Validation / Constraints

- **Single-type rule**: all LoggedItems in the entry must be for the same Type as `typeId`.
- **Items optional**: an entry may have 0 items (comment-only “note” entry).
- **Originating-zone display**: `timestampUtc` is the absolute instant (sort/correlate by it); `eventUtcOffsetMinutes` reconstructs the local wall-clock at the place/time of logging, so an event's local time never shifts as the user travels. See `rules.md` (Time).

---

## Attribution: whose entry this is

A record may have more than one member — the owner's own machines, and guests the owner admits
(`cadre.md`). Once a second party can write, "who recorded this" stops being obvious and starts
being part of the record. A clinician's observation and the owner's own note are different kinds of
fact, and the owner must be able to tell them apart without remembering.

- **Every entry names its author**, as the member key of the party that wrote it. The app resolves
  that key to a name for display; the key is what is stored, because a display name is a preference
  and can change.
- **The author is the writer, not the subject.** An entry a provider makes about the owner is the
  provider's entry. It is in the owner's record and about the owner, and the provider made it.
- **Attribution is set by the writing member, not chosen by the user.** It is not an editable field,
  and no member may write an entry attributed to another.
- **An entry with no author is the owner's.** Entries predate attribution; a record with one member
  has only ever had one possible author. Readers treat null as the owner rather than as unknown.

### Who may change an entry

The rule the record enforces, not merely what a screen offers:

- **A member may create entries.** Any member — the owner, or a guest.
- **A member may alter or delete only entries it authored.** A guest cannot change the owner's
  entries, and one guest cannot change another's.
- **The owner may delete any entry in the record, whoever authored it**, including a guest's. It is
  the owner's record. Deleting is not the same as altering: the owner cannot rewrite what a provider
  said and leave it attributed to them.
- **A member may be given full permissions** (planned). Catalog management is the owner's for now, and
  the rules above treat every member who is not the owner as a guest. The intent is that the owner can
  grant an invited party the same rights as their own — the stack allows it, since only this schema
  limits what a member writes — so these rules should be read as "a guest's" rules, not "a
  non-owner's".
- **Ending a member's access does not remove what they wrote.** Access and persistence are separate:
  revocation stops them reading and writing from then on; their entries remain part of the record
  until the owner deletes them.

These are **validity rules, not permissions**. A write that breaks one is not an action the stack
declines to offer a user interface for — it is an invalid write, and a correct member rejects it
whatever software proposed it. The owner's record is therefore not protected by the guest's app
behaving, which is the only form of protection worth having from software the owner does not
control.

### How the record enforces it

The stack provides what this needs; health's schema does not use it yet.

There is no ambient "who is writing" in a strand: Optimystic checks nothing about who commits a row
(`sereus/docs/strands/admission.md` → "Nothing is checked when a transaction commits"). Authorship is
instead **proved by the row itself**. The writer signs a digest of the row, supplies its public key and
the signature as Quereus **mutation context** (`with context (…)` declared on the table, values given
per write), and a `CHECK` constraint verifies both — that the signature is good, and that the key
belongs to an author permitted to make that change:

    verify(digest(<the row's fields>), context.<Signature>, context.<Key>, 'ed25519')

Because the check is in the schema, every member evaluates it, and a correct member rejects a write
that fails it whatever software proposed it. That is "right makes right": not prevention, but an
invalid write that honest machines refuse.

The worked example is `sereus/schemas/chat.qsql`, an *app* schema doing exactly this. Its `Message`
table carries the author (`ParticipantId`), declares `with context (ParticipantKey, ParticipantSignature)`,
verifies the signature against a key the participant registered in the app's own `ParticipantKey`
table, and refuses edits outright (`check on update, delete (false)`). `sereus/schemas/strand.qsql`
uses the same idiom for membership, including reading the **pre-transaction** snapshot
(`committed.<table>`) so a key seated in the same transaction cannot authorize itself.

Health's version differs from chat's in one way that matters: entries **can** be edited and deleted,
by their author, and deleted (but not edited) by the owner. See STATUS for the design questions that
raises; until it is built, a guest is trusted not to misbehave, and the app should say so plainly to
anyone admitting one.

---

### LoggedItem (`log_entry_items`)

An Item present in a LogEntry. Bundles do **not** appear here as bundle references—only Items.

#### Fields

| Field | Type | Nullable | Description |
|------|------|----------|-------------|
| logEntryId | UUID | no | Parent entry |
| itemId | UUID | no | Logged Item |
| sourceBundleId | UUID | yes | If present, item came from expanding this bundle (display/grouping hint) |

#### Relationships

- LoggedItem belongs to LogEntry
- LoggedItem references Item
- LoggedItem optionally references Bundle (as “source” only)

#### Validation / Constraints

- No duplicates within an entry: `(logEntryId, itemId)` unique.
- Enforce the single-type rule by validating `itemId`’s Type matches the entry’s Type.

#### Keying

- **Recommended (matches prior implementation)**: primary key = `(logEntryId, itemId)`
- Alternative: add a surrogate `id` column and keep `(logEntryId, itemId)` unique

---

### QuantifierValue (`log_entry_quantifier_values`)

Optional numeric values recorded for a specific Item’s QuantifierDefinition in a specific LogEntry.

#### Fields

| Field | Type | Nullable | Description |
|------|------|----------|-------------|
| logEntryId | UUID | no | Parent entry |
| itemId | UUID | no | Which item the value applies to |
| quantifierDefinitionId | UUID | no | Which Item quantifier definition |
| value | number | no | Numeric value |

#### Relationships

- QuantifierValue belongs to LogEntry
- QuantifierValue references Item
- QuantifierValue references QuantifierDefinition

#### Validation / Constraints

- One value per quantifier per item per entry: `(logEntryId, itemId, quantifierDefinitionId)` unique.
- `quantifierDefinitionId` must belong to `itemId`.
- If QuantifierDefinition has min/max, `value` must be within that range.

#### Keying

- **Recommended (matches prior implementation)**: primary key = `(logEntryId, itemId, quantifierDefinitionId)`
- Alternative: add a surrogate `id` column and keep `(logEntryId, itemId, quantifierDefinitionId)` unique

## Import/export implications (high-level)

- Logs are exportable as **CSV** for external analysis/sharing (see `import-export.md`).
- Canonical import/export of logs uses the app’s canonical YAML structures (see `import-export.md`).

## Deletion / integrity (high-level)

- Deleting a LogEntry deletes its LoggedItems, QuantifierValues and Documents. Removing a document
  does not reach copies already shared outside the record (see `documents.md` → Removal).
- Taxonomy lifecycle is managed to preserve history (rename scope, retire/hide vs hard delete): see `rules.md`.


