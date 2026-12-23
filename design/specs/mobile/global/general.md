## Sereus Health – General (Mobile)

Cross-cutting behaviors that apply across multiple screens and features.

### First-run / empty database posture

- First-run may start with an **empty database** (no seeded catalog rows and no log entries).
- When empty, primary screens should present a clear “Get started” path:
  - import a starter catalog, or
  - create the first catalog entries manually.

### Starter catalogs & getting started

On first run (empty database), the app presents a clear “get started” choice — see story `01-exploring.md`. Three paths:

- **Import from sereus.org**: browse the catalogs published at `sereus.org/health` and pick one by size (**Minimal / Small / Medium / Large** — progressively more food items). The app fetches the chosen canonical catalog and imports it, with preview-before-commit per `import-export.md`.
- **Import from a file**: open a canonical catalog file (`.yaml` / `.yml` / `.json`) from device storage via the OS file picker, then import it (preview-before-commit).
- **Start from scratch**: skip importing and begin creating catalog entries by hand.

Catalogs are **fetched, not bundled** — `sereus.org/health` is the single source of truth, so catalogs can be updated without an app release. When offline, “Import from sereus.org” is unavailable; “Import from a file” and “Start from scratch” still work.

### Time and timestamps (UX rules)

- **Store** each entry’s timestamp as a UTC instant, plus the local offset in effect where/when it was logged.
- **Display** entries in their originating timezone (the zone they were logged in), not the viewer’s current device zone, so times don’t shift when you travel.
- **Create/edit** in the device’s current local timezone; convert back to UTC (with the current offset) for storage.

### Shared UI conventions

- **Inline creation (app-wide)**: wherever a screen asks the user to *select* a catalog entity (a Type, Category, Item, bundle member, or quantifier), it must also let the user *create* one on the fly — typically via a “+ Create ‘<typed name>’” row in the picker — without leaving the current task. The new entity is persisted to the catalog immediately and selected. Explicit bulk management still lives in the Catalog screens.
- **Reusable selection list**: a shared list picker that supports optional filtering and single/multi-select, reused across screens.
- **Shared dialogs/toasts**: confirmation dialogs and transient notifications are shared components/styles, not one-offs.
- **Bottom tab bar**: when present, it is visually pinned to the bottom of the screen; scrollable content must not push it upward (content area scrolls above it).

### Filters (search toggles)

For screens that expose a toggleable search/filter bar:

- Tapping the search icon **reveals** the filter input.
- Typing into the input **filters the list live**.
- Tapping the search icon again **hides** the filter input.
- When hidden, the **typed filter value is retained**, but the **list is not filtered**.
- Re-opening the filter input restores the previous value and **re-applies** filtering (until the value is cleared).

### Date/time picker guidance

- Use platform-native date/time picker UX; keep picker presentation consistent (modal/inline with confirm/cancel).

### Documents

Documents attached to log entries (`../domain/documents.md`).

- **Keep mark (app-wide)**: wherever a document is listed, it carries a mark saying whether a copy
  exists beyond this device. Two states, and only two: **kept elsewhere too** and **only on this
  device**. Reuse the sync vocabulary History already uses for entries — the same icons, the same
  accessibility wording — so the user learns one language, not two.
- **Never dress one state as the other.** "Only on this device" is shown as itself, calmly, not as an
  error and not as a spinner that never resolves. A record whose only machine is a phone stays in that
  state for ever and that is not a failure; it is the reason to add a cadron.
- **Size limit**: one document may be at most **25 MB**. Refuse above it *before* any bytes move and
  name the limit in the refusal. The assistant's attachment path (`global/assistant/attachments.md`)
  currently enforces **no** limit at all, which is its own gap: both are "a file the user handed the
  app", so they should share one constant and one refusal wording once the assistant gains one.
- **Opening**: hand the file to the platform rather than rendering it in-app — the pattern GraphView
  and BackupRestore already use for a graph and a backup. An image may be shown inline where that is
  cheaper than a hand-off.
- **Arriving**: a document this device does not hold yet shows that it is being fetched, and says so if
  it cannot be reached. It never simply appears to hang.
- **Removing**: always say that copies already shared elsewhere are not reached, as retiring a catalog
  item always says what it does to history.

### Teaching Sereus's vocabulary

The app uses Sereus's own words — **cadre**, **cadron**, **cohort**, **claim**, **guest** — rather than
inventing softer ones, because the user will meet them again in Sereus itself. The rule is *introduce
once, then simply use*:

- The **first** place a term appears in a flow, it comes with a short plain-language gloss, inline: "the
  machines that keep your record are your **cadre**, and each one is a **cadron**."
- **Afterwards it is just used.** Do not re-explain it on every screen; a glossed term that keeps
  apologising for itself reads as jargon the app is embarrassed by.
- A gloss is **one clause, not a paragraph**, and never a modal of its own.
- Where the app's word differs from Sereus's on purpose — **guest**, for a party admitted to the user's
  strand — the gloss ties the two together once, so the user is not surprised later.

### Assistant
 The assistant UX is implemented as a reusable component: see [`mobile/components/assistant.md`](../components/assistant.md).
- Initial implementation: **screen-only**, accessible from the global menu (bottom tab bar), not an overlay.
