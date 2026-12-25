# Screens Plan (Web)

Thirteen screens, each with a stable name, its purpose, and how it relates to the phone's version. Where a
screen does the same job as on the phone, the mobile spec in `design/specs/mobile/screens/` is
authoritative for what it does, and only the differences are written here. A web-only screen has
its own spec.

| Screen | Route | Purpose | Variants | Relation to mobile |
|---|---|---|---|---|
| Join | Join | A browser with no record: start a new one, or join one elsewhere as a cadron, a borrowed machine or a guest | happy, error | **Web only** — `join.md` |
| GettingStarted | GettingStarted | First run of a new record: starter catalog from sereus.org, a catalog file, or from scratch | happy | Same job as the phone's first run (`mobile/global/general.md` → Starter catalogs & getting started) |
| LogHistory | LogHistory | Entries, newest first, with search and the document filter | happy, empty | Same job (`mobile/screens/log-history.md`). Shows each entry's author when it is not the owner's. Wide window: list and the open entry side by side |
| EditEntry | EditEntry | Create, edit, clone or read one entry, including its documents | happy, error | Same job (`mobile/screens/edit-entry.md`). Opens **read-only** for an entry the viewer may not alter; the owner may delete a guest's entry but not edit it (`domain/logging.md` → Who may change an entry). Attach by choosing or dropping a file; no camera |
| Graphs | Graphs | Saved graphs | happy, empty | Same job (`mobile/screens/graphs.md`) |
| GraphCreate | GraphCreate | Choose items and a range, make a graph | happy | Same job |
| GraphView | GraphView | One graph; can sit beside History | happy | Same job. Exports an image as a download rather than a share sheet |
| ConfigureCatalog | ConfigureCatalog | Types, categories, items, bundles | happy, empty, error | Same job (`mobile/screens/configure-catalog.md`). Owner only |
| EditItem | EditItem | Create or edit an item | happy, error | Same job. Owner only |
| EditBundle | EditBundle | Create or edit a bundle | happy, error | Same job. Owner only |
| Settings | Settings | Settings sections, and this browser's own section | happy | Same job, fewer sections (no Reminders, no Assistant). Adds *This browser*: whether it keeps the record, and *Finished with this computer* |
| BackupRestore | BackupRestore | Export and restore | happy, error | Same job (`mobile/screens/backup-restore.md`). A backup downloads as a file; a restore starts by choosing one. Owner only |
| SereusConnections | SereusConnections | The owner's machines, guests, invitations, reachability | happy, empty, error | Same job (`mobile/screens/sereus-connections.md`). Shows which machines keep the record and whose they are; ends a guest's access. Owner only |

Not on the web, for now: Assistant, ApiKeys, Reminders. A browser can start a record of its own
(story 03) as well as join one, so `Join` offers both and a new record continues to `GettingStarted`.

Notes
- Screen-specific requirements go in `screens/<screen-id>.md` (kebab-case). Only `join.md` exists so
  far; the rest inherit their mobile spec plus the differences above.
- Variants are fixture names under `mock/data/`, shared with the phone where the screen is shared.
