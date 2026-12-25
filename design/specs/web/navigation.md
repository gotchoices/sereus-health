# Navigation (Web)

The **user-visible** structure of the web app: what can be reached, by whom, and how the user moves.
Derived from `design/stories/web/` (01 the owner at a desktop, 02 a provider, 03 starting on the
web). Screens are listed in `screens/index.md`; what a desktop changes is in `global/general.md`.

## Who is using it

What a person can reach depends on how this browser is part of the record:

| Viewer | Is | Reaches |
|---|---|---|
| **No record yet** | A browser in no cadre and no record | `Join` only — which starts a new record or joins one |
| **Owner** | One of the owner's own cadrons, keeping the record | Everything below |
| **Owner, borrowed computer** | One of the owner's machines that keeps none of the record (`docs/sereus-findings.md` §4) | Everything below, but only while another of the owner's machines is reachable |
| **Guest** | A member of someone else's record, admitted by its owner | History, entries, graphs, and this browser's own settings |

Until this browser has a record — one it started or one it joined — every address leads to `Join`.
Typing or bookmarking an address never grants anything by itself.

## Sections (single source of truth)

A navigation rail runs down the left side of a wide window and becomes a menu button on a narrow one.

| Section | Root | Owner | Guest |
|---|---|---|---|
| History | `LogHistory` | ✓ | ✓ |
| Graphs | `Graphs` | ✓ | ✓ |
| Catalog | `ConfigureCatalog` | ✓ | — |
| Settings | `Settings` | ✓ | This browser only |

The rail also shows **whose record this is** and, for a guest, that they are a guest — so a clinician
moving between patients' records always knows which one is open.

## What lives under each section

- **A new record** — starting one from `Join` continues to `GettingStarted`, then History.
- **History** — `LogHistory`. Opening an entry shows `EditEntry` beside the list on a wide window, in
  place of it on a narrow one. New and cloned entries open the same way.
- **Graphs** — `Graphs`, then `GraphCreate` or `GraphView`. A graph can be kept open beside History.
- **Catalog** — `ConfigureCatalog`, then `EditItem` or `EditBundle`.
- **Settings** — `Settings`, then `BackupRestore` and `SereusConnections`. Settings also holds this
  browser's own section: whether it keeps the record, and *Finished with this computer*.

Not on the web, for now: `Assistant` and `ApiKeys` (no web story uses them), `Reminders` (a
notification nudge belongs to the device in your pocket).

## Addresses

Every screen has its own address, so the browser's Back and Forward work, a reload stays where it
was, and a link can be shared between the owner's own browsers.

| Route | Path |
|---|---|
| `Join` | `/join` |
| `GettingStarted` | `/start` |
| `LogHistory` | `/history` |
| `EditEntry` | `/history/new`, `/history/<entry>`, `/history/<entry>/clone` |
| `Graphs` | `/graphs` |
| `GraphCreate` | `/graphs/new` |
| `GraphView` | `/graphs/<graph>` |
| `ConfigureCatalog` | `/catalog` |
| `EditItem` | `/catalog/items/new`, `/catalog/items/<item>` |
| `EditBundle` | `/catalog/bundles/new`, `/catalog/bundles/<bundle>` |
| `Settings` | `/settings` |
| `BackupRestore` | `/settings/backup` |
| `SereusConnections` | `/settings/sereus` |

Mock variants are chosen with `?variant=<name>` on any address, matching the phone's
`health://screen/<Route>?variant=<name>` (`design/specs/mobile/global/deep-links.md`), so the same
scenario tooling drives both.

### Arriving from an invitation link

An invitation is shared as a link, `https://sereus.org/health/invite/<token>`. Where the phone app is
installed that link opens it (`deep-links.md` §2); everywhere else it opens in a browser, and the
mobile spec notes it "needs an invite landing page". **`Join` is that page:** arriving from such a
link opens `Join` with the invitation already filled in, so a provider who has never heard of Sereus
taps one link and reads what they are being invited to.

The web has no "open the app" the way a phone does; its equivalent is that the link's address leads
to the web app. So the same link works everywhere — the phone app where installed, the web app
otherwise — provided the hosted web app answers, or forwards, `/health/invite/<token>`. A
self-hosted copy accepts the same token at its own `/join?invite=<token>`, and on `Join` by paste.

## Navigation rules

- The browser's Back and Forward move through the screens visited, across sections.
- Leaving an entry with unsaved changes asks first.
- A guest who reaches an owner-only address (a shared link, say) is told it is not available to a guest
  rather than shown an empty screen.
