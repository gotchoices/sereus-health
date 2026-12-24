/**
 * Every shared query still matches the schema.
 *
 * Schema drift is mostly covered already, and by better means: `openMemoryDatabase` applies the
 * real `design/specs/domain/schema.qsql`, so any test that runs a query runs it against the
 * canonical tables, and a renamed column breaks that test. What is NOT covered is a query whose
 * code path no test reaches — it can name a column that no longer exists and nothing says so until
 * a phone opens the screen that uses it.
 *
 * `queries.ts` is where that risk concentrates, because its whole purpose is to be shared with
 * `test/stack/bench.mjs`, which imports the text and times it without asserting anything about it.
 * Preparing each constant costs nothing and closes the gap for all of them at once, including any
 * added later: the list below is derived from the module's exports rather than written out, so a
 * new constant is covered the day it appears.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Database } from '@quereus/quereus';
import { openMemoryDatabase } from '../testing/memoryDatabase';
import { clearStrandHost } from '../sereus/host';
import * as QUERIES from './queries';

let db: Database;

beforeEach(async () => {
  clearStrandHost();
  db = await openMemoryDatabase();
});

/** Every exported SQL string, by export name. Functions are called with a representative argument. */
function allQueries(): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [name, value] of Object.entries(QUERIES)) {
    if (typeof value === 'string') out.push([name, value]);
    // `historyItems(scope)` takes a SQL fragment, not a label: `logEntries.ts` passes either an
    // empty string (every entry) or a `WHERE … IN (?)` clause (one page of them). Both shapes are
    // prepared, because an unscoped and a scoped history are different statements.
    else if (typeof value === 'function') {
      const build = value as (s: string) => string;
      out.push([`${name}('')`, build('')]);
      out.push([`${name}(scoped)`, build('WHERE lei.entry_id IN (?, ?)')]);
    }
  }
  return out;
}

describe('shared queries', () => {
  it('exports something to check', () => {
    expect(allQueries().length).toBeGreaterThan(0);
  });

  it.each(allQueries())('%s prepares against the canonical schema', async (_name, sql) => {
    const stmt = await db.prepare(sql);
    await stmt.finalize();
  });
});
