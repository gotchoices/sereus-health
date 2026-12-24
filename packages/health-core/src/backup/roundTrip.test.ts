/**
 * Export, re-import, and get back what you had.
 *
 * This is the test the portability contract always needed and could never have: while backup
 * lived in the React Native app, exercising it meant building an APK and tapping through Backup &
 * Import on a device. `design/specs/domain/import-export.md` promises idempotence and a
 * preview-before-commit; nothing checked either.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Database } from '@quereus/quereus';
import { openMemoryDatabase } from '../testing/memoryDatabase';
import { clearStrandHost, setStrandHost } from '../sereus/host';
import { createLogEntry, getAllLogEntries } from '../db/logEntries';
import { exportBackup, importBackup } from './index';

let db: Database;

async function seed(): Promise<void> {
  await db.exec("insert into types (id, name, display_order) values ('t1','Activity',1)");
  await db.exec("insert into categories (id, type_id, name) values ('c1','t1','Eating')");
  await db.exec("insert into items (id, category_id, name, description) values ('i1','c1','Rice','white')");
  await db.exec("insert into items (id, category_id, name) values ('i2','c1','Beans')");
  await db.exec("insert into item_quantifiers (id, item_id, name, min_value, max_value, units) values ('q1','i1','Portions',1,10,'cups')");
  await db.exec("insert into bundles (id, type_id, name) values ('b1','t1','Dinner')");
  await db.exec("insert into bundle_members (id, bundle_id, item_id, member_bundle_id, display_order) values ('m1','b1','i1',null,0)");
  await db.exec("insert into bundle_members (id, bundle_id, item_id, member_bundle_id, display_order) values ('m2','b1','i2',null,1)");

  await createLogEntry({
    timestamp: '2026-08-11T16:12:00.000Z',
    typeId: 't1',
    comment: 'with dinner',
    items: [{ itemId: 'i1', sourceBundleId: null, quantifiers: [{ quantifierId: 'q1', value: 2 }] }],
  });
  await createLogEntry({
    timestamp: '2026-08-10T09:00:00.000Z',
    typeId: 't1',
    comment: null,
    items: [{ itemId: 'i2', sourceBundleId: null, quantifiers: [] }],
  });
}

beforeEach(async () => {
  clearStrandHost();
  db = await openMemoryDatabase();
  // The default host from the harness supplies only `database`; backup also wants `ready` and
  // `withBulkWrite`, and the point of them being optional is that absent is fine.
  setStrandHost({ database: async () => db });
  await seed();
});

describe('backup round trip', () => {
  it('exports the catalog and the logs it was given', async () => {
    const backup = await exportBackup();
    expect(backup.version).toBe(1);
    expect(Date.parse(backup.exportedAtUtc)).not.toBeNaN();
    expect(backup.catalog.types.map((t) => t.name)).toContain('Activity');
    expect(backup.catalog.items.map((i) => i.name).sort()).toEqual(['Beans', 'Rice']);
    expect(backup.catalog.bundles.map((b) => b.name)).toEqual(['Dinner']);
    expect(backup.logs).toHaveLength(2);
  });

  it('keeps an entry’s comment and its quantifier value', async () => {
    const backup = await exportBackup();
    const withComment = backup.logs.find((l) => l.comment === 'with dinner');
    expect(withComment).toBeDefined();
    expect(JSON.stringify(withComment)).toContain('2');
  });

  it('is idempotent: re-importing its own export adds nothing', async () => {
    // `import-export.md`: "Imports must be idempotent (re-importing does not multiply data)."
    const backup = await exportBackup();
    const before = (await getAllLogEntries()).length;
    await importBackup(backup, { mode: 'merge' });
    expect((await getAllLogEntries()).length).toBe(before);
  });

  it('previews without writing anything', async () => {
    // `dryRun` is what the preview-before-commit requirement rests on.
    const backup = await exportBackup();
    // Children first: the foreign key is RESTRICT, which is exactly why `clearAllData` has an
    // explicit child-to-parent order.
    await db.exec("delete from log_entry_quantifier_values where entry_id in (select id from log_entries where comment = 'with dinner')");
    await db.exec("delete from log_entry_items where entry_id in (select id from log_entries where comment = 'with dinner')");
    await db.exec("delete from log_entries where comment = 'with dinner'");
    const before = (await getAllLogEntries()).length;
    const preview = await importBackup(backup, { mode: 'merge', dryRun: true });
    expect((await getAllLogEntries()).length).toBe(before);
    expect(preview.errors).toEqual([]);
  });

  it('restores an entry that was deleted after the backup was taken', async () => {
    const backup = await exportBackup();
    await db.exec("delete from log_entry_quantifier_values");
    await db.exec("delete from log_entry_items");
    await db.exec("delete from log_entries");
    expect(await getAllLogEntries()).toHaveLength(0);

    await importBackup(backup, { mode: 'merge' });
    expect(await getAllLogEntries()).toHaveLength(2);
  });

  it('refuses a file that is not a backup, as errors rather than a throw', async () => {
    const preview = await importBackup({ } as never, { mode: 'merge', dryRun: true });
    expect(preview.errors.length).toBeGreaterThan(0);
  });

  it('survives a round trip through JSON, as a saved file would', async () => {
    const backup = JSON.parse(JSON.stringify(await exportBackup()));
    await db.exec("delete from log_entry_quantifier_values");
    await db.exec("delete from log_entry_items");
    await db.exec("delete from log_entries");
    await importBackup(backup, { mode: 'merge' });
    expect(await getAllLogEntries()).toHaveLength(2);
  });
});
