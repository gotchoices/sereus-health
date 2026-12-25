/**
 * The entry editor opens the entry History listed.
 *
 * Each area has its own contract test, and each passed while the two areas disagreed with each other:
 * the mock History listed fifteen entries, and the mock editor answered every one of them with the same
 * breakfast from its own fixture. On a phone that went unnoticed, because the editor replaces the list.
 * On a desktop the two sit side by side, and "Milk, 12:00" beside "Omelette, 08:00" looks broken.
 *
 * Same failure class as `getLogHistoryEntry` answering null about an entry `getLogHistory` had just
 * listed: two reads of one record that no single-area test compares.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { seedHistoryFixture, type HistoryFixtureEntry } from '../testing/fixtureSeed';
import { clearStrandHost } from '../sereus/host';
import { createLiveModel, createMockModel, type HealthModel } from './index';
import happy from '../../../../mock/data/log-history.happy.json';

const entries = happy.entries as HistoryFixtureEntry[];

async function live(): Promise<HealthModel> {
  await seedHistoryFixture(entries);
  return createLiveModel();
}

async function mock(): Promise<HealthModel> {
  return createMockModel(() => 'happy');
}

beforeEach(() => { clearStrandHost(); });

describe.each([
  ['mock', mock],
  ['live', live],
])('History and the entry editor agree — %s', (_name, build) => {
  it('opens each listed entry with its own type, comment and items', async () => {
    const model = await build();
    for (const listed of await model.logHistory.all()) {
      const draft = await model.entryEditor.load('edit', listed.id);
      expect(draft.type).toBe(listed.type);
      expect(draft.comment).toBe(listed.comment ?? '');
      expect((draft.items ?? []).map((i) => i.name).sort()).toEqual([...listed.items].sort());
    }
  });

  it('opens an entry at the time History shows for it', async () => {
    const model = await build();
    for (const listed of await model.logHistory.all()) {
      const draft = await model.entryEditor.load('edit', listed.id);
      expect(new Date(draft.timestamp).getTime()).toBe(new Date(listed.timestamp).getTime());
    }
  });
});
