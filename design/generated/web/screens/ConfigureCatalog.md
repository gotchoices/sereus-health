---
provides:
  - screen:web:ConfigureCatalog
needs:
  - schema:taxonomy
  - schema:bundles
dependsOn:
  - design/specs/web/screens/index.md
  - design/specs/web/navigation.md
  - design/specs/web/global/general.md
  - design/specs/web/global/ui.md
  - design/specs/mobile/screens/configure-catalog.md
  - design/specs/domain/taxonomy.md
  - design/specs/domain/bundles.md
---

# ConfigureCatalog (web) — consolidation

The phone's catalog screen (`design/specs/mobile/screens/configure-catalog.md`) does the same job.
Owner only (`navigation.md`); a guest who reaches it is told it is not available to a guest.

## Layout

- **Header** — "Catalog", a search field, and **Add** for the current view (→ `EditItem` or
  `EditBundle`, `/catalog/items/new` or `/catalog/bundles/new`, with the type carried along).
- **Type** — one chip per Type, the first selected by default.
- **View** — Items · Categories · Bundles.
- **List** — for the selected type and view:
  - **Items**, grouped under their category, each with a mark when it has quantifiers; a row links
    to `EditItem`.
  - **Categories**, with item counts; retired ones dimmed and labelled.
  - **Bundles**, with how many items each holds; a row links to `EditBundle`.
- Type and view live in the address (`?type=Activity&view=bundles`), so Back, reload and a shared
  link return to the same place. The search text does not.

## Data

`catalog.overview()` for types, items and bundles; `catalog.categories(type)` for the categories view.

## Search

Filters the visible view as you type, by item name or category (items), category name, or bundle name.

## States

Loading · loaded · error (with **Try again**) · empty: no types yet — the phone's "Get started"
(`mobile/global/general.md` → Starter catalogs), which on the web is `GettingStarted` (`/start`).
A type with nothing in the current view says so and offers **Add**.

## Not in step 2

Creating, renaming, retiring or deleting anything — the editors are placeholders and nothing is saved
on the fixtures. Adding a Type, import and export arrive with writing.
