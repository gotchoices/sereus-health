---
provides:
  - screen:web:LogHistory
needs:
  - schema:logging
dependsOn:
  - design/stories/web/01-desktop.md
  - design/specs/web/screens/index.md
  - design/specs/web/navigation.md
  - design/specs/web/global/general.md
  - design/specs/web/global/ui.md
  - design/specs/mobile/screens/log-history.md
  - design/specs/mobile/global/general.md
  - design/specs/domain/logging.md
---

# LogHistory (web) — consolidation

The phone's History (`design/generated/mobile/screens/LogHistory.md`) does the same job; this records
what differs on a desktop and what step 2 builds.

## Layout

Two panes on a wide window (`global/general.md` → A wide window):

- **Left, the list** — fixed width (about 420px), scrolls on its own. Header: "History" and a primary
  **New entry** button (→ `EditEntry`, `/history/new`).
- **Right, the open entry** — `EditEntry` for the selected row; with none selected, a short hint ("Pick
  an entry to read it here, or start a new one").
- Below ~900px wide: one pane at a time. `/history` shows the list, `/history/<entry>` the entry, with a
  link back to History.

## The list

Newest first, grouped under day headers by the entry's **originating** local date.

Each row (the phone's compact card, given more room):

- Type badge in the type's accent color · time · clone action (→ `/history/<entry>/clone`).
- Items, comma-separated, "+N more" after five (a desktop fits more than the phone's three).
- Comment, one line, truncated.
- A paperclip with a count when the entry carries documents — an indicator, not a button.
- The selected row is highlighted; rows are links, so Back/Forward and middle-click behave.

### Time

Shown in the zone the entry was made in: `originatingWallClock(timestamp, eventUtcOffsetMinutes)`
formatted with `timeZone: 'UTC'`. Where the entry's offset differs from the viewer's offset at that
instant, a quiet hint follows the time (`formatUtcOffset`, e.g. "UTC+1"). With no offset recorded, the
viewer's zone. (`mobile/global/general.md` → Time and timestamps.)

## Data

- `healthModel().logHistory.page(cursor)` — first page on load, the next when the list scrolls near
  its end. The fixtures answer everything in one page.
- `logHistory.documentCounts(ids)` for the paperclips of the page just loaded.

## States

- **Loading** — a quiet "Loading…" in the list pane.
- **Error** (`?variant=error`) — "History could not be loaded" and **Try again**.
- **Empty** — the fixture's "empty" record is a first run with one welcome note, so it shows that note.
  A truly empty list says "No entries yet" with **New entry**.

## Not in step 2

The filter bar and *With documents* toggle, export, and author labels (attribution is not in the
schema yet). Each arrives with the step that gives it data.
