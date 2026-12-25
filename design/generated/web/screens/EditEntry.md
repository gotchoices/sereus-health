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
- **Items** — each selected item with its category, a remove (×), and an input per quantifier it
  defines, showing the recorded value. Below them the **item picker**, the phone's add-item ComboField
  for a keyboard (`ItemPicker.svelte`): typing filters the Type's items and bundles (most used first,
  bundles badged 📦), ↑/↓ move, Enter adds, Esc closes the list. A name that does not exist offers
  **Create**, which opens an inline draft — name, category (pick or type a new one), and optionally one
  quantifier (name, min, max, units) — and adds the item to the catalog and to the entry
  (`entryEditor.createInlineItem`, idempotent by category and name). Changing Type with items added
  asks first, then clears them.
- **When** — date and time in the viewer's own zone, as the phone edits them ("create/edit in the
  device's current local timezone" — `mobile/global/general.md` → Time). History *displays* the
  originating zone; editing does not. Clone resets it to now. Quick **Now · −1h · Yesterday** buttons,
  as on the phone.
- **Comment** — a textarea that grows with what is typed; long notes are the point of a keyboard.
- **Documents** — the section and its place in the form, last.
- **Save** — primary; **Ctrl+Enter / ⌘+Enter** does the same. **Esc** leaves without saving.

## Data

- `entryEditor.load(mode, entryId)` gives the draft; `entryEditor.typeStats()` the Type chips.
- The mock now opens the entry History listed (`history-editor.contract.test.ts`).

## Saving

Save and Delete go through the core's save queue (`entryEditor.submit`), which journals the change in
this browser and writes it in the background, as on the phone; the pane then shows the entry, and
History reads again when the change lands. Enabled once a Type and a time are set and the entry has an
item or a comment (an entry may have no items — `domain/logging.md`). On the fixtures nothing is saved,
so the form says so and Save is disabled.

## Documents — not in step 2

The fixtures carry no documents and the model lists none for an entry (the phone reads them through
app-side `data/entryDocuments`). The section is present and says documents arrive when this browser
keeps a record. Attaching will take a chosen or dropped file (`global/general.md` → Files).

## States

Loading · loaded · error ("This entry could not be opened", with a link back to History) · read-only
(an entry the viewer may not alter) — the last waits on attribution.
