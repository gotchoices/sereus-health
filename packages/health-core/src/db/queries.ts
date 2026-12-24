/**
 * The SQL the app actually runs, as named constants.
 *
 * These were inline template literals inside the functions that use them, which was fine until
 * something outside the app needed the same text: `test/stack/bench.mjs` times health's slowest
 * screens against real stack versions, and had 24 query shapes copy-pasted from `src/db`, labelled
 * by the screen they came from, with nothing checking they still matched. A benchmark measuring a
 * query the app stopped running is worse than no benchmark — it reports a number for something
 * nobody does.
 *
 * So: one copy. The functions below use these, and the bench imports them. A query the app
 * changes is a query the bench times.
 *
 * Only the queries the bench actually measures live here. A query nothing outside the module needs
 * stays inline, where it is easier to read beside its result mapping.
 */

/** Types with how many entries use each, most-used first — the EditEntry type picker. */
export const TYPES_WITH_USAGE = `
    SELECT
      t.id,
      t.name,
      count(e.id) as usageCount
    FROM types t
    LEFT JOIN log_entries e ON e.type_id = t.id
    GROUP BY t.id, t.name
    ORDER BY usageCount DESC, t.name ASC
  `;

/** Every item of a Type, with its category — the EditEntry item picker. */
export const ITEMS_FOR_TYPE = `
    SELECT i.id AS itemId, i.name AS itemName, c.id AS categoryId, c.name AS categoryName
    FROM items i
    JOIN categories c ON c.id = i.category_id
    WHERE c.type_id = ?
  `;

/** How often each item of a Type has been logged. */
export const ITEM_USAGE_FOR_TYPE = `
    SELECT lei.item_id AS id, count(*) AS n
    FROM log_entry_items lei
    JOIN items i ON i.id = lei.item_id
    JOIN categories c ON c.id = i.category_id
    WHERE c.type_id = ?
    GROUP BY lei.item_id
  `;

/** Bundles of a Type. */
export const BUNDLES_FOR_TYPE = `
    SELECT b.id AS bundleId, b.name AS bundleName FROM bundles b WHERE b.type_id = ?
  `;

/** How often each bundle of a Type has been logged. */
export const BUNDLE_USAGE_FOR_TYPE = `
    SELECT lei.source_bundle_id AS id, count(*) AS n
    FROM log_entry_items lei
    JOIN bundles b ON b.id = lei.source_bundle_id
    WHERE b.type_id = ?
    GROUP BY lei.source_bundle_id
  `;

/** Every entry with its type, newest first — the History list. */
export const HISTORY_ENTRIES = `
    SELECT e.id, e.timestamp, e.type_id AS typeId, t.name AS typeName, e.comment,
           e.event_utc_offset_minutes AS eventUtcOffsetMinutes
    FROM log_entries e JOIN types t ON t.id = e.type_id
    ORDER BY e.timestamp DESC
  `;

/**
 * The items of entries, with their category and source bundle.
 *
 * `scope` is the `WHERE lei.entry_id IN (…)` clause for one page, or empty to scan every row.
 * Taking it as a parameter keeps the one join in one place rather than two near-identical copies.
 */
export function historyItems(scope: string): string {
  return `SELECT lei.entry_id AS entryId, i.id AS itemId, i.name AS name,
            c.id AS categoryId, c.name AS categoryName,
            lei.source_bundle_id AS sourceBundleId, b.name AS sourceBundleName
     FROM log_entry_items lei
     JOIN items i ON i.id = lei.item_id
     JOIN categories c ON c.id = i.category_id
     LEFT JOIN bundles b ON b.id = lei.source_bundle_id
     ${scope}
     ORDER BY i.name ASC`;
}
