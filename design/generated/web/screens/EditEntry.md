---
provides:
  - screen:web:EditEntry
needs:
  - schema:logging
  - schema:taxonomy
dependsOn:
  - design/stories/web/01-desktop.md
  - design/specs/web/screens/index.md
  - design/specs/web/navigation.md
  - design/specs/web/global/general.md
  - design/specs/web/global/ui.md
  - design/specs/mobile/screens/edit-entry.md
  - design/specs/mobile/global/general.md
  - design/specs/domain/logging.md
  - design/specs/domain/documents.md
---

# EditEntry (web) — consolidation

The phone's entry editor (`design/specs/mobile/screens/edit-entry.md`) does the same job. On the web
it opens in History's right pane (`LogHistory.md`), in modes new, edit and clone.

## Content, top to bottom

- **Header** — "New entry", "Entry" or "Clone of an entry"; on narrow windows a link back to History.
- **Type** — one chip per Type from `entryEditor.typeStats()`, most used first; the entry's own type
  selected. Single-type rule: changing type clears the items.
- **Items** — each selected item with its category, and an input per quantifier it defines, showing
  the recorded value. Adding items arrives with the item picker in a later slice.
- **When** — date and time in the viewer's own zone, as the phone edits them ("create/edit in the
  device's current local timezone" — `mobile/global/general.md` → Time). History *displays* the
  originating zone; editing does not. Clone resets it to now.
- **Comment** — a textarea that grows with what is typed; long notes are the point of a keyboard.
- **Documents** — the section and its place in the form, last.
- **Save** — primary; **Ctrl+Enter / ⌘+Enter** does the same. **Esc** leaves without saving.

## Data

- `entryEditor.load(mode, entryId)` gives the draft; `entryEditor.typeStats()` the Type chips.
- The mock now opens the entry History listed (`history-editor.contract.test.ts`).

## Saving — not in step 2

There is no write through the model yet: the phone saves through `apps/mobile/src/sync/pendingChanges`,
which is app-side and bound to AsyncStorage. On the fixtures nothing is saved anyway, so the form says
so plainly — "Sample data: changes here are not saved" — and Save is disabled. A save path the web can
share is needed before step 3 (recorded in `design/specs/web/STATUS.md`).

## Documents — not in step 2

The fixtures carry no documents and the model lists none for an entry (the phone reads them through
app-side `data/entryDocuments`). The section is present and says documents arrive when this browser
keeps a record. Attaching will take a chosen or dropped file (`global/general.md` → Files).

## States

Loading · loaded · error ("This entry could not be opened", with a link back to History) · read-only
(an entry the viewer may not alter) — the last waits on attribution.
