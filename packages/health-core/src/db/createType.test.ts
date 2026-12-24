/**
 * Creating a Type by hand.
 *
 * Until this existed a catalog could only arrive by import: every other catalog screen starts from
 * a Type, so an owner who chose "Start from scratch" had nowhere to begin.
 *
 * Not a contract test, deliberately. The mock catalog answers reads from fixtures and accepts
 * writes without keeping them, so "the Type is there afterwards" is not a statement both
 * implementations can make. What is worth pinning is the live behaviour the UI leans on: the
 * duplicate rule, and that the name is stored as typed.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Database } from '@quereus/quereus';
import { openMemoryDatabase } from '../testing/memoryDatabase';
import { clearStrandHost } from '../sereus/host';
import { createType, getTypes } from './catalog';

let db: Database;

beforeEach(async () => {
  clearStrandHost();
  db = await openMemoryDatabase();
});

describe('createType', () => {
  it('creates a type that the catalog then lists', async () => {
    await createType('Medication');
    expect(await getTypes()).toContain('Medication');
  });

  it('keeps the name as typed', async () => {
    await createType('Blood Pressure');
    const row = await db.get("select name from types where lower(name) = 'blood pressure'");
    expect(row?.name).toBe('Blood Pressure');
  });

  it('trims surrounding whitespace rather than storing it', async () => {
    await createType('  Sleep  ');
    expect(await getTypes()).toContain('Sleep');
  });

  it('refuses a name already taken, whatever its case', async () => {
    await createType('Activity');
    await expect(createType('activity')).rejects.toThrow('duplicate-name');
    await expect(createType('ACTIVITY')).rejects.toThrow('duplicate-name');
    expect((await getTypes()).filter((n) => n.toLowerCase() === 'activity')).toHaveLength(1);
  });

  it('refuses a name that is only whitespace', async () => {
    await expect(createType('   ')).rejects.toThrow('empty-name');
    expect(await getTypes()).toHaveLength(0);
  });

  it('allows several distinct types', async () => {
    await createType('Activity');
    await createType('Condition');
    await createType('Outcome');
    expect(await getTypes()).toHaveLength(3);
  });
});
